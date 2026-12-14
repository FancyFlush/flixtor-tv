import { createContext, createSignal, onCleanup, useContext, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';
import { QueryClient } from '@tanstack/solid-query';
import type { HostInfo, Platform } from '../platform/platform';
import type { Repository } from '../domain/repository';
import { FlixtorService } from '../services/flixtor';
import { AnimeService } from '../services/anime';
import { SegmentService } from '../services/segments';
import { createUpdates } from '../features/updates/updates';
import { series, type Title, type Detail, type Episode, type AnimeVersion, type StageArtwork } from '../domain/models';
import { CinemetaService, type DiscoveryTitle } from '../services/cinemeta';
import { artworkKey, fillArtwork, randomBackdrop, TmdbService, type Artwork, type ArtworkIdentity } from '../services/tmdb';
import { OmdbService, TraktService } from '../services/metadata-fallback';
import type { createPlayback } from '../features/playback/playback';
import type { InputRequest } from '../ui/input-state';
import type { BrowseOrigin } from '../features/catalog/CatalogShelves';

export function createApp(platform: Platform, host: HostInfo, repo: Repository, queries: QueryClient) {
  const [data, setData] = createStore(repo.current);
  const [profileId, setProfileId] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [selected, setSelected] = createSignal<Title>();
  const [stage, setStage] = createSignal<StageArtwork>();
  const [artworks, setArtworks] = createStore<Record<string, Artwork & { selectedBackdrop?: string }>>({});
  const [authRevision, setAuthRevision] = createSignal(0);
  const [inputRequest, setInputRequest] = createSignal<InputRequest>();
  const unsubscribe = repo.subscribe(value => setData(value));
  const flixtor = new FlixtorService(platform), anime = new AnimeService(platform, () => data.animeBaseUrl), segments = new SegmentService(platform), cinemeta = new CinemetaService(platform);
  const trakt = new TraktService(platform), omdb = new OmdbService(platform), tmdb = new TmdbService(platform);
  const updates = createUpdates(platform, host);
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  function notify(value: string) { clearTimeout(noticeTimer); setNotice(value); noticeTimer = setTimeout(() => setNotice(''), 6000); }
  async function run(action: () => Promise<unknown>) { try { await action(); } catch (e) { notify(e instanceof Error ? e.message : 'Action failed. Try again.'); } }
  function artworkIdentity(title: Title | DiscoveryTitle): ArtworkIdentity {
    if ('path' in title) return {
      type: series(title) ? 'series' : 'movie', imdb: title.imdb, name: title.name, year: title.year,
    };
    return {
      type: title.type, id: title.id, tmdbId: title.tmdbId,
      imdb: /^tt\d{7,10}$/.test(title.id) ? title.id : undefined, name: title.name, year: title.year,
    };
  }
  function applyArtwork<T extends Title | DiscoveryTitle>(title: T): T {
    const identity = artworkIdentity(title);
    const artwork = artworks[artworkKey(identity)];
    return fillArtwork(title, artwork ? {
      poster: artwork.poster, backdrop: artwork.selectedBackdrop,
    } : undefined);
  }
  async function selectArtwork(title: Title | DiscoveryTitle, signal?: AbortSignal) {
    const identity = artworkIdentity(title);
    setStage({ poster: title.poster, backdrop: title.backdrop });
    if (!host.tmdb || 'source' in title && title.source === 'HIANIME') return;
    const images = await tmdb.images(identity, signal);
    if (!images || signal?.aborted) return;
    const key = artworkKey(identity), canonical = artworkKey({ ...identity, tmdbId: images.tmdbId });
    const existing = untrack(() => artworks[canonical]) || untrack(() => artworks[key]);
    const previous = existing?.selectedBackdrop;
    const backdrops = [...new Set([...images.backdrops, ...(existing?.backdrops || []), ...(title.backdrop ? [title.backdrop] : [])])];
    const backdrop = randomBackdrop(backdrops, previous);
    const saved = { ...images, backdrops, selectedBackdrop: backdrop };
    setArtworks(key, saved); setArtworks(canonical, saved);
    setStage({ poster: images.poster || title.poster, backdrop: backdrop || title.backdrop });
  }
  function requestInput(options: Omit<InputRequest, 'resolve'>) {
    return new Promise<string | null>(resolve => {
      inputRequest()?.resolve(null);
      const request: InputRequest = { ...options, resolve(value) { if (inputRequest() === request) setInputRequest(undefined); resolve(value); } };
      setInputRequest(request);
    });
  }
  onCleanup(() => { inputRequest()?.resolve(null); unsubscribe(); queries.clear(); updates.dispose(); clearTimeout(noticeTimer); platform.dispose(); });
  return { platform, host, repo, data, profileId, setProfileId, navigate: undefined as ((path: string) => void) | undefined,
    backHandlers: new Map<symbol, () => boolean>(), pendingPlayback: undefined as { detail: Detail; episode?: Episode | null; version?: AnimeVersion } | undefined,
    resumePending: async () => {}, titleCache: new Map<string, Title>(), browseOrigins: new Map<string, BrowseOrigin>(), lastFocus: '', lastProfile: '', playback: undefined as ReturnType<typeof createPlayback> | undefined, profile: () => data.profiles.find(p => p.id === profileId()),
    notice, notify, run, selected, setSelected, stage, setStage, authRevision, refreshAccount: () => { setAuthRevision(v => v + 1); void queries.invalidateQueries({ queryKey: ['account'] }); },
    queries, flixtor, anime, segments, cinemeta, tmdb, trakt, omdb, artworks, artworkKey: (title: Title | DiscoveryTitle) => artworkKey(artworkIdentity(title)), applyArtwork, selectArtwork, updates,
    inputRequest, requestInput,
    input: (label: string, value = '', secret = false) => requestInput({ label, value, mode: secret ? 'password' : /seconds|number|MAL ID/i.test(label) ? 'time' : 'text',
      maxLength: label === 'Profile name' ? 30 : 256,
      validate: value => label === 'Profile name' && !value.trim() ? 'Name is required.' : /seconds/i.test(label) && (!value.trim() || !Number.isFinite(Number(value)) || Number(value) < 0) ? 'Enter a valid time in seconds.' : undefined }) };
}
export type App = ReturnType<typeof createApp>;
export const AppContext = createContext<App>();
export function useApp() { const app = useContext(AppContext); if (!app) throw new Error('App context unavailable'); return app; }
