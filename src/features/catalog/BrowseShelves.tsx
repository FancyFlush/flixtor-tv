import { createMemo, createSignal, Show, type JSX } from 'solid-js';
import { createInfiniteQuery } from '@tanstack/solid-query';
import { useApp } from '../../app/context';
import { series, titleKey, type Title, type Viewing } from '../../domain/models';
import { Status } from '../../ui/components';
import { ContentError } from '../../ui/ContentError';
import { Column } from '@solidtv/solid/primitives';
import { TitleGrid } from './TitleGrid';
import { posterLayouts, type PosterSize } from './catalog-state';
import { matchPlayableTitle, type DiscoveryTitle } from '../../services/cinemeta';
import type { CatalogSort, TrendWindow } from '../../services/tmdb';

type BrowseTitle = Title | DiscoveryTitle;
type BrowsePage = { titles: BrowseTitle[]; page: number; next?: number; notice?: string; source: 'tmdb' | 'provider' | 'cinemeta' | 'trakt' | 'local' };
const CATALOG_REFRESH_INTERVAL = 24 * 60 * 60_000;
const browseTitleKey = (title: BrowseTitle) => 'path' in title ? titleKey(title) : `discovery:${title.type}:${title.id}`;
function nextProviderPage(last: BrowseTitle[], previous: BrowseTitle[][], page: number) {
  if (!last.length) return undefined;
  const seen = new Set(previous.flatMap(titles => titles.map(browseTitleKey)));
  return last.some(title => !seen.has(browseTitleKey(title))) ? page + 1 : undefined;
}
const normalized = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function hasGenre(title: BrowseTitle, label: string) {
  if (!label) return false;
  const genres = 'path' in title ? (title.genres || '').split(/[,|]/) : title.genres;
  return genres.some(genre => normalized(genre) === normalized(label));
}
function releaseDate(title: BrowseTitle): { date: Date; yearOnly: boolean } | undefined {
  const value = 'released' in title && typeof title.released === 'string' ? title.released : title.year;
  const match = /^(\d{4})(?:-(\d{2})-(\d{2}))?$/.exec(value || '');
  if (!match) return;
  if (!match[2]) return { date: new Date(Date.UTC(Number(match[1]), 0, 1)), yearOnly: true };
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? undefined : { date, yearOnly: false };
}
function periodMatch(title: BrowseTitle, period: TrendWindow, now = new Date()) {
  if (period === 'all') return true;
  const release = releaseDate(title);
  if (!release) return true;
  if (release.yearOnly) return period === 'year' ? release.date.getUTCFullYear() === now.getUTCFullYear() : true;
  const since = new Date(now);
  if (period === 'year') since.setUTCMonth(0, 1);
  else if (period === 'month') since.setUTCDate(since.getUTCDate() - 29);
  else if (period === 'week') since.setUTCDate(since.getUTCDate() - 6);
  since.setUTCHours(0, 0, 0, 0);
  const through = new Date(now); through.setUTCHours(23, 59, 59, 999);
  return release.date >= since && release.date <= through;
}
function isBrowseTitle(value: unknown): value is BrowseTitle {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === 'string' && typeof item.name === 'string'
    && (typeof item.path === 'string' || item.type === 'movie' || item.type === 'series');
}
function cachedBrowseTitles(app: ReturnType<typeof useApp>, destination: string, sort: CatalogSort, period: TrendWindow, genreId?: number, genreLabel = ''): BrowseTitle[] {
  const titles: BrowseTitle[] = [];
  for (const query of app.queries.getQueryCache().getAll()) {
    const key = query.queryKey;
    if (key[0] !== 'catalog-browse' || key[1] !== destination) continue;
    const exactFilters = key[2] === sort && key[3] === period && key[4] === genreId;
    const data = query.state.data;
    if (!data || typeof data !== 'object' || !('pages' in data) || !Array.isArray(data.pages)) continue;
    for (const page of data.pages) {
      if (!page || typeof page !== 'object' || !('titles' in page) || !Array.isArray(page.titles)) continue;
      for (const item of page.titles) {
        if (!isBrowseTitle(item)) continue;
        if (exactFilters || (genreId === undefined || hasGenre(item, genreLabel))
          && periodMatch(item, period)) titles.push(item);
      }
    }
  }
  return [...new Map(titles.map(title => [browseTitleKey(title), title])).values()];
}

export function BrowseShelves(props: {
  sort: CatalogSort; period: TrendWindow; destination: string; posterSize: PosterSize; genreId?: number; genreLabel?: string;
  header?: JSX.Element; prefix: string; initial?: number; viewing: Viewing[];
  focus(shelf: string, title: BrowseTitle, index: number, rail: number, id: string): void;
  open(title: BrowseTitle, id: string): void;
}) {
  const app = useApp();
  const [selectedIndex, setSelectedIndex] = createSignal(props.initial || 0);
  let gridMounted = false;
  const anime = () => props.destination === 'anime';
  const mediaKind = () => props.destination === 'movies' ? 'movie' as const : 'tv' as const;
  const providerName = () => anime() ? 'HiAnime' : 'FlixTor';
  const tmdbGenres = () => anime()
    ? props.genreId && props.genreId !== 16 ? [16, props.genreId] : 16
    : props.genreId;
  const supplementalKind = () => anime() || props.destination === 'shows' ? 'series' as const : 'movie' as const;
  function providerNotice(titles: BrowseTitle[], metadataUnavailable: boolean, traktApplied = false, traktUnavailable = false) {
    const notes: string[] = [];
    if (props.sort === 'popular' && props.period !== 'all') notes.push('Provider popularity has no time window; using its overall ranking.');
    if (traktApplied) notes.push('Trakt trending order is applied where titles match.');
    else if (traktUnavailable) notes.push('Trakt ranking is unavailable; keeping provider order.');
    if (props.period !== 'all' && titles.some(title => {
      const release = releaseDate(title);
      return !release || props.period !== 'year' && release.yearOnly;
    }))
      notes.push('Some release dates are incomplete, so this time filter is approximate.');
    if (props.genreId !== undefined && metadataUnavailable) notes.push('Genre filtering uses only metadata available from the provider or cache.');
    if (props.sort === 'rated' && anime()) notes.push('HiAnime does not provide ratings; showing top-airing results.');
    return `${app.host.tmdb ? 'TMDB unavailable' : 'TMDB is not configured'}. Showing best-available ${providerName()} results.${notes.length ? ` ${notes.join(' ')}` : ''}`;
  }
  async function rawProviderPage(page: number, signal: AbortSignal): Promise<{ titles: Title[]; next?: number }> {
    if (anime()) {
      const category = props.sort === 'popular' ? 'most-popular' : props.sort === 'rated' ? 'top-airing' : 'recently-updated';
      const titles = await app.anime.category(category, page, signal);
      return { titles, next: titles.length >= 18 ? page + 1 : undefined };
    }
    if (props.sort === 'popular') {
      const shelves = await app.flixtor.home(signal);
      const popular = (shelves.find(shelf => shelf.label.toLowerCase() === 'popular')?.titles || [])
        .filter(title => series(title) === (props.destination === 'shows'));
      return { titles: popular.slice((page - 1) * 18, page * 18), next: popular.length > page * 18 ? page + 1 : undefined };
    }
    const titles = await app.flixtor.browse(props.destination === 'shows' ? 'tvshows' : 'movies', page, props.sort === 'rated' ? 'best' : 'latest', signal);
    return { titles, next: titles.length >= 18 ? page + 1 : undefined };
  }
  async function filteredProviderTitles(titles: Title[], signal: AbortSignal) {
    let metadata: DiscoveryTitle[] = [], metadataUnavailable = false;
    if (props.genreId !== undefined || props.sort === 'rated') {
      try {
        metadata = await app.cinemeta.catalog(supplementalKind(), props.sort === 'rated' ? 'imdbRating' : 'top', props.genreLabel, signal);
      } catch (error) {
        if (signal.aborted) throw error;
        metadataUnavailable = true;
      }
    }
    const enriched = titles.map(title => {
      const match = metadata.find(item => matchPlayableTitle(item, [title]));
      return {
        title: match ? { ...title, year: title.year || match.year, rating: match.rating || title.rating,
          genres: title.genres || match.genres.join(', '), poster: title.poster || match.poster, backdrop: title.backdrop || match.backdrop } : title,
        matchedMetadata: !!match,
      };
    }).filter(({ title, matchedMetadata }) =>
      (props.genreId === undefined || hasGenre(title, props.genreLabel || '') || matchedMetadata)
      && periodMatch(title, props.period));
    if (props.sort === 'rated') enriched.sort((a, b) => Number(b.title.rating || 0) - Number(a.title.rating || 0));
    return { titles: enriched.map(item => item.title), metadataUnavailable };
  }
  async function providerPage(page: number, signal: AbortSignal): Promise<BrowsePage> {
    let nextPage = page, result: BrowsePage = { titles: [], page, source: 'provider' };
    let metadataUnavailable = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const sourcePage = await rawProviderPage(nextPage, signal);
      const filtered = await filteredProviderTitles(sourcePage.titles, signal);
      result = { titles: filtered.titles, page: nextPage, next: sourcePage.next, source: 'provider' };
      metadataUnavailable ||= filtered.metadataUnavailable;
      if (result.titles.length || !sourcePage.next || attempt === 3) break;
      nextPage = sourcePage.next;
    }
    let traktApplied = false, traktUnavailable = false;
    if (props.sort === 'popular' && !anime() && result.titles.length) {
      try {
        const trending = await app.trakt.trending(supplementalKind(), page, signal);
        if (trending?.length) {
          const originalOrder = new Map(result.titles.map((title, index) => [browseTitleKey(title), index]));
          const ranks = new Map<string, number>();
          const candidates = result.titles.filter((candidate): candidate is Title => 'path' in candidate);
          trending.forEach((title, index) => {
            const match = matchPlayableTitle(title, candidates);
            if (match) ranks.set(browseTitleKey(match), index);
          });
          if (ranks.size) {
            result.titles.sort((a, b) => (ranks.get(browseTitleKey(a)) ?? Number.MAX_SAFE_INTEGER)
              - (ranks.get(browseTitleKey(b)) ?? Number.MAX_SAFE_INTEGER)
              || (originalOrder.get(browseTitleKey(a)) || 0) - (originalOrder.get(browseTitleKey(b)) || 0));
            traktApplied = true;
          }
        }
      } catch (error) {
        if (signal.aborted) throw error;
        traktUnavailable = true;
      }
    }
    result.notice = providerNotice(result.titles, metadataUnavailable, traktApplied, traktUnavailable);
    return result;
  }
  async function cinemetaPage(page: number, signal: AbortSignal): Promise<BrowsePage | undefined> {
    if (anime()) return;
    const catalog = props.sort === 'rated' ? 'imdbRating' : 'top';
    const titles = await app.cinemeta.catalog(supplementalKind(), catalog, props.genreLabel, signal);
    const filtered = titles.filter(title => periodMatch(title, props.period)
      && (props.genreId === undefined || title.genres.some(genre => normalized(genre) === normalized(props.genreLabel || ''))));
    if (props.sort === 'latest') filtered.sort((a, b) => (b.year || '').localeCompare(a.year || ''));
    if (props.sort === 'rated') filtered.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    const start = (page - 1) * 18, selected = filtered.slice(start, start + 18);
    if (!selected.length) return;
    let omdbUnavailable = false;
    const enriched = await Promise.all(selected.map(async title => {
      if (title.poster && title.synopsis && title.rating) return title;
      try {
        const extra = await app.omdb.enrich(title, signal);
        return extra ? {
          ...title,
          poster: title.poster || extra.poster,
          synopsis: title.synopsis || extra.synopsis,
          rating: title.rating || extra.rating,
          year: title.year || extra.year,
          genres: title.genres.length ? title.genres : extra.genres || [],
        } : title;
      } catch (error) {
        if (signal.aborted) throw error;
        omdbUnavailable = true;
        return title;
      }
    }));
    return {
      titles: enriched, page, next: filtered.length > page * 18 ? page + 1 : undefined, source: 'cinemeta',
      notice: `TMDB is ${app.host.tmdb ? 'unavailable' : 'not configured'}. Showing Cinemeta catalogue results; popularity windows and missing dates may be approximate.${omdbUnavailable ? ' OMDb enrichment is unavailable.' : ''}`,
    };
  }
  async function traktPage(page: number, signal: AbortSignal): Promise<BrowsePage | undefined> {
    if (anime()) return;
    const titles = await app.trakt.trending(supplementalKind(), page, signal);
    if (!titles?.length) return;
    const filtered = titles.filter(title => periodMatch(title, props.period)
      && (props.genreId === undefined || title.genres.some(genre => normalized(genre) === normalized(props.genreLabel || ''))));
    if (!filtered.length) return;
    return {
      titles: filtered, page, next: titles.length === 18 ? page + 1 : undefined, source: 'trakt',
      notice: `TMDB and catalogue results are unavailable. Showing Trakt trending titles; its popularity list does not provide a matching time window.`,
    };
  }
  function localPage(page: number): BrowsePage | undefined {
    const all = cachedBrowseTitles(app, props.destination, props.sort, props.period, props.genreId, props.genreLabel);
    if (!all.length) return;
    const ordered = props.sort === 'rated'
      ? [...all].sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0))
      : all;
    const start = (page - 1) * 18, titles = ordered.slice(start, start + 18);
    return { titles, page, next: ordered.length > page * 18 ? page + 1 : undefined, source: 'local',
      notice: 'Live catalogue sources are unavailable. Showing saved catalogue results; filters are best-effort.' };
  }
  async function fallbackPage(page: number, signal: AbortSignal): Promise<BrowsePage> {
    const errors: unknown[] = [];
    try {
      const result = await providerPage(page, signal);
      if (result.titles.length) return result;
    } catch (error) {
      if (signal.aborted) throw error;
      errors.push(error);
    }
    try {
      const result = await cinemetaPage(page, signal);
      if (result) return result;
    } catch (error) {
      if (signal.aborted) throw error;
      errors.push(error);
    }
    try {
      const result = await traktPage(page, signal);
      if (result) return result;
    } catch (error) {
      if (signal.aborted) throw error;
      errors.push(error);
    }
    const saved = localPage(page);
    if (saved) return saved;
    if (errors.length) throw new AggregateError(errors, 'All available catalogue sources failed.');
    return { titles: [], page, source: 'provider', notice: 'No titles are available from the catalogue sources.' };
  }
  const query = createInfiniteQuery(() => ({
    queryKey: ['catalog-browse', props.destination, props.sort, props.period, props.genreId, app.profileId(), app.authRevision(), app.data.animeBaseUrl],
    initialPageParam: 1,
    maxPages: 8,
    staleTime: CATALOG_REFRESH_INTERVAL,
    queryFn: async ({ pageParam, signal }): Promise<BrowsePage> => {
      if (app.host.tmdb) {
        let tmdbResult: Awaited<ReturnType<typeof app.tmdb.catalog>>;
        try {
          tmdbResult = await app.tmdb.catalog(mediaKind(), props.sort, props.period, pageParam, signal, tmdbGenres(), anime() ? 'ja' : undefined);
        } catch (error) {
          if (signal.aborted) throw error;
          try {
            return await fallbackPage(pageParam, signal);
          } catch (fallbackError) {
            const saved = localPage(pageParam);
            if (saved) return saved;
            throw new AggregateError([error, fallbackError], `TMDB and ${providerName()} could not load catalogue results.`);
          }
        }
        if (tmdbResult.titles.length) return { ...tmdbResult, source: 'tmdb' };
        try {
          const fallback = await fallbackPage(pageParam, signal);
          return fallback.titles.length ? fallback : { ...tmdbResult, source: 'tmdb' };
        } catch (error) {
          if (signal.aborted) throw error;
          const saved = localPage(pageParam);
          if (saved) return saved;
          throw new AggregateError([error], 'TMDB returned no titles and catalogue fallbacks failed.');
        }
      }
      try { return await fallbackPage(pageParam, signal); }
      catch (error) {
        if (signal.aborted) throw error;
        const saved = localPage(pageParam);
        if (saved) return saved;
        throw error;
      }
    },
    getNextPageParam: (last, pages, page) => last.source === 'tmdb' ? last.next : last.next ?? nextProviderPage(last.titles, pages.slice(0, -1).map(item => item.titles), page),
    retry: false,
  }));
  const titles = createMemo(() => {
    const seen = new Set<string>();
    return (query.data?.pages.flatMap(page => page.titles) || []).filter(title => {
      const key = browseTitleKey(title);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map(title => app.applyArtwork(title));
  });
  const notice = () => query.data?.pages.find(page => page.notice)?.notice;
  const statusMessage = () => query.error && titles().length
    ? 'Catalogue refresh failed; showing saved results.'
    : query.isRefetching && titles().length
      ? 'Refreshing catalogue; showing saved results.'
      : notice() || (query.isPending ? 'Loading catalogue…' : !titles().length && !query.error ? 'No titles found.' : '');
  const gridHeight = () => 848 - (statusMessage() ? 105 : 0);
  const loadMore = () => {
    if (query.hasNextPage && !query.isFetching && !query.isFetchNextPageError) void query.fetchNextPage();
  };
  return <Column width={1728} height={848} gap={20} scroll="none">
    <Show when={props.posterSize} keyed>{size => {
      const autofocus = !gridMounted;
      gridMounted = true;
      return <TitleGrid header={props.header} titles={titles()} prefix={props.prefix} columns={posterLayouts[size].columns}
        rowGap={posterLayouts[size].gap} width={1728} height={gridHeight()} compact={size === 'small'}
        initial={selectedIndex()} autofocus={autofocus} viewing={props.viewing} end={loadMore}
        focus={(title, index) => {
          setSelectedIndex(index);
          const shelf = `${props.sort}:${props.period}:${props.genreId || 'all'}`;
          props.focus(shelf, title, index, 0, `${props.prefix}:0:${browseTitleKey(title)}`);
        }}
        open={title => props.open(title, `${props.prefix}:0:${browseTitleKey(title)}`)} />;
    }}</Show>
    <Show when={statusMessage()}>{message => <Status message={message()} />}</Show>
    <ContentError screenKey={props.prefix} operations={[{
      id: 'browse', error: titles().length ? undefined : query.error, fetching: query.isFetching && !titles().length, retry: () => query.refetch(),
    }]} />
  </Column>;
}
