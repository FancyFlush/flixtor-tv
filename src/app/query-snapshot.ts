import { dehydrate, hydrate, type DehydratedState, type QueryClient } from '@tanstack/solid-query';
import type { Platform } from '../platform/platform';

const KEY = 'querySnapshot', VERSION = 1, TTL = 7 * 24 * 60 * 60_000, MAX_SIZE = 1_800_000;
const LONG_LIVED_TTL = 365 * 24 * 60 * 60_000, MAX_CATALOG_QUERIES_PER_DESTINATION = 4, MAX_SEARCH_QUERIES = 8;
type Snapshot = { version: number; savedAt: number; state: DehydratedState };

export async function restoreQuerySnapshot(client: QueryClient, platform: Platform) {
  const raw = await platform.call<string | null>('storage.get', { key: KEY });
  if (!raw) return;
  try {
    const snapshot = JSON.parse(raw) as Snapshot;
    const now = Date.now();
    if (snapshot.version !== VERSION || !Number.isFinite(snapshot.savedAt) || snapshot.savedAt > now + 60_000 || !snapshot.state?.queries) throw new Error('Invalid snapshot');
    const queries = snapshot.state.queries.filter(query => {
      const age = now - query.state.dataUpdatedAt;
      const isLongLived = query.queryKey[0] === 'catalog-browse' || query.queryKey[0] === 'detail'
        || query.queryKey[0] === 'catalog' && query.queryKey[1] === 'search';
      return query.state.data !== undefined && age >= 0 && age <= (isLongLived ? LONG_LIVED_TTL : TTL);
    });
    if (!queries.length) { await platform.call('storage.remove', { key: KEY }); return; }
    hydrate(client, { ...snapshot.state, queries });
  } catch { await platform.call('storage.remove', { key: KEY }); }
}

function retainRecentYears(data: unknown, now: Date) {
  if (!data || typeof data !== 'object' || !('pages' in data) || !Array.isArray(data.pages)) return data;
  const firstYear = now.getUTCFullYear() - 1;
  return {
    ...data,
    pages: data.pages.map(page => {
      if (!page || typeof page !== 'object' || !('titles' in page) || !Array.isArray(page.titles)) return page;
      return {
        ...page,
        titles: page.titles.filter((title: unknown) => {
          if (!title || typeof title !== 'object' || !('year' in title) || typeof title.year !== 'string') return true;
          const year = Number(/^\d{4}/.exec(title.year)?.[0]);
          return !Number.isFinite(year) || year >= firstYear;
        }),
      };
    }),
  };
}

export async function saveQuerySnapshot(client: QueryClient, platform: Platform) {
  const state = dehydrate(client, { shouldDehydrateQuery: query =>
    query.state.data !== undefined && (['catalog-browse', 'discovery', 'home', 'detail'].includes(String(query.queryKey[0]))
      || query.queryKey[0] === 'catalog' && query.queryKey[1] === 'search') });
  const isSearch = (query: DehydratedState['queries'][number]) => query.queryKey[0] === 'catalog' && query.queryKey[1] === 'search';
  const nonCatalog = state.queries.filter(query => query.queryKey[0] !== 'catalog-browse' && !isSearch(query));
  const searches = state.queries.filter(isSearch)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .slice(0, MAX_SEARCH_QUERIES)
    .map(query => ({ ...query, state: { ...query.state, data: retainRecentYears(query.state.data, new Date()) } }));
  const catalog = ['movies', 'shows', 'anime'].flatMap(destination => state.queries
    .filter(query => query.queryKey[0] === 'catalog-browse' && query.queryKey[1] === destination)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .slice(0, MAX_CATALOG_QUERIES_PER_DESTINATION))
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .map(query => ({ ...query, state: { ...query.state, data: retainRecentYears(query.state.data, new Date()) } }));
  let queries = [...nonCatalog, ...searches, ...catalog];
  let raw = JSON.stringify({ version: VERSION, savedAt: Date.now(), state: { ...state, queries } } satisfies Snapshot);
  while (raw.length > MAX_SIZE && searches.length) {
    searches.pop();
    queries = [...nonCatalog, ...searches, ...catalog];
    raw = JSON.stringify({ version: VERSION, savedAt: Date.now(), state: { ...state, queries } } satisfies Snapshot);
  }
  while (raw.length > MAX_SIZE && catalog.length) {
    catalog.pop();
    queries = [...nonCatalog, ...searches, ...catalog];
    raw = JSON.stringify({ version: VERSION, savedAt: Date.now(), state: { ...state, queries } } satisfies Snapshot);
  }
  if (raw.length > MAX_SIZE) { await platform.call('storage.remove', { key: KEY }); return; }
  await platform.call('storage.set', { key: KEY, value: raw });
}
