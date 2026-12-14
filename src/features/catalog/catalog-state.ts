import { episodeKey, finished, orderedEpisodes, titleKey, type Detail, type Title, type Viewing } from '../../domain/models';

export type SearchMode = 'media' | 'anime' | 'people' | 'studios';
export const posterLayouts = {
  small: { columns: 8, gap: 8 },
  medium: { columns: 6, gap: 12 },
  large: { columns: 4, gap: 16 },
} as const;
export type PosterSize = keyof typeof posterLayouts;
export function nextPosterSize(size: PosterSize): PosterSize {
  const sizes = Object.keys(posterLayouts) as PosterSize[];
  return sizes[(sizes.indexOf(size) + 1) % sizes.length];
}
export function searchMode(value: unknown): SearchMode { return value === 'anime' || value === 'people' || value === 'studios' ? value : 'media'; }
export function catalogueKey(destination: string, query: string, sort: string, profile: string, auth: number, mode: SearchMode = 'media', animeBaseUrl = '') {
  const key = ['catalog', destination, query, sort, profile, auth] as const;
  return destination === 'search' ? [...key, mode, ...(mode === 'anime' ? [animeBaseUrl] : [])] as const : key;
}
export function shelfQueryKey(destination: string, category: string, query: string, profile: string, auth: number, animeBaseUrl = '') { return ['catalog-shelf', destination, category, query, profile, auth, ...(destination === 'anime' ? [animeBaseUrl] : [])] as const; }
export function browseCategories(destination: string, sort: string, query: string) {
  if (destination === 'anime') return query.trim() ? [{ id: 'search', label: 'Search results' }] : [
    { id: 'most-popular', label: 'Most popular' }, { id: 'top-airing', label: 'Top airing' }, { id: 'recently-updated', label: 'Recently updated' },
  ];
  const categories = [{ id: 'latest', label: 'Latest' }, { id: 'best', label: 'Top rated' }, { id: 'name', label: 'A–Z' }];
  return [...categories.filter(s => s.id === sort), ...categories.filter(s => s.id !== sort)];
}
export function distinctTitles(pages: Title[][]) {
  const seen = new Set<string>();
  return pages.flat().filter(title => { const key = titleKey(title); if (seen.has(key)) return false; seen.add(key); return true; });
}
export function nextCataloguePage(last: Title[], pages: Title[][], page: number) {
  if (!last.length) return undefined;
  const keys = new Set(pages.slice(0, -1).flat().map(titleKey));
  return last.some(title => !keys.has(titleKey(title))) ? page + 1 : undefined;
}
export function resumeViewing(viewing: Viewing[], title: Title) { return viewing.find(v => titleKey(v.title) === titleKey(title) && !finished(v)); }
export function resumeEpisode(detail: Detail, viewing?: Viewing) {
  const episodes = orderedEpisodes(detail.episodes);
  return episodes.find(e => viewing && episodeKey(e) === episodeKey(viewing.episode)) || episodes[0];
}
export function chunk<T>(items: T[], size: number) { return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size)); }
