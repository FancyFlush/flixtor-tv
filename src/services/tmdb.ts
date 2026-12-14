import { ServiceError, series, type Title } from '../domain/models';
import type { HttpResponse, Platform } from '../platform/platform';
import type { DiscoveryTitle } from './cinemeta';

export const METADATA_TTL = 6 * 60 * 60_000;
export type EntityKind = 'actor' | 'director' | 'studio';
export type MovieSort = 'popular' | 'release' | 'rating';
export type TrendWindow = 'day' | 'week' | 'month' | 'year' | 'all';
export type RatingPeriod = 'day' | 'week' | 'month' | 'year' | 'five-years' | 'all';
export type CatalogSort = 'latest' | 'popular' | 'rated';
export interface CatalogPage { titles: DiscoveryTitle[]; page: number; next?: number }
export interface Movie extends DiscoveryTitle { tmdbId: number; imdb?: string; popularity?: number; released?: string }
export interface Entity { id: number; name: string; image?: string; character?: string }
export interface MovieMetadata { title: Movie; cast: Entity[]; directors: Entity[]; studios: Entity[]; related: Movie[] }
export interface MoviePage { titles: Movie[]; page: number; next?: number }
export interface ArtworkIdentity {
  type: 'movie' | 'series';
  id?: string;
  tmdbId?: number;
  imdb?: string;
  name: string;
  year?: string;
}
export interface Artwork extends Pick<DiscoveryTitle, 'tmdbId' | 'poster'> {
  backdrops: string[];
}
export function artworkKey(title: ArtworkIdentity) {
  const imdb = title.imdb || (title.id && /^tt\d{7,10}$/.test(title.id) ? title.id : undefined);
  return title.tmdbId ? `${title.type}:tmdb:${title.tmdbId}` : imdb ? `${title.type}:imdb:${imdb}` : `${title.type}:name:${normalized(title.name)}:${title.year || ''}`;
}
export function randomBackdrop(backdrops: string[], previous?: string, random = Math.random) {
  const choices = previous && backdrops.length > 1 ? backdrops.filter(backdrop => backdrop !== previous) : backdrops;
  return choices.length ? choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))] : undefined;
}
export function fillArtwork<T extends { poster?: string; backdrop?: string }>(title: T, artwork?: { poster?: string; backdrop?: string }): T {
  if (!artwork) return title;
  return { ...title, poster: artwork.poster || title.poster, backdrop: artwork.backdrop || title.backdrop };
}

// TV types
export interface Episode {
  id: number
  season_number: number
  episode_number: number
  name: string
  overview?: string
  air_date?: string
  still_path?: string
  vote_average?: number
  vote_count?: number
  runtime?: number
}

export interface SeasonDetail {
  id: number
  season_number: number
  name: string
  overview?: string
  air_date?: string
  episodes: Episode[]
  poster_path?: string
}

export interface TVDetail {
  id: number
  name: string
  overview?: string
  first_air_date?: string
  last_air_date?: string
  number_of_seasons: number
  number_of_episodes: number
  seasons: Array<{ season_number: number; episode_count: number; name?: string; overview?: string; air_date?: string; poster_path?: string }>
  genres: Array<{ id: number; name: string }>
  networks: Array<{ id: number; name: string; logo_path?: string }>
  status: string
  type: string
  vote_average?: number
  vote_count?: number
  episode_run_time?: number[]
  origin_country?: string[]
  original_language?: string
  popularity?: number
  poster_path?: string
  backdrop_path?: string
}

const image = (value: unknown, size = 'w500') => typeof value === 'string' && /^\/[\w./-]+$/.test(value) ? `https://image.tmdb.org/t/p/${size}${value}` : undefined;
const id = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0;
type GenreFilter = number | readonly number[];
function discoveryFilters(genre?: GenreFilter, language?: string) {
  const genres = genre === undefined ? [] : typeof genre === 'number' ? [genre] : [...genre];
  if (genres.some(value => !id(value)) || language && !/^[a-z]{2}$/i.test(language)) throw new ServiceError('CHANGED');
  return {
    ...(genres.length ? { with_genres: genres.join(',') } : {}),
    ...(language ? { with_original_language: language.toLowerCase() } : {}),
  };
}
const names = (value: unknown) => Array.isArray(value) ? value.filter(x => x && typeof x.name === 'string').map(x => x.name as string) : [];
export function movieOf(value: unknown): Movie | undefined {
  if (!value || typeof value !== 'object') return;
  const m = value as Record<string, any>;
  if (!id(m.id) || typeof m.title !== 'string' || !m.title.trim()) return;
  return { id: `tmdb:${m.id}`, tmdbId: m.id, popularity: Number.isFinite(m.popularity) ? m.popularity : 0, released: typeof m.release_date === 'string' ? m.release_date : undefined, imdb: /^tt\d{7,10}$/.test(m.imdb_id) ? m.imdb_id : undefined, type: 'movie', name: m.title.trim(),
    poster: image(m.poster_path), backdrop: image(m.backdrop_path, 'w1280'), year: /^\d{4}/.exec(m.release_date || '')?.[0],
    genres: names(m.genres), synopsis: typeof m.overview === 'string' ? m.overview : undefined,
    rating: Number.isFinite(m.vote_average) && m.vote_count > 0 ? Number(m.vote_average).toFixed(1) : undefined };
}
export function tvOf(value: unknown): (DiscoveryTitle & { tmdbId: number }) | undefined {
  if (!value || typeof value !== 'object') return;
  const m = value as Record<string, any>;
  if (!id(m.id) || typeof m.name !== 'string' || !m.name.trim()) return;
  return { id: `tmdb:${m.id}`, tmdbId: m.id, type: 'series', name: m.name.trim(),
    poster: image(m.poster_path), backdrop: image(m.backdrop_path, 'w1280'),
    year: /^\d{4}/.exec(m.first_air_date || '')?.[0],
    genres: names(m.genres), synopsis: typeof m.overview === 'string' ? m.overview : undefined,
    rating: Number.isFinite(m.vote_average) && m.vote_count > 0 ? Number(m.vote_average).toFixed(1) : undefined };
}
function entities(value: unknown, portrait = true): Entity[] {
  if (!Array.isArray(value)) return [];
  return [...new Map(value.flatMap(m => id(m?.id) && typeof m.name === 'string' ? [[m.id, { id: m.id, name: m.name, image: image(portrait ? m.profile_path : m.logo_path, 'w185'), character: typeof m.character === 'string' ? m.character : undefined }] as const] : [])).values()];
}
export function parseMovieMetadata(data: Record<string, any>): MovieMetadata {
  const title = movieOf(data); if (!title) throw new ServiceError('CHANGED');
  return { title, cast: entities(data.credits?.cast), directors: entities(data.credits?.crew?.filter((p: any) => p.job === 'Director')),
    studios: entities(data.production_companies, false), related: (data.recommendations?.results || []).flatMap((m: unknown) => movieOf(m) || []) };
}
const normalized = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function matchMovie(movie: Movie, candidates: Title[]) {
  const exact = candidates.filter(t => !series(t) && !!movie.imdb && t.imdb === movie.imdb);
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const matches = candidates.filter(t => !series(t) && (!t.imdb || !movie.imdb || t.imdb === movie.imdb) && !!movie.year && t.year === movie.year && normalized(t.name) === normalized(movie.name));
  return matches.length === 1 ? matches[0] : undefined;
}
export function directedMovies(credits: Record<string, any>) {
  return (Array.isArray(credits.crew) ? credits.crew : []).filter((c: any) => c.job === 'Director').flatMap((c: unknown) => movieOf(c) || []);
}
export function sortMovies(titles: Movie[], sort: MovieSort) {
  const unique = [...new Map(titles.map(t => [t.tmdbId, t])).values()];
  return unique.sort((a, b) => (sort === 'popular' ? (b.popularity || 0) - (a.popularity || 0) : sort === 'release' ? (b.released || '').localeCompare(a.released || '') : Number(b.rating || 0) - Number(a.rating || 0)) || a.name.localeCompare(b.name));
}
export class TmdbService {
  private artworkCache = new Map<string, { expires: number; value?: Artwork }>();
  private artworkIdCache = new Map<string, { expires: number; value?: number }>();
  constructor(private platform: Platform) {}
  private async get(path: string, params: Record<string, string | number> = {}, signal?: AbortSignal): Promise<Record<string, any>> {
    const url = new URL(`/3${path}`, 'https://api.themoviedb.org');
    Object.entries({ language: 'en-US', ...params }).forEach(([k, v]) => url.searchParams.set(k, String(v)));
    const response = await this.platform.call<HttpResponse>('http', { client: 'tmdb', url: url.href }, signal);
    if (response.status < 200 || response.status >= 300) throw new ServiceError('UNAVAILABLE');
    try { const data = JSON.parse(response.body); if (!data || typeof data !== 'object') throw new Error(); return data; } catch { throw new ServiceError('CHANGED'); }
  }
  async detail(movieId: number, signal?: AbortSignal) {
    if (!id(movieId)) throw new ServiceError('CHANGED');
    return parseMovieMetadata(await this.get(`/movie/${movieId}`, { append_to_response: 'credits,recommendations' }, signal));
  }
  async trending(kind: 'movie' | 'tv', window: TrendWindow, page: number, signal?: AbortSignal, genre?: GenreFilter, language?: string) {
    if (!['day', 'week', 'month', 'year', 'all'].includes(window) || !Number.isInteger(page) || page < 1 || page > 500) throw new ServiceError('CHANGED');
    discoveryFilters(genre, language);
    if (!genre && !language && (window === 'day' || window === 'week')) {
      const data = await this.get(`/trending/${kind}/${window}`, { page }, signal);
      const titles = (data.results || []).flatMap((item: unknown) => kind === 'movie' ? movieOf(item) || [] : tvOf(item) || []);
      return { titles, page, next: page < Math.min(data.total_pages || 0, 500) ? page + 1 : undefined };
    }
    if (window === 'day' || window === 'week') {
      const data = await this.get(`/trending/${kind}/${window}`, { page }, signal);
      const genres = genre === undefined ? [] : typeof genre === 'number' ? [genre] : [...genre];
      const results = (data.results || []).filter((item: any) =>
        (!genres.length || genres.every(value => Array.isArray(item.genre_ids) && item.genre_ids.includes(value)))
        && (!language || item.original_language === language.toLowerCase()));
      const titles = results.flatMap((item: unknown) => kind === 'movie' ? movieOf(item) || [] : tvOf(item) || []);
      return { titles, page, next: page < Math.min(data.total_pages || 0, 500) ? page + 1 : undefined };
    }
    const now = new Date();
    const since = new Date(now);
    const through = now.toISOString().slice(0, 10);
    if (window === 'year') { since.setUTCMonth(0, 1); since.setUTCHours(0, 0, 0, 0); }
    else if (window === 'month') { since.setUTCDate(1); since.setUTCHours(0, 0, 0, 0); }
    else if (window !== 'all') since.setUTCDate(since.getUTCDate() - (window === 'day' ? 0 : window === 'week' ? 6 : 29));
    const data = await this.get(`/discover/${kind}`, {
      page,
      include_adult: 'false',
      sort_by: 'popularity.desc',
      ...(window === 'all' ? {} : kind === 'movie' ? { 'primary_release_date.gte': since.toISOString().slice(0, 10), 'primary_release_date.lte': through } : { 'first_air_date.gte': since.toISOString().slice(0, 10), 'first_air_date.lte': through }),
      ...discoveryFilters(genre, language),
    }, signal);
    const titles = (data.results || []).flatMap((item: unknown) => kind === 'movie' ? movieOf(item) || [] : tvOf(item) || []);
    return { titles, page, next: page < Math.min(data.total_pages || 0, 500) ? page + 1 : undefined };
  }
  async rated(kind: 'movie' | 'tv', period: RatingPeriod, page: number, signal?: AbortSignal, genre?: GenreFilter, language?: string) {
    if (!['day', 'week', 'month', 'year', 'five-years', 'all'].includes(period) || !Number.isInteger(page) || page < 1 || page > 500) throw new ServiceError('CHANGED');
    const filters = discoveryFilters(genre, language);
    const now = new Date();
    const since = new Date(now);
    if (period === 'day') since.setUTCHours(0, 0, 0, 0);
    else if (period === 'week') since.setUTCDate(since.getUTCDate() - 6);
    else if (period === 'month') since.setUTCDate(since.getUTCDate() - 29);
    else if (period === 'year') { since.setUTCMonth(0, 1); since.setUTCHours(0, 0, 0, 0); }
    else if (period === 'five-years') since.setUTCFullYear(since.getUTCFullYear() - 5);
    const dateField = kind === 'movie' ? 'primary_release_date' : 'first_air_date';
    const data = await this.get(`/discover/${kind}`, {
      page,
      include_adult: 'false',
      sort_by: 'vote_average.desc',
      'vote_count.gte': period === 'all' ? 200 : 10,
      ...(period === 'all' ? {} : { [`${dateField}.gte`]: since.toISOString().slice(0, 10), [`${dateField}.lte`]: now.toISOString().slice(0, 10) }),
      ...filters,
    }, signal);
    const titles = (data.results || []).flatMap((item: unknown) => kind === 'movie' ? movieOf(item) || [] : tvOf(item) || []);
    return { titles, page, next: page < Math.min(data.total_pages || 0, 500) ? page + 1 : undefined };
  }
  async latest(kind: 'movie' | 'tv', page: number, signal?: AbortSignal, genre?: GenreFilter, language?: string): Promise<CatalogPage> {
    if (!Number.isInteger(page) || page < 1 || page > 500) throw new ServiceError('CHANGED');
    const dateField = kind === 'movie' ? 'primary_release_date' : 'first_air_date';
    const data = await this.get(`/discover/${kind}`, {
      page,
      include_adult: 'false',
      sort_by: `${dateField}.desc`,
      [`${dateField}.lte`]: new Date().toISOString().slice(0, 10),
      ...discoveryFilters(genre, language),
    }, signal);
    const titles = (data.results || []).flatMap((item: unknown) => kind === 'movie' ? movieOf(item) || [] : tvOf(item) || []);
    return { titles, page, next: page < Math.min(data.total_pages || 0, 500) ? page + 1 : undefined };
  }
  async catalog(kind: 'movie' | 'tv', sort: CatalogSort, period: TrendWindow, page: number, signal?: AbortSignal, genre?: GenreFilter, language?: string): Promise<CatalogPage> {
    if (!['latest', 'popular', 'rated'].includes(sort)) throw new ServiceError('CHANGED');
    if (sort === 'latest') return this.latest(kind, page, signal, genre, language);
    if (sort === 'popular') return this.trending(kind, period, page, signal, genre, language);
    return this.rated(kind, period, page, signal, genre, language);
  }
  async related(title: Pick<Title, 'name' | 'year' | 'imdb' | 'path' | 'type'>, kind: 'movie' | 'tv', signal?: AbortSignal) {
    if (kind === 'tv') {
      const match = await this.identifyTV(title, signal);
      if (!match) return [];
      const data = await this.get(`/tv/${match.id}/recommendations`, { page: 1 }, signal);
      return (data.results || []).flatMap((item: unknown) => tvOf(item) || []);
    }
    const match = await this.identify(title, signal);
    if (!match) return [];
    const data = await this.get(`/movie/${match.tmdbId}/recommendations`, { page: 1 }, signal);
    return (data.results || []).flatMap((item: unknown) => movieOf(item) || []);
  }
  async identify(title: Pick<Title, 'name' | 'year' | 'imdb'>, signal?: AbortSignal) {
    const data = title.imdb ? await this.get(`/find/${title.imdb}`, { external_source: 'imdb_id' }, signal) : await this.get('/search/movie', { query: title.name, ...(title.year ? { year: title.year } : {}) }, signal);
    const matches = (data.movie_results || data.results || []).flatMap((m: unknown) => movieOf(m) || []).filter((m: Movie) => title.imdb || !!title.year && m.year === title.year && normalized(m.name) === normalized(title.name));
    return matches.length === 1 ? matches[0] as Movie : null;
  }
  async search(kind: 'people' | 'studios', query: string, page: number, signal?: AbortSignal) {
    const data = await this.get(`/search/${kind === 'people' ? 'person' : 'company'}`, { query: query.slice(0, 64), page }, signal);
    return { entities: entities(data.results, kind === 'people'), next: page < Math.min(data.total_pages || 0, 500) ? page + 1 : undefined };
  }
  async searchTitles(query: string, kind: 'movie' | 'tv', page: number, signal?: AbortSignal, animeOnly = false): Promise<CatalogPage> {
    if (!query.trim() || query.length > 64 || !Number.isInteger(page) || page < 1 || page > 500) throw new ServiceError('CHANGED');
    const data = await this.get(`/search/${kind}`, { query: query.slice(0, 64), page, include_adult: 'false' }, signal);
    const results = Array.isArray(data.results) ? data.results : [];
    const matching = animeOnly ? results.filter((item: any) => item?.original_language === 'ja'
      && Array.isArray(item.genre_ids) && item.genre_ids.includes(16)) : results;
    const titles = matching.flatMap((item: unknown) => kind === 'movie' ? movieOf(item) || [] : tvOf(item) || []);
    return { titles, page, next: page < Math.min(data.total_pages || 0, 500) ? page + 1 : undefined };
  }
  async movies(options: { shelf?: 'trending' | 'rated' | 'genre' | 'similar'; genre?: number; movie?: number; kind?: EntityKind; entity?: number; sort?: MovieSort; page: number }, signal?: AbortSignal): Promise<MoviePage> {
    const { page, sort = 'popular', kind, entity, shelf } = options;
    if (!Number.isInteger(page) || page < 1 || page > 500) throw new ServiceError('CHANGED');
    if (kind && !id(entity)) throw new ServiceError('CHANGED');
    if (kind === 'director' || kind === 'actor') {
      const data = await this.get(`/person/${entity}/movie_credits`, {}, signal);
      const all = kind === 'director' ? directedMovies(data) : (data.cast || []).flatMap((m: unknown) => movieOf(m) || []);
      const ordered = sortMovies(all, sort), start = (page - 1) * 20;
      return { titles: ordered.slice(start, start + 20), page, next: start + 20 < ordered.length ? page + 1 : undefined };
    }
    const path = shelf === 'similar' ? `/movie/${options.movie}/recommendations` : shelf === 'trending' ? '/trending/movie/week' : '/discover/movie';
    const data = await this.get(path, { page, include_adult: 'false',
      sort_by: sort === 'release' ? 'primary_release_date.desc' : sort === 'rating' || shelf === 'rated' ? 'vote_average.desc' : 'popularity.desc',
      ...(sort === 'rating' || shelf === 'rated' ? { 'vote_count.gte': 200 } : {}),
      ...(options.genre ? { with_genres: options.genre } : {}), ...(kind === 'studio' ? { with_companies: entity! } : {}) }, signal);
    return { titles: (data.results || []).flatMap((m: unknown) => movieOf(m) || []), page, next: page < Math.min(data.total_pages || 0, 500) ? page + 1 : undefined };
  }

  // TV methods
  async tvDetail(tvId: number, signal?: AbortSignal): Promise<TVDetail> {
    if (!id(tvId)) throw new ServiceError('CHANGED')
    const data = await this.get(`/tv/${tvId}`, { append_to_response: 'aggregate_credits,recommendations' }, signal)
    return data as TVDetail
  }

  async tvSeason(tvId: number, seasonNumber: number, signal?: AbortSignal): Promise<SeasonDetail> {
    if (!id(tvId) || !Number.isInteger(seasonNumber) || seasonNumber < 0) throw new ServiceError('CHANGED')
    const data = await this.get(`/tv/${tvId}/season/${seasonNumber}`, {}, signal)
    return data as SeasonDetail
  }

  async identifyTV(title: Pick<Title, 'name' | 'year' | 'imdb'>, signal?: AbortSignal): Promise<TVDetail | null> {
    const data = title.imdb
      ? await this.get(`/find/${title.imdb}`, { external_source: 'imdb_id' }, signal)
      : await this.get('/search/tv', { query: title.name, ...(title.year ? { first_air_date_year: title.year } : {}) }, signal)
    const matches = (data.tv_results || data.results || [])
      .flatMap((t: unknown) => this.parseTVDetail(t))
      .filter((t: TVDetail) => title.imdb || !!title.year && t.first_air_date?.startsWith(title.year) && normalized(t.name) === normalized(title.name))
    return matches.length === 1 ? matches[0] : null
  }

  async images(title: ArtworkIdentity, signal?: AbortSignal): Promise<Artwork | undefined> {
    const identity = artworkKey(title), type = title.type === 'movie' ? 'movie' : 'tv';
    const cachedId = this.artworkIdCache.get(identity);
    let tmdbId = id(title.tmdbId) ? title.tmdbId : cachedId?.expires && cachedId.expires > Date.now() ? cachedId.value : undefined;
    if (cachedId && cachedId.expires > Date.now() && !cachedId.value) return;
    if (!tmdbId) {
      const imdb = title.imdb || (title.id && /^tt\d{7,10}$/.test(title.id) ? title.id : undefined);
      const lookup = { name: title.name, year: title.year, imdb };
      if (type === 'movie') tmdbId = (await this.identify(lookup, signal))?.tmdbId;
      else tmdbId = (await this.identifyTV(lookup, signal))?.id;
      this.artworkIdCache.set(identity, { expires: Date.now() + METADATA_TTL, value: tmdbId });
      if (this.artworkIdCache.size > 256) this.artworkIdCache.delete(this.artworkIdCache.keys().next().value!);
    }
    if (!tmdbId) return;
    const key = `${type}:${tmdbId}`, cached = this.artworkCache.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    const data = await this.get(`/${type}/${tmdbId}/images`, { include_image_language: 'en,null' }, signal);
    const images = (value: unknown, size: string) => Array.isArray(value) ? value.flatMap((item: unknown) => {
      if (!item || typeof item !== 'object') return [];
      const imageData = item as Record<string, unknown>, url = image(imageData.file_path, size);
      if (!url) return [];
      const width = typeof imageData.width === 'number' ? imageData.width : 0;
      const height = typeof imageData.height === 'number' ? imageData.height : 0;
      const rating = typeof imageData.vote_average === 'number' ? imageData.vote_average : 0;
      const votes = typeof imageData.vote_count === 'number' ? imageData.vote_count : 0;
      const path = typeof imageData.file_path === 'string' ? imageData.file_path : '';
      return [{ url, rating, votes, area: width * height, path }];
    }) : [];
    const posters = images(data.posters, 'w500').sort((a, b) =>
      b.rating - a.rating || b.votes - a.votes || b.area - a.area || a.path.localeCompare(b.path));
    const backdrops = images(data.backdrops, 'w1280').map(item => item.url);
    const value = posters.length || backdrops.length
      ? { tmdbId, poster: posters[0]?.url, backdrops: [...new Set(backdrops)] }
      : undefined;
    this.artworkCache.set(key, { expires: Date.now() + METADATA_TTL, value });
    if (this.artworkCache.size > 256) this.artworkCache.delete(this.artworkCache.keys().next().value!);
    return value;
  }

  private parseTVDetail(data: any): TVDetail | undefined {
    if (!data || typeof data !== 'object' || !id(data.id) || typeof data.name !== 'string') return undefined
    return data as TVDetail
  }
}