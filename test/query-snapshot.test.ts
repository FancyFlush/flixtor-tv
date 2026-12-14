import { QueryClient } from '@tanstack/solid-query';
import { describe, expect, it } from 'vitest';
import { restoreQuerySnapshot, saveQuerySnapshot } from '../src/app/query-snapshot';
import type { Platform } from '../src/platform/platform';

describe('query startup snapshot', () => {
  it('restores discovery data before Home refetches', async () => {
    const storage = new Map<string, string>();
    const platform = { async call(method: string, args: Record<string, string> = {}) {
      if (method === 'storage.get') return storage.get(args.key) || null;
      if (method === 'storage.set') { storage.set(args.key, args.value); return true; }
      if (method === 'storage.remove') { storage.delete(args.key); return true; }
      return null;
    } } as unknown as Platform;
    const source = new QueryClient();
    source.setQueryData(['discovery', 'movie', 'top'], [{ id: 'tt1234567', name: 'Northbound' }]);
    source.setQueryData(['search', 'private'], ['exclude']);
    await saveQuerySnapshot(source, platform);

    const restored = new QueryClient();
    await restoreQuerySnapshot(restored, platform);
    expect(restored.getQueryData(['discovery', 'movie', 'top'])).toEqual([{ id: 'tt1234567', name: 'Northbound' }]);
    expect(restored.getQueryData(['search', 'private'])).toBeUndefined();
    source.clear(); restored.clear();
  });

  it('keeps one year of browse and episode details while pruning older catalogue titles', async () => {
    const storage = new Map<string, string>();
    const platform = { async call(method: string, args: Record<string, string> = {}) {
      if (method === 'storage.get') return storage.get(args.key) || null;
      if (method === 'storage.set') { storage.set(args.key, args.value); return true; }
      if (method === 'storage.remove') { storage.delete(args.key); return true; }
      return null;
    } } as unknown as Platform;
    const key = ['catalog-browse', 'movies', 'rated', 'all', 35, 'default', 0, 'https://hianime.fm'] as const;
    const currentYear = new Date().getUTCFullYear();
    const source = new QueryClient();
    source.setQueryData(key, { pages: [{ page: 1, source: 'provider', titles: [
      { id: 'recent', name: 'Recent', year: String(currentYear) },
      { id: 'previous-year', name: 'Previous year', year: String(currentYear - 1), poster: 'https://flixtor.to/posters/previous.jpg', source: 'FLIXTOR' },
      { id: 'old', name: 'Old', year: String(currentYear - 2) },
      { id: 'unknown', name: 'Unknown year' },
    ] }], pageParams: [1] });
    const detailKey = ['detail', 't:1', 'default', 0] as const;
    const expiredBrowseKey = ['catalog-browse', 'shows', 'latest', 'all', undefined, 'default', 0] as const;
    const detail = { title: { id: '1', name: 'Series', poster: 'https://hianime.fm/posters/series.jpg', source: 'HIANIME' }, episodes: [{ season: 1, number: 1, name: 'Pilot', providerId: '123' }] };
    source.setQueryData(detailKey, detail);
    source.setQueryData(['detail', 't:expired', 'default', 0], detail, { updatedAt: Date.now() - 366 * 24 * 60 * 60_000 });
    source.setQueryData(expiredBrowseKey, { pages: [], pageParams: [] }, { updatedAt: Date.now() - 366 * 24 * 60 * 60_000 });
    source.setQueryData(['discovery', 'movie', 'top'], [{ id: 'tt1234567', name: 'Expired discovery' }], { updatedAt: Date.now() - 8 * 24 * 60 * 60_000 });
    await saveQuerySnapshot(source, platform);

    storage.set('querySnapshot', JSON.stringify({ ...JSON.parse(storage.get('querySnapshot')!), savedAt: Date.now() - 8 * 24 * 60 * 60_000 }));
    const restored = new QueryClient();
    await restoreQuerySnapshot(restored, platform);
    const browse = restored.getQueryData<{ pages: Array<{ titles: Array<{ id: string; poster?: string; source?: string }> }> }>(key);
    expect(browse?.pages[0].titles.map(title => title.id)).toEqual(['recent', 'previous-year', 'unknown']);
    expect(browse?.pages[0].titles[1]).toMatchObject({ poster: 'https://flixtor.to/posters/previous.jpg', source: 'FLIXTOR' });
    expect(restored.getQueryData(detailKey)).toEqual(detail);
    expect(restored.getQueryData(['detail', 't:expired', 'default', 0])).toBeUndefined();
    expect(restored.getQueryData(expiredBrowseKey)).toBeUndefined();
    expect(restored.getQueryData(['discovery', 'movie', 'top'])).toBeUndefined();
    source.clear(); restored.clear();
  });
});
