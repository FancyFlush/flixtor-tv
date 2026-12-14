import { createEffect, createMemo, createSignal, on, onCleanup, Show, untrack, type JSX } from 'solid-js';
import { createInfiniteQuery, createQuery } from '@tanstack/solid-query';
import { useLocation, useNavigate, useSearchParams } from '@solidjs/router';
import { Column, Row, VirtualGrid } from '@solidtv/solid/primitives';
import { useApp } from '../../app/context';
import { Button, Menu, palette, Poster, Status, restoreFocus, time } from '../../ui/components';
import { Overlay } from '../../ui/Overlay';
import { TextField, type FieldHandle } from '../../ui/Input';
import { failureOf, finished, titleKey, type Title, type Viewing } from '../../domain/models';
import type { BrowseDestination, BrowsePreference } from '../../domain/repository';
import { ContentError } from '../../ui/ContentError';
import type { ContentOperation } from '../../ui/content-recovery';
import { catalogueKey, distinctTitles, nextCataloguePage, nextPosterSize, posterLayouts, resumeEpisode, resumeViewing, searchMode, type PosterSize, type SearchMode } from './catalog-state';
import { activeScope } from '../../ui/focus';
import { narratePage } from '../../ui/narration';
import { CINEMETA_TTL, matchPlayableTitle, type DiscoveryTitle } from '../../services/cinemeta';

import { CatalogShelves, isDiscovery, shelfTitleKey as homeKey, type ShelfTitle as HomeTitle } from './CatalogShelves';
import { TitleGrid } from './TitleGrid';
import { EntityResults, movieRoute } from './Discovery';
import { METADATA_TTL, type CatalogSort, type Movie, type TrendWindow } from '../../services/tmdb';
import { BrowseShelves } from './BrowseShelves';
type HomeShelf = { id: string; label: string; titles: HomeTitle[]; continuing?: boolean };
const genreIds: Record<string, number> = { Action: 28, Adventure: 12, Animation: 16, Comedy: 35, Crime: 80, Documentary: 99, Drama: 18, Family: 10751, Fantasy: 14, History: 36, Horror: 27, Mystery: 9648, Romance: 10749, 'Sci-Fi': 878, Thriller: 53, War: 10752, Western: 37 };
const genres = ['Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'History', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Thriller', 'War', 'Western'];
const browseGenres: Record<'movies' | 'shows', readonly [string, number][]> = {
  movies: [['Action', 28], ['Adventure', 12], ['Animation', 16], ['Comedy', 35], ['Crime', 80], ['Documentary', 99], ['Drama', 18], ['Family', 10751], ['Fantasy', 14], ['History', 36], ['Horror', 27], ['Music', 10402], ['Mystery', 9648], ['Romance', 10749], ['Sci-Fi', 878], ['TV Movie', 10770], ['Thriller', 53], ['War', 10752], ['Western', 37]],
  shows: [['Action & Adventure', 10759], ['Animation', 16], ['Comedy', 35], ['Crime', 80], ['Documentary', 99], ['Drama', 18], ['Family', 10751], ['Kids', 10762], ['Mystery', 9648], ['News', 10763], ['Reality', 10764], ['Sci-Fi & Fantasy', 10765], ['Soap', 10766], ['Talk', 10767], ['War & Politics', 10768], ['Western', 37]],
};
const animeGenres: readonly [string, number][] = [
  ['Action & Adventure', 10759], ['Comedy', 35], ['Drama', 18], ['Family', 10751],
  ['Kids', 10762], ['Mystery', 9648], ['Sci-Fi & Fantasy', 10765], ['War & Politics', 10768],
];
type SearchPage = { titles: Title[]; page: number; source: 'live' | 'local'; notice?: string };
function cachedTitle(value: unknown): Title | undefined {
  if (!value || typeof value !== 'object') return;
  const item = value as Record<string, unknown>;
  if (typeof item.id !== 'string' || typeof item.path !== 'string' || typeof item.name !== 'string'
    || item.source !== 'FLIXTOR' && item.source !== 'HIANIME') return;
  return value as Title;
}
function collectCachedTitles(value: unknown, titles: Title[], visited = new Set<object>()) {
  if (!value || typeof value !== 'object' || visited.has(value)) return;
  visited.add(value);
  if (Array.isArray(value)) {
    for (const item of value) collectCachedTitles(item, titles, visited);
    return;
  }
  const item = value as Record<string, unknown>;
  const title = cachedTitle(item);
  if (title) titles.push(title);
  for (const key of ['pages', 'titles']) collectCachedTitles(item[key], titles, visited);
}
function localSearch(app: ReturnType<typeof useApp>, query: string, mode: SearchMode): Title[] {
  const tokens = query.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!tokens.length) return [];
  const candidates: Title[] = [];
  for (const cached of app.queries.getQueryCache().getAll()) {
    const [root, destination] = cached.queryKey;
    if (root !== 'catalog-browse' && !(root === 'catalog' && destination === 'search')) continue;
    collectCachedTitles(cached.state.data, candidates);
  }
  return distinctTitles([candidates]).filter(title => (mode === 'anime') === (title.source === 'HIANIME'))
    .filter(title => {
      const text = `${title.name} ${title.genres || ''} ${title.synopsis || ''}`.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      return tokens.every(token => text.includes(token));
    }).slice(0, 60);
}
export function Catalog() {
  const app = useApp(), location = useLocation(), navigate = useNavigate(); const [params, setParams] = useSearchParams();
  const destination = () => location.pathname.slice(1) || 'home', query = () => String(params.q || '').slice(0, 64), sort = () => String(params.sort || 'latest');
  const posterSize = (): PosterSize => app.data.searchPosterSize;
  const cyclePosterSize = () => app.run(() => app.repo.change(data => { data.searchPosterSize = nextPosterSize(posterSize()); }));
  const browseDestination = (): BrowseDestination | undefined => ['movies', 'shows', 'anime'].includes(destination()) ? destination() as BrowseDestination : undefined;
  const browsePreference = () => { const key = browseDestination(); return key ? app.data.browsePreferences[key] : undefined; };
  const trendWindow = () => ['day', 'week', 'month', 'year', 'all'].includes(String(params.window)) ? String(params.window) as TrendWindow : 'week';
  const trendWindowLabel = () => trendWindow() === 'day' ? 'Today' : trendWindow() === 'month' ? 'This Month' : trendWindow() === 'year' ? 'This Year' : trendWindow() === 'all' ? 'All Time' : 'This Week';
  const browseSort = (): CatalogSort => {
    const value = String(browsePreference()?.sort || params.sort || 'latest');
    return ['popular', 'rated'].includes(value) || value.startsWith('rating-')
      ? value === 'popular' ? 'popular' : 'rated'
      : value === 'best' ? 'rated' : 'latest';
  };
  const browsePeriod = (): TrendWindow => {
    const value = String(browsePreference()?.period || params.period || params.window || (/^rating-(day|week|month|year)$/.exec(String(params.sort))?.[1] || 'week'));
    return ['day', 'week', 'month', 'year', 'all'].includes(value) ? value as TrendWindow : 'week';
  };
  const browseSortLabel = () => browseSort() === 'popular' ? 'Most popular' : browseSort() === 'rated' ? 'Best rated' : 'Latest';
  const browsePeriodLabel = () => browsePeriod() === 'day' ? 'Today' : browsePeriod() === 'month' ? 'This Month' : browsePeriod() === 'year' ? 'This Year' : browsePeriod() === 'all' ? 'All Time' : 'This Week';
  const browseGenreOptions = (): readonly [string, number][] => {
    const current = destination();
    if (current === 'anime') return animeGenres;
    return current === 'movies' || current === 'shows' ? browseGenres[current] : [];
  };
  const trendGenreId = () => {
    const preference = browsePreference();
    const id = Number(preference && preference.genreId !== undefined ? preference.genreId : params.trendGenre);
    return browseGenreOptions().some(([, genreId]) => genreId === id) ? id : undefined;
  };
  const trendGenreLabel = () => browseGenreOptions().find(([, id]) => id === trendGenreId())?.[0] || '';
  function choosePopularWindow(value: string) {
    const switchShelf = !!params.shelf && params.shelf !== 'popular';
    setTrendMenu(false);
    setParams({ window: value, shelf: switchShelf ? 'popular' : params.shelf, sort: switchShelf ? undefined : params.sort, page: undefined });
  }
  function chooseBrowseSort(value: CatalogSort) {
    saveBrowsePreference({ sort: value, period: browsePeriod() });
    setParams({ sort: value, shelf: undefined, page: undefined, window: undefined, period: value === 'latest' ? undefined : browsePeriod() });
  }
  function chooseBrowsePeriod(value: string) {
    if (['day', 'week', 'month', 'year', 'all'].includes(value)) saveBrowsePreference({ period: value as TrendWindow });
    setParams({ period: value, shelf: undefined, page: undefined });
  }
  function chooseBrowseGenre(id?: number) {
    saveBrowsePreference({ genreId: id ?? null });
    setParams({ trendGenre: id, shelf: undefined, page: undefined });
  }
  function saveBrowsePreference(preference: Partial<BrowsePreference>) {
    const key = browseDestination();
    if (!key) return;
    void app.run(() => app.repo.change(data => {
      data.browsePreferences[key] = { ...data.browsePreferences[key], ...preference };
    }));
  }
  const mode = () => searchMode(params.mode);
  const filterKey = () => String(params.shelf || '') + String(params.genre || '') + String(params.window || '') + String(params.period || '') + String(params.trendGenre || '') + JSON.stringify(catalogueKey(destination(), query(), sort(), app.profileId(), app.authRevision(), mode(), app.data.animeBaseUrl));
  const [searchNotice, setSearchNotice] = createSignal('');
  createEffect(on(() => [destination(), query(), mode()] as const, () => setSearchNotice('')));
  function changeSearch(value: string, next: SearchMode = mode(), replace = true) {
    if (value !== query() || next !== mode()) {
      app.browseOrigins.delete(JSON.stringify(catalogueKey('search', value, sort(), app.profileId(), app.authRevision(), next, app.data.animeBaseUrl)));
    }
    setParams({ mode: next === 'media' ? undefined : next, q: value || undefined, page: undefined }, { replace });
  }
  narratePage(() => destination() === 'search' ? 'Search' : destination() === 'home' ? 'Home' : destination() === 'shows' ? 'TV shows' : destination() === 'list' ? 'My List' : destination() === 'continue' ? 'Continue Watching' : destination() === 'anime' ? 'Anime' : 'Movies');
  const [sortMenu, setSortMenu] = createSignal(false), [trendMenu, setTrendMenu] = createSignal(false);
  const home = createQuery(() => ({ queryKey: ['home', app.profileId(), app.authRevision()], enabled: destination() === 'home', queryFn: ({ signal }) => app.flixtor.home(signal), retry: 1 }));
  const trendingMovies = createQuery(() => ({ queryKey: ['tmdb', 'trending', 'movie', trendWindow()], enabled: destination() === 'home' && !!app.host.tmdb, staleTime: METADATA_TTL, retry: false, queryFn: ({ signal }) => app.tmdb.trending('movie', trendWindow(), 1, signal) }));
  const trendingSeries = createQuery(() => ({ queryKey: ['tmdb', 'trending', 'tv', trendWindow()], enabled: destination() === 'home' && !!app.host.tmdb, staleTime: METADATA_TTL, retry: false, queryFn: ({ signal }) => app.tmdb.trending('tv', trendWindow(), 1, signal) }));
  const topRated = createQuery(() => ({ queryKey: ['tmdb', 'rated'], enabled: destination() === 'home' && !!app.host.tmdb, staleTime: METADATA_TTL, retry: false, queryFn: ({ signal }) => app.tmdb.movies({ shelf: 'rated', page: 1 }, signal) }));
  const popularMovies = createQuery(() => ({ queryKey: ['discovery', 'movie', 'top'], enabled: destination() === 'home', queryFn: ({ signal }) => app.cinemeta.catalog('movie', 'top', undefined, signal), staleTime: CINEMETA_TTL, retry: false }));
  const featuredMovies = createQuery(() => ({ queryKey: ['discovery', 'movie', 'imdbRating'], enabled: destination() === 'home', queryFn: ({ signal }) => app.cinemeta.catalog('movie', 'imdbRating', undefined, signal), staleTime: CINEMETA_TTL, retry: false }));
  const popularSeries = createQuery(() => ({ queryKey: ['discovery', 'series', 'top'], enabled: destination() === 'home', queryFn: ({ signal }) => app.cinemeta.catalog('series', 'top', undefined, signal), staleTime: CINEMETA_TTL, retry: false }));
  const featuredSeries = createQuery(() => ({ queryKey: ['discovery', 'series', 'imdbRating'], enabled: destination() === 'home', queryFn: ({ signal }) => app.cinemeta.catalog('series', 'imdbRating', undefined, signal), staleTime: CINEMETA_TTL, retry: false }));
  const categoryBrowse = () => ['movies', 'shows', 'anime'].includes(destination());
  const genre = () => genres.includes(String(params.genre)) ? String(params.genre) : '';
  const setGenre = (value: string) => setParams({ genre: value || undefined });
  const [genreMenu, setGenreMenu] = createSignal(false);
  const genreMovies = createQuery(() => ({ queryKey: ['discovery', 'movie', 'genre', genre()], enabled: destination() === 'home' && !!genre(), queryFn: ({ signal }) => app.cinemeta.catalog('movie', 'top', genre(), signal), staleTime: CINEMETA_TTL, retry: false }));
  const genreSeries = createQuery(() => ({ queryKey: ['discovery', 'series', 'genre', genre()], enabled: destination() === 'home' && !!genre(), queryFn: ({ signal }) => app.cinemeta.catalog('series', 'top', genre(), signal), staleTime: CINEMETA_TTL, retry: false }));
  const remote = createInfiniteQuery(() => ({
    queryKey: catalogueKey(destination(), query(), sort(), app.profileId(), app.authRevision(), mode(), app.data.animeBaseUrl),
    initialPageParam: 1, maxPages: 8,
    enabled: destination() === 'search' && ['media', 'anime'].includes(mode()) && !!query().trim(),
    queryFn: async ({ pageParam, signal }): Promise<SearchPage> => {
      const currentMode = mode(), searchTerm = query();
      const kinds: Array<'movie' | 'tv'> = currentMode === 'anime' ? ['tv'] : ['movie', 'tv'];
      const metadataRequest = app.host.tmdb
        ? Promise.all(kinds.map(kind =>
          app.tmdb.searchTitles(searchTerm, kind, pageParam, signal, currentMode === 'anime')))
        : Promise.resolve([]);
      const providerRequest = currentMode === 'anime'
        ? app.anime.browse(searchTerm, pageParam, signal)
        : app.flixtor.search(searchTerm, pageParam, signal);
      const [metadataResult, providerResult] = await Promise.allSettled([metadataRequest, providerRequest]);
      if (signal.aborted) throw new DOMException('Search cancelled', 'AbortError');
      const metadata = metadataResult.status === 'fulfilled' ? metadataResult.value.flatMap(result => result.titles) : [];
      if (providerResult.status === 'fulfilled' && providerResult.value.length) {
        const titles = providerResult.value.map(title => {
          const match = metadata.find(item => matchPlayableTitle(item, [title]));
          return match ? {
            ...title,
            poster: title.poster || match.poster,
            backdrop: title.backdrop || match.backdrop,
            year: title.year || match.year,
            rating: match.rating || title.rating,
            genres: title.genres || match.genres.join(', '),
            synopsis: title.synopsis || match.synopsis,
          } : title;
        });
        const notice = metadataResult.status === 'rejected' ? 'TMDB metadata is unavailable; showing live provider results.' : '';
        setSearchNotice(notice);
        return { titles, page: pageParam, source: 'live', notice: notice || undefined };
      }
      if (providerResult.status === 'rejected' && failureOf(providerResult.reason) === 'CHANGED') throw providerResult.reason;
      const saved = localSearch(app, searchTerm, currentMode);
      if (saved.length) {
        const notice = providerResult.status === 'rejected'
        ? `${currentMode === 'anime' ? 'HiAnime' : 'FlixTor'} is unavailable. Showing saved local matches.`
        : 'No live matches. Showing saved local matches.';
        setSearchNotice(notice);
        return { titles: saved, page: pageParam, source: 'local', notice };
      }
      if (providerResult.status === 'rejected') throw providerResult.reason;
      setSearchNotice('');
      return { titles: [], page: pageParam, source: 'live' };
    },
    getNextPageParam: (last, pages, page) => last.source === 'local' ? undefined : nextCataloguePage(last.titles, pages.map(item => item.titles), page),
    retry: (count, error) => failureOf(error) === 'NETWORK' && count < 1,
  }));
  const library = () => app.data.libraries[app.profileId()];
  const continuing = () => library()?.viewing.filter(v => !finished(v)) || [];
  const watchedMovies = () => {
    const seen = new Set<string>();
    return (library()?.viewing || []).filter(({ title, position }) => {
      if (position <= 1000 || title.source === 'HIANIME' || title.type === 'SERIES' || title.path.startsWith('/watch/tv/')) return false;
      const key = titleKey(title);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 4).map(viewing => viewing.title);
  };
  const recommendations = createQuery(() => ({
    queryKey: ['tmdb', 'personalized', app.profileId(), app.authRevision(), ...watchedMovies().map(title => [titleKey(title), title.name, title.year, title.imdb])],
    enabled: destination() === 'home' && !!app.host.tmdb && watchedMovies().length > 0,
    staleTime: METADATA_TTL, retry: false,
    queryFn: async ({ signal }) => {
      const identities = await Promise.all(watchedMovies().map(title => app.tmdb.identify(title, signal)));
      const seeds = identities.filter((movie): movie is Movie => !!movie);
      const pages = await Promise.all(seeds.map(movie => app.tmdb.movies({ shelf: 'similar', movie: movie.tmdbId, page: 1 }, signal)));
      const watchedIds = new Set(seeds.map(movie => movie.tmdbId));
      const candidates = new Map<number, { movie: Movie; score: number }>();
      for (const page of pages) for (const movie of page.titles) {
        if (watchedIds.has(movie.tmdbId)) continue;
        const candidate = candidates.get(movie.tmdbId);
        if (candidate) candidate.score++;
        else candidates.set(movie.tmdbId, { movie, score: 1 });
      }
      return [...candidates.values()]
        .sort((a, b) => b.score - a.score || (b.movie.popularity || 0) - (a.movie.popularity || 0) || a.movie.name.localeCompare(b.movie.name))
        .slice(0, 24).map(candidate => candidate.movie);
    },
  }));
  const discoveryQueries = () => [trendingMovies, trendingSeries, popularMovies, featuredMovies, popularSeries, featuredSeries, recommendations];
  const discoveryLoading = () => discoveryQueries().some(query => query.isPending);
  const shelves = createMemo<HomeShelf[]>(() => {
    const resume: HomeShelf[] = continuing().length ? [{ id: 'continue', label: 'Continue Watching', titles: distinctTitles([continuing().map(v => v.title)]), continuing: true }] : [];
    const personalized: HomeShelf[] = recommendations.data?.length
      ? [{ id: 'movies-recommended', label: 'Recommended from your watch history', titles: recommendations.data }]
      : [];
    const curated: HomeShelf[] = [
      { id: 'movies-popular', label: `Popular Movies · ${trendWindowLabel()}`, titles: trendingMovies.data?.titles.length ? trendingMovies.data.titles : popularMovies.data || [] },
      { id: 'movies-rated', label: topRated.data?.titles.length ? 'Top Rated Movies' : 'Featured Movies', titles: topRated.data?.titles.length ? topRated.data.titles : featuredMovies.data || [] },
      { id: 'series-popular', label: `Popular TV · ${trendWindowLabel()}`, titles: trendingSeries.data?.titles.length ? trendingSeries.data.titles : popularSeries.data || [] },
      { id: 'series-featured', label: 'Featured Series', titles: featuredSeries.data || [] },
      ...(genre() ? [{ id: 'genre-movies', label: `${genre()} Movies`, titles: genreMovies.data || [] }, { id: 'genre-series', label: `${genre()} Series`, titles: genreSeries.data || [] }] : []),
    ].filter(shelf => shelf.titles.length);
    const fallback = !curated.length ? (home.data || []).map(shelf => ({ ...shelf, id: `provider:${shelf.label}` })) : [];
    return [...personalized, ...resume, ...(curated.length ? curated : fallback)]
      .map(shelf => ({ ...shelf, titles: shelf.titles.map(title => app.applyArtwork(title)) }));
  });
  const titles = createMemo(() => (destination() === 'list' ? library()?.favorites || [] : destination() === 'continue' ? distinctTitles([continuing().map(v => v.title)]) : distinctTitles(remote.data?.pages.map(page => page.titles) || []))
    .map(title => app.applyArtwork(title)));
  const [highlighted, setHighlighted] = createSignal<HomeTitle>();
  const [availabilityMessage, setAvailabilityMessage] = createSignal('');
  const [checkingId, setCheckingId] = createSignal('');
  const [availabilityFailure, setAvailabilityFailure] = createSignal<ContentOperation>();
  let availabilityRequest: AbortController | undefined;
  let artworkRequest: AbortController | undefined;
  let dwell: ReturnType<typeof setTimeout> | undefined;
  function highlight(title: HomeTitle) { clearTimeout(dwell); dwell = setTimeout(() => { setHighlighted(title); setAvailabilityMessage(''); }, 250); }
  createEffect(on(filterKey, () => { clearTimeout(dwell); setHighlighted(undefined); availabilityRequest?.abort(); setAvailabilityFailure(undefined); setAvailabilityMessage(''); setCheckingId(''); }));
  onCleanup(() => clearTimeout(dwell));
  onCleanup(() => availabilityRequest?.abort());
  onCleanup(() => artworkRequest?.abort());
  const hero = () => highlighted() || shelves()[0]?.titles[0];
  const playableHero = () => { const value = hero(); return value && !isDiscovery(value) ? value : undefined; };
  const heroDetail = createQuery(() => ({ queryKey: ['detail', playableHero() ? titleKey(playableHero()!) : '', app.profileId(), app.authRevision(), ...(playableHero()?.source === 'HIANIME' ? [app.data.animeBaseUrl] : [])],
    enabled: destination() === 'home' && !!playableHero(), queryFn: ({ signal }) => playableHero()!.source === 'HIANIME' ? app.anime.detail(playableHero()!, signal) : app.flixtor.detail(playableHero()!, signal), retry: false }));
  const stageTitle = () => destination() === 'search' ? undefined
    : destination() === 'home' ? highlighted() || heroDetail.data?.title || hero()
      : highlighted() || titles()[0];
  createEffect(on(() => stageTitle() ? app.artworkKey(stageTitle()!) : '', key => {
    artworkRequest?.abort();
    const title = stageTitle();
    if (!key || !title) { app.setStage(undefined); return; }
    const request = new AbortController(); artworkRequest = request;
    void app.selectArtwork(title, request.signal).catch(error => {
      if (request.signal.aborted) return;
      app.setStage({ poster: title.poster, backdrop: title.backdrop });
      app.notify(error instanceof Error ? `TMDB artwork unavailable; using existing artwork. ${error.message}` : 'TMDB artwork unavailable; using existing artwork.');
    });
  }));
  const [delayed, setDelayed] = createSignal(false);
  createEffect(() => {
    const fetching = destination() === 'home' ? home.isFetching || discoveryQueries().some(query => query.isFetching) || genreMovies.isFetching || genreSeries.isFetching : remote.isFetching;
    if (!fetching) setDelayed(false);
    const timer = setTimeout(() => setDelayed(fetching), 120); onCleanup(() => clearTimeout(timer));
  });
  function open(title: Title, focus: string) {
    app.setSelected(title); app.titleCache.set(titleKey(title), title);
    if (app.titleCache.size > 256) app.titleCache.delete(app.titleCache.keys().next().value!);
    app.lastFocus = focus; navigate(`/detail?title=${encodeURIComponent(titleKey(title))}`);
  }
  async function openDiscovery(item: DiscoveryTitle, focus: string) {
    if (destination() !== 'anime' && app.host.tmdb && item.type === 'movie') { app.lastFocus = focus; navigate(movieRoute(item)); return; }
    availabilityRequest?.abort(); const request = new AbortController(); availabilityRequest = request;
    const animeDiscovery = destination() === 'anime';
    const provider = animeDiscovery ? 'HiAnime' : 'FlixTor';
    setCheckingId(homeKey(item)); setAvailabilityMessage(`Checking ${provider} availability…`);
    try { const candidates = await app.queries.fetchQuery({
      queryKey: ['availability', animeDiscovery ? 'anime' : 'cinemeta', item.id, item.name, item.year, item.type, app.profileId(), app.authRevision(), ...(animeDiscovery ? [app.data.animeBaseUrl] : [])],
      queryFn: () => animeDiscovery ? app.anime.browse(item.name, 1, request.signal) : app.flixtor.search(item.name, 1, request.signal),
    });
      if (request.signal.aborted) return; const match = matchPlayableTitle(item, candidates);
      if (match) { setAvailabilityMessage(''); open(match, focus); } else setAvailabilityMessage(`${item.name} is not available on ${provider}.`);
    } catch (error) { if (!request.signal.aborted) setAvailabilityFailure({ id: 'availability', error, retry: () => openDiscovery(item, focus) }); }
    finally { if (availabilityRequest === request) { availabilityRequest = undefined; setCheckingId(''); } }
  }

  function chooseHomeTitle(item: HomeTitle, focus: string) {
    if (isDiscovery(item)) void app.run(() => openDiscovery(item, focus));
    else open(item, focus);
  }
  function remember(rail: number, item: number, focus: string, shelf?: string, title?: string) {
    const previous = app.browseOrigins.get(filterKey());
    const positions = { ...previous?.positions };
    if (shelf && title) positions[shelf] = { title, item };
    app.browseOrigins.set(filterKey(), { rail, item, focus, shelf, title, positions });
    if (app.browseOrigins.size > 32) app.browseOrigins.delete(app.browseOrigins.keys().next().value!);
  }
  const pending = () => destination() === 'home' ? home.isPending : remote.isEnabled && remote.isPending;
  const error = () => destination() === 'home' ? home.error : remote.error;
  const retry = () => destination() === 'home' ? home.refetch() : remote.isFetchNextPageError ? remote.fetchNextPage() : remote.refetch();
  const recoveryOperations = (): ContentOperation[] => {
    if (destination() === 'search') return [{ id: 'search', error: remote.error, fetching: remote.isFetching, retry }];
    if (destination() !== 'home') return [];
    const discovery = [...discoveryQueries(), ...(genre() ? [genreMovies, genreSeries] : [])];
    const usable = shelves().some(shelf => !shelf.continuing && shelf.titles.length);
    return [
      ...(availabilityFailure() ? [availabilityFailure()!] : []),
      ...(!usable ? [{ id: 'home', error: home.error, fetching: home.isFetching, retry: () => home.refetch() },
        ...discovery.map((query, index) => ({ id: `discovery-${index}`, error: query.error, fetching: query.isFetching, retry: () => query.refetch() }))] : []),
    ];
  };
  const loadMore = () => { if (remote.hasNextPage && !remote.isFetching && !remote.isFetchNextPageError) void remote.fetchNextPage(); };
  return <>
    <Show when={destination() === 'search' ? `search:${app.profileId()}:${app.authRevision()}` : filterKey()} keyed>{layoutKey => {
      const key = filterKey();
      // Route changes replace this keyed owner. Do not also swap its old subtree
      // during disposal: SolidTV would retain scene nodes whose native parents died.
      const homeLayout = untrack(destination) === 'home', browseLayout = untrack(categoryBrowse);
      const origin = untrack(() => app.browseOrigins.get(key));
      const focusId = (rail: number, title: HomeTitle) => `${key}:${rail}:${homeKey(title)}`;
      const shelfFocus = (shelf: string, title: HomeTitle, index: number, rail: number, id: string) => {
        remember(rail, index, id, shelf, homeKey(title)); highlight(title);
      };
      const heading = () => (
          <Row width={1728} height={82} gap={18} skipFocus={!categoryBrowse()}
            onUp={() => restoreFocus(`nav-${destination() === 'continue' ? 'home' : destination()}`)}>
            <text skipFocus width={360} height={76} fontSize={54} fontFamily="Roboto700" maxLines={1}>{destination() === 'shows' ? 'TV shows' : destination() === 'list' ? 'My List' : destination() === 'continue' ? 'Continue Watching' : destination() === 'anime' ? 'Anime' : 'Movies'}</text>
            <Show when={categoryBrowse()}>
              <Button label={`Sort by: ${browseSortLabel()}`} width={255} selected={sortMenu()} action={() => setSortMenu(true)} />
              <Show when={browseSort() !== 'latest'}>
                <Button label={`Period: ${browsePeriodLabel()}`} width={240} action={() => setTrendMenu(true)} />
              </Show>
              <Button label={`Genre: ${trendGenreLabel() || 'All genres'}`} width={250} action={() => setGenreMenu(true)} />
              <Button id="browse-poster-size" label={`Poster size: ${posterSize()}`} icon={`grid-${posterSize()}`} iconOnly iconSize={40} width={128} selected action={cyclePosterSize} />
              <Show when={!app.host.tmdb}><text skipFocus width={450} height={48} fontSize={18} color={palette.muted}>Provider filters are best-effort; popularity windows may be approximate.</text></Show>
            </Show>
            <Show when={delayed() && destination() !== 'search'}><text skipFocus width={220} height={54} fontSize={24} color={palette.muted}>{remote.isFetchingNextPage ? 'Loading more…' : 'Refreshing…'}</text></Show>
          </Row>
      );
      return <Show when={homeLayout} fallback={
        <Column width={1728} height={848} gap={24} scroll="none">
          <Show when={!browseLayout && destination() !== 'search' && !titles().length}>{heading()}</Show>
          <Show when={browseLayout} fallback={<>
          <Show when={destination() === 'search'} fallback={<>
            <Show when={pending()}><Status message="Loading catalogue…" /></Show>
            <Show when={!pending() && !titles().length && !error()}><Column width={1500} height={240} gap={24}>
              <Status message={destination() === 'list' ? 'Save the stories you want to watch. They’ll be here when you’re ready.' : destination() === 'continue' ? 'Your next watch starts here.' : 'No titles found.'} />
              <Button label="Browse movies" autofocus action={() => navigate('/movies')} />
            </Column></Show>
            <Show when={titles().length}><TitleGrid header={heading()} up={() => restoreFocus(`nav-${destination() === 'continue' ? 'home' : destination()}`)} titles={titles()} prefix={key} columns={6} width={1728} height={848} initial={origin?.item || 0}
              viewing={continuing()} focus={(title, index) => { remember(0, index, focusId(0, title)); highlight(title); }} open={title => open(title, focusId(0, title))} end={loadMore} /></Show>
          </>}>
            <SearchResults mode={mode()} switchMode={(next, value) => changeSearch(value, next, false)}
              query={query()} change={value => changeSearch(value)} titles={titles()} notice={searchNotice} pending={pending()} fetching={remote.isFetching} error={error()} retry={retry} prefix={filterKey()}
              initial={app.browseOrigins.get(filterKey())?.item || 0} restore={!!app.browseOrigins.get(filterKey())} focus={(title, index) => remember(0, index, `${filterKey()}:0:${titleKey(title)}`)} open={title => open(title, `${filterKey()}:0:${titleKey(title)}`)} end={loadMore} />
          </Show>

          </>}>
            <BrowseShelves header={heading()} destination={destination()} sort={browseSort()} period={browsePeriod()} posterSize={posterSize()} prefix={key} initial={origin?.item || 0}
              viewing={continuing()} genreId={trendGenreId()} genreLabel={trendGenreLabel()} focus={shelfFocus} open={chooseHomeTitle} />
          </Show>
        </Column>
      }>
        <CatalogShelves shelves={shelves().map(shelf => ({ ...shelf, viewAll: shelf.continuing ? () => navigate('/continue') : undefined }))}
          prefix={key} height={848} origin={origin} viewing={continuing()} focus={shelfFocus} open={chooseHomeTitle} header={<>
          <Column width={1728} height={availabilityMessage() ? 560 : 456} gap={18} scroll="none">
            <Show when={hero()} fallback={<text skipFocus width={950} height={150} fontSize={76} fontFamily="Roboto700">Welcome, {app.profile()?.name || 'FlixTor'}</text>}>{selectedHero => {
              const current = selectedHero() as HomeTitle;
              const external = isDiscovery(current) ? current : undefined;
              const playable = external ? undefined : current as Title;
              return <>
              <text skipFocus width={950} height={160} fontSize={76} lineHeight={76} fontFamily="Roboto700" maxLines={2}>{current.name}</text>
              <text skipFocus width={920} height={38} fontSize={26} color={palette.muted} maxLines={1}>{[
                current.year,
                external ? external.genres.slice(0, 2).join(' · ') : current.genres,
                external ? external.type === 'series' ? 'TV Series' : 'Movie' : playable?.source === 'HIANIME' ? 'Anime' : '',
              ].filter(Boolean).join('   ·   ')}</text>
              <text skipFocus width={850} height={105} fontSize={28} color={palette.muted} maxLines={3}>{external ? external.synopsis || 'Discover a story to watch.' : heroDetail.data?.title.synopsis || playable?.synopsis || 'Settle in. Find something worth watching.'}</text>
              <Row width={1420} height={72} gap={18} onUp={() => restoreFocus('nav-home')}>
                <Show when={external} fallback={<>
                  <Button id="hero-play" label={resumeViewing(continuing(), playable!) ? 'Resume' : 'Play'} icon="play" primary autofocus={!origin} width={220} disabled={!heroDetail.data} action={() => app.run(async () => {
                    const detail = heroDetail.data; if (!detail) return;
                    const viewing = resumeViewing(continuing(), detail.title); navigate('/player'); await app.playback!.start(detail, resumeEpisode(detail, viewing), viewing?.version || undefined);
                  })} />
                  <Button id="hero-details" label="Details" width={220} action={() => open(playable!, focusId(0, playable!))} />
                </>}>
                  {item => <Button id="hero-find" label="Details" icon="play" primary autofocus={!origin} width={290} disabled={!!checkingId()} action={() => void app.run(() => openDiscovery(item(), focusId(0, item())))} />}
                </Show>
                <Button label={`Popular: ${trendWindowLabel()}`} width={280} action={() => setTrendMenu(true)} />
                <Button label={genre() ? `Genre: ${genre()}` : 'Browse genres'} icon="film" width={290} action={() => setGenreMenu(true)} />
                <Show when={home.isError}><Button label="Refresh catalogue" action={() => void home.refetch()} /></Show>
              </Row>
              <Show when={availabilityMessage()}><Status width={1000} message={availabilityMessage()} error={!checkingId()} /></Show>
              <Show when={recommendations.error && watchedMovies().length}><Status width={1000} message="Personalized recommendations could not be loaded." error /></Show>
            </>;
            }}</Show>
          </Column>
          <Show when={!shelves().length && (home.isPending || discoveryLoading())}><Status message="Finding something to watch…" /></Show>
        </>} />

      </Show>;
    }}</Show>
    <ContentError screenKey={filterKey()} operations={recoveryOperations()} />
      <Show when={sortMenu()}><Overlay title="Choose sort order" close={() => setSortMenu(false)} width={700} height={430}><Menu width={620} height={360} title="Sort by" options={[
        { id: 'latest', label: 'Latest', selected: browseSort() === 'latest', action: () => { setSortMenu(false); chooseBrowseSort('latest'); } },
        { id: 'popular', label: 'Most popular', selected: browseSort() === 'popular', action: () => { setSortMenu(false); chooseBrowseSort('popular'); } },
        { id: 'rated', label: 'Best rated', selected: browseSort() === 'rated', action: () => { setSortMenu(false); chooseBrowseSort('rated'); } },
      ]} /></Overlay></Show>
    <Show when={trendMenu()}><Overlay title={categoryBrowse() ? 'Choose time period' : 'Popular titles'} close={() => setTrendMenu(false)} width={700} height={510}><Menu width={620} height={438} title={categoryBrowse() ? 'Time period' : 'Most popular'} options={[
      ['day', 'Today'], ['week', 'This Week'], ['month', 'This Month'], ['year', 'This Year'], ...(categoryBrowse() ? [['all', 'All Time']] : []),
    ].map(([value, label]) => ({ id: value, label, selected: categoryBrowse() ? browsePeriod() === value : trendWindow() === value, action: () => {
      if (categoryBrowse()) { setTrendMenu(false); chooseBrowsePeriod(value); }
      else choosePopularWindow(value);
    } }))} /></Overlay></Show>
    <Show when={genreMenu()}><Overlay title="Discover by genre" close={() => setGenreMenu(false)} width={760} height={740}><Menu width={680} height={660} title="Discover by genre" back={() => setGenreMenu(false)} options={[
      { id: 'all', label: 'All genres', selected: ['movies', 'shows'].includes(destination()) ? !trendGenreId() : !genre(), action: () => {
        setGenreMenu(false);
        if (categoryBrowse()) chooseBrowseGenre();
        else setGenre('');
      } },
      ...( categoryBrowse()
        ? browseGenreOptions().map(([label, id]) => ({ id: label, label, selected: trendGenreId() === id, action: () => { setGenreMenu(false); chooseBrowseGenre(id); } }))
        : genres.map(value => ({ id: value, label: value, selected: genre() === value, action: () => { setGenreMenu(false); setGenre(value); } }))
      ),
    ]} /></Overlay></Show>
  </>;
}


function SearchResults(props: { mode: SearchMode; switchMode(mode: SearchMode, query: string): void; query: string; change(value: string): void; titles: Title[]; notice(): string | undefined; pending: boolean; fetching: boolean; error: unknown; retry(): void; prefix: string; initial: number; restore: boolean; focus(title: Title, index: number): void; open(title: Title): void; end(): void }) {
  const app = useApp(); const [draft, setDraft] = createSignal(props.query);
  const [notice, setNotice] = createSignal('');
  createEffect(() => setNotice(props.notice() || ''));
  const [firstEntityFocus, setFirstEntityFocus] = createSignal('');
  const [submittedQuery, setSubmittedQuery] = createSignal<string>();
  let submittedRequestStarted = false, submitFocusFrame = 0;
  const [selected, setSelected] = createSignal<Title>(), [previewTitle, setPreviewTitle] = createSignal<Title>();
  const [gridFocus, setGridFocus] = createSignal<{ prefix: string; index: number }>();
  const posterSize = (): PosterSize => app.data.searchPosterSize;
  const gridInitial = (prefix: string) => {
    const saved = gridFocus();
    return saved?.prefix === prefix ? saved.index : props.initial;
  };
  const setPosterSize = (size: PosterSize) => app.run(() => app.repo.change(data => { data.searchPosterSize = size; }));
  const cyclePosterSize = () => setPosterSize(nextPosterSize(posterSize()));
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  let backdropTimer: ReturnType<typeof setTimeout> | undefined;
  const selectTitle = (title: Title) => {
    setSelected(title);
    clearTimeout(previewTimer);
    clearTimeout(backdropTimer);
    previewTimer = setTimeout(() => setPreviewTitle(title), 250);
    backdropTimer = setTimeout(() => app.setStage(title), 500);
  };
  const preview = createQuery(() => ({
    queryKey: ['detail', previewTitle() ? titleKey(previewTitle()!) : '', app.profileId(), app.authRevision(), ...(previewTitle()?.source === 'HIANIME' ? [app.data.animeBaseUrl] : [])],
    enabled: !!previewTitle() && !previewTitle()!.synopsis,
    retry: false,
    queryFn: ({ signal }) => previewTitle()!.source === 'HIANIME'
      ? app.anime.detail(previewTitle()!, signal) : app.flixtor.detail(previewTitle()!, signal),
  }));
  createEffect(on(() => [props.query, props.titles[0]] as const, ([query, first]) => {
    clearTimeout(previewTimer);
    if (!query || !first) {
      clearTimeout(backdropTimer);
      setSelected(undefined); setPreviewTitle(undefined); app.setStage(undefined);
    }
    else selectTitle(first);
  }));
  onCleanup(() => { clearTimeout(previewTimer); clearTimeout(backdropTimer); });
  let field: FieldHandle | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  createEffect(on(() => [props.query, props.mode] as const, ([value]) => {
    clearTimeout(timer);
    if (value !== draft().trim()) setDraft(value);
    setFirstEntityFocus('');
  }));
  const change = (value: string) => {
    setDraft(value);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const query = value.trim().slice(0, 64);
      if (query !== props.query) props.change(query);
    }, 300);
  };
  const label = () => props.mode === 'anime' ? 'Search anime' : props.mode === 'people' ? 'Search actors and directors' : props.mode === 'studios' ? 'Search production studios' : 'Search films and TV shows';
  const switchMode = (mode: SearchMode) => { if (mode === props.mode) return; clearTimeout(timer); props.switchMode(mode, draft().trim().slice(0, 64)); };
  const submit = (value = draft()) => {
    clearTimeout(timer);
    const query = value.trim().slice(0, 64);
    setDraft(query);
    props.change(query);
    submittedRequestStarted = false;
    setSubmittedQuery(query || undefined);
  };
  const focusField = () => { clearTimeout(timer); field?.focus(); };
  const rightToResults = () => {
    const first = props.titles[0];
    if (first) return restoreFocus(`${props.prefix}:0:${titleKey(first)}`);
    return firstEntityFocus() ? restoreFocus(firstEntityFocus()) : false;
  };
  const focusResults = (attempt = 0) => {
    submitFocusFrame = requestAnimationFrame(() => {
      if (!rightToResults() && attempt < 5) focusResults(attempt + 1);
    });
  };
  createEffect(on(() => [submittedQuery(), props.query, props.fetching, props.titles[0], firstEntityFocus(), props.error] as const,
    ([submitted, query, fetching, first, entity, error]) => {
      if (!submitted || submitted !== query) return;
      if (fetching) { submittedRequestStarted = true; return; }
      if (first || entity) {
        setSubmittedQuery(undefined);
        cancelAnimationFrame(submitFocusFrame);
        focusResults();
      } else if (error || submittedRequestStarted) setSubmittedQuery(undefined);
    }));
  onCleanup(() => cancelAnimationFrame(submitFocusFrame));
  const previewMatches = () => !!previewTitle() && !!selected() && titleKey(previewTitle()!) === titleKey(selected()!);
  const synopsis = () => selected()?.synopsis || (previewMatches() ? preview.data?.title.synopsis : '');
  const previewMessage = () => !selected() ? 'Choose a title to see its description.'
    : synopsis() ? '' : !previewMatches() || preview.isFetching ? 'Loading description…'
      : preview.error ? 'Description unavailable.' : 'No description available.';
  const keydown = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || document.querySelector('dialog[open]') || app.inputRequest() || activeScope() !== 'screen') return;
    if (event.key.length === 1 || event.key === 'Backspace') { event.preventDefault(); event.stopImmediatePropagation(); field?.edit(event.key === 'Backspace' ? 'Delete' : event.key); }
  };
  window.addEventListener('keydown', keydown, true);
  onCleanup(() => { clearTimeout(timer); window.removeEventListener('keydown', keydown, true); });
  return <Column width={1728} height={848} gap={24} scroll="none">
    <view width={1728} height={114}>
      <Row x={488} y={24} width={752} height={90} gap={24} onUp={() => restoreFocus('nav-search')}>
        <Button id="search-mode-media" label="Movies & TV" width={220} selected={props.mode === 'media'} action={() => switchMode('media')} />
        <Button id="search-mode-anime" label="Anime" width={140} selected={props.mode === 'anime'} action={() => switchMode('anime')} />
        <Button id="search-mode-people" label="People" width={160} selected={props.mode === 'people'} action={() => switchMode('people')} />
        <Button id="search-mode-studios" label="Studios" width={160} selected={props.mode === 'studios'} action={() => switchMode('studios')} />
      </Row>
    </view>
    <view width={1728} height={710} clipping={[0, 20, 20, 20]} forwardFocus={0}>
      <Row width={1728} height={710} gap={32}>
        <Column width={400} height={710} gap={20} scroll="none">
          <view width={400} height={88}>
            <view y={12} width={400} height={76}>
              <TextField id="search-field" label={label()} placeholder="Search" value={draft()} change={change} width={400} maxLength={64} autofocus={!props.restore}
                activate={focusField} handle={handle => field = handle} up={() => restoreFocus(`search-mode-${props.mode}`)}
                down={() => restoreFocus(app.host.voice ? 'search-voice' : 'search-poster-size')} right={rightToResults} submit={() => submit()} />
            </view>
          </view>
          <Show when={app.host.voice}>
            <Button id="search-voice" label="Voice search" icon="microphone" width={400} height={64} action={() => app.run(async () => {
              const text = await app.platform.call<string | null>('voice.search');
              if (text) submit(text);
            })} />
          </Show>
          <Show when={!props.query}><Status width={400} message="Use your remote or type a title." /></Show>
          <Show when={selected()} keyed>{title => <view width={400} height={510} color={palette.panelSolid} borderRadius={20}>
            <Column x={20} y={20} width={360} height={470} gap={14} scroll="none">
              <text skipFocus width={360} height={80} fontSize={34} fontFamily="Roboto700" maxLines={2}>{title.name}</text>
              <text skipFocus width={360} height={36} fontSize={22} color={palette.muted} maxLines={1}>{[title.year, title.rating ? `Rating ${title.rating}` : '', title.genres].filter(Boolean).join('   ·   ')}</text>
              <Show when={synopsis()}><text skipFocus width={360} height={310} fontSize={24} color={palette.foreground} maxLines={8}>{synopsis()}</text></Show>
              <Show when={previewMessage()}><Status width={360} message={previewMessage()} /></Show>
            </Column>
          </view>}</Show>
        </Column>
        <Column width={1296} height={710} gap={12} scroll="none" onLeft={() => restoreFocus('search-field')}>
          <Row width={1296} height={64} gap={12}>
            <Button label={notice()} action={() => {}} width={1156} height={64} fontSize={21} quiet disabled={!notice()} />
            <Button id="search-poster-size" label={`Poster size: ${posterSize()}`} icon={`grid-${posterSize()}`} iconOnly iconSize={40} width={128} height={64} selected action={cyclePosterSize} />
          </Row>
          <Show when={props.pending}><Status width={1296} message="Searching…" /></Show>
          <Show when={['media', 'anime'].includes(props.mode) && props.query && !props.pending && !props.error && !props.titles.length}><Status width={1296} message={`No results for “${props.query}”. Try a different title.`} /></Show>
          <Show when={props.mode === 'people' || props.mode === 'studios' ? props.prefix : undefined} keyed>{prefix => <EntityResults kind={props.mode as 'people' | 'studios'} query={props.query} prefix={prefix} width={1296} firstFocus={setFirstEntityFocus} />}</Show>
          <Show when={props.prefix} keyed>{prefix => <Show when={posterSize()} keyed>{size => <Show when={props.titles.length}>
            <TitleGrid titles={props.titles} prefix={prefix} columns={posterLayouts[size].columns} rowGap={posterLayouts[size].gap} width={1296} height={634} initial={gridInitial(prefix)} autofocus={props.restore} compact focus={(title, index) => { setGridFocus({ prefix, index }); selectTitle(title); props.focus(title, index); }} open={props.open} end={props.end} />
          </Show>}</Show>}</Show>
        </Column>
      </Row>
    </view>
  </Column>;
}
