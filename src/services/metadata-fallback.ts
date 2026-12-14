import { ServiceError } from '../domain/models';
import type { HttpResponse, Platform } from '../platform/platform';
import type { DiscoveryTitle } from './cinemeta';

export interface TraktTrendingTitle extends DiscoveryTitle {
  watchers: number;
}

interface ApiCredentialStatus {
  trakt: boolean;
  omdb: boolean;
}

const CACHE_TTL = 15 * 60_000;
const normalize = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export class TraktService {
  private cache = new Map<string, { expires: number; titles: TraktTrendingTitle[] }>();
  private credentialStatus?: { expires: number; value: boolean };

  constructor(private platform: Platform) {}

  clearCache() { this.cache.clear(); this.credentialStatus = undefined; }

  private async configured() {
    if (this.credentialStatus && this.credentialStatus.expires > Date.now()) return this.credentialStatus.value;
    const status = await this.platform.call<ApiCredentialStatus>('api-credentials.status');
    this.credentialStatus = { expires: Date.now() + CACHE_TTL, value: status.trakt === true };
    return this.credentialStatus.value;
  }

  async trending(kind: 'movie' | 'series', page: number, signal?: AbortSignal) {
    if (!['movie', 'series'].includes(kind) || !Number.isInteger(page) || page < 1 || page > 100) throw new ServiceError('CHANGED');
    if (!await this.configured()) return undefined;
    const key = `${kind}:${page}`, cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.titles;
    const endpoint = kind === 'movie' ? 'movies' : 'shows';
    const url = `https://api.trakt.tv/${endpoint}/trending?page=${page}&limit=18`;
    const response = await this.platform.call<HttpResponse>('http', { client: 'trakt', url }, signal);
    if (response.status < 200 || response.status >= 300) throw new ServiceError('UNAVAILABLE');
    let data: unknown;
    try { data = JSON.parse(response.body); } catch { throw new ServiceError('CHANGED'); }
    if (!Array.isArray(data)) throw new ServiceError('CHANGED');
    const titles = data.flatMap((entry: unknown): TraktTrendingTitle[] => {
      if (!entry || typeof entry !== 'object') return [];
      const wrapper = entry as Record<string, unknown>, item = wrapper[kind === 'movie' ? 'movie' : 'show'];
      if (!item || typeof item !== 'object') return [];
      const value = item as Record<string, unknown>, ids = value.ids && typeof value.ids === 'object' ? value.ids as Record<string, unknown> : {};
      if (typeof value.title !== 'string' || !value.title.trim()) return [];
      const imdb = typeof ids.imdb === 'string' && /^tt\d{7,10}$/.test(ids.imdb) ? ids.imdb : '';
      const tmdbValue = typeof ids.tmdb === 'number' ? ids.tmdb : NaN;
      const tmdbId = Number.isSafeInteger(tmdbValue) && tmdbValue > 0 ? tmdbValue : undefined;
      if (!imdb && !tmdbId) return [];
      const year = typeof value.year === 'number' || typeof value.year === 'string' ? String(value.year) : '';
      const watchersValue = typeof wrapper.watchers === 'number' ? wrapper.watchers : NaN;
      const ratingValue = typeof value.rating === 'number' ? value.rating : NaN;
      const watchers = Number.isFinite(watchersValue) && watchersValue >= 0 ? watchersValue : 0;
      const rating = Number.isFinite(ratingValue) && ratingValue >= 0 && ratingValue <= 10 ? ratingValue.toFixed(1) : undefined;
      return [{
        id: imdb || `tmdb:${tmdbId}`,
        tmdbId, type: kind, name: value.title.trim(),
        year: /^\d{4}$/.test(year) ? year : undefined,
        genres: [], rating, watchers,
      }];
    });
    this.cache.set(key, { expires: Date.now() + CACHE_TTL, titles });
    if (this.cache.size > 32) this.cache.delete(this.cache.keys().next().value!);
    return titles;
  }
}

export interface OmdbMetadata {
  year?: string;
  rating?: string;
  genres?: string[];
  synopsis?: string;
  poster?: string;
}

export class OmdbService {
  private cache = new Map<string, { expires: number; value?: OmdbMetadata }>();
  private credentialStatus?: { expires: number; value: boolean };

  constructor(private platform: Platform) {}

  clearCache() { this.cache.clear(); this.credentialStatus = undefined; }

  private async configured() {
    if (this.credentialStatus && this.credentialStatus.expires > Date.now()) return this.credentialStatus.value;
    const status = await this.platform.call<ApiCredentialStatus>('api-credentials.status');
    this.credentialStatus = { expires: Date.now() + CACHE_TTL, value: status.omdb === true };
    return this.credentialStatus.value;
  }

  private remember(id: string, value?: OmdbMetadata) {
    this.cache.set(id, { expires: Date.now() + CACHE_TTL, value });
    if (this.cache.size > 128) this.cache.delete(this.cache.keys().next().value!);
  }

  async enrich(title: DiscoveryTitle, signal?: AbortSignal): Promise<OmdbMetadata | undefined> {
    if (!/^tt\d{7,10}$/.test(title.id) || !await this.configured()) return undefined;
    const cached = this.cache.get(title.id);
    if (cached && cached.expires > Date.now()) return cached.value;
    const url = new URL('https://www.omdbapi.com/');
    url.searchParams.set('i', title.id);
    url.searchParams.set('plot', 'short');
    const response = await this.platform.call<HttpResponse>('http', { client: 'omdb', url: url.href }, signal);
    if (response.status < 200 || response.status >= 300) throw new ServiceError('UNAVAILABLE');
    let data: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(response.body);
      if (!parsed || typeof parsed !== 'object') throw new Error();
      data = parsed as Record<string, unknown>;
    } catch { throw new ServiceError('CHANGED'); }
    if (data.Response === 'False') {
      if (typeof data.Error === 'string' && /invalid api key|request limit reached/i.test(data.Error)) throw new ServiceError('UNAVAILABLE');
      this.remember(title.id);
      return undefined;
    }
    if (typeof data.imdbID !== 'string' || data.imdbID !== title.id || typeof data.Title !== 'string' || normalize(data.Title) !== normalize(title.name)) {
      this.remember(title.id);
      return undefined;
    }
    const poster = typeof data.Poster === 'string' && data.Poster !== 'N/A' ? safeImage(data.Poster) : undefined;
    const rating = typeof data.imdbRating === 'string' && /^\d(?:\.\d)?$/.test(data.imdbRating) ? data.imdbRating : undefined;
    const genres = typeof data.Genre === 'string' && data.Genre !== 'N/A' ? data.Genre.split(',').map(value => value.trim()).filter(Boolean).slice(0, 12) : undefined;
    const value: OmdbMetadata = {
      year: typeof data.Year === 'string' && /^\d{4}$/.test(data.Year) ? data.Year : undefined,
      rating,
      genres,
      synopsis: typeof data.Plot === 'string' && data.Plot !== 'N/A' ? data.Plot : undefined,
      poster,
    };
    this.remember(title.id, value);
    return value;
  }
}

function safeImage(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}
