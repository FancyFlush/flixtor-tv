import { expect, it, vi } from 'vitest';
import { directedMovies, fillArtwork, matchMovie, movieOf, parseMovieMetadata, randomBackdrop, TmdbService, tvOf } from '../src/services/tmdb';
import type { Platform } from '../src/platform/platform';
import { tmdbFixture } from './tmdb-fixtures';
const raw = { id: 42, title: 'The Movie', release_date: '2020-01-01', imdb_id: 'tt1234567', vote_average: 8, vote_count: 500 };
it('keeps metadata IDs separate and rejects malformed IDs and artwork', () => {
  expect(movieOf({ ...raw, poster_path: 'https://untrusted.example/a' })).toMatchObject({ id: 'tmdb:42', tmdbId: 42, imdb: 'tt1234567', poster: undefined });
  expect(movieOf({ ...raw, id: -1 })).toBeUndefined();
});
it('builds separate movie and TV trending identities', () => {
  expect(tvOf({ id: 55, name: 'Popular Show', first_air_date: '2026-01-01', poster_path: '/show.jpg', vote_average: 8.4, vote_count: 800 })).toMatchObject({
    id: 'tmdb:55', tmdbId: 55, type: 'series', name: 'Popular Show', year: '2026', poster: 'https://image.tmdb.org/t/p/w500/show.jpg',
  });
});
it('filters directing filmographies by actual job and deduplicates credits', () => {
  expect(directedMovies({ crew: [{ ...raw, job: 'Writer' }, { ...raw, job: 'Director' }] })).toHaveLength(1);
  const meta = parseMovieMetadata(tmdbFixture('/3/movie/2', new URLSearchParams()));
  expect(meta.directors.map(p => p.name)).toEqual(['Sam Director']);
  expect(meta.cast[0].character).toBe('The traveller'); expect(meta.studios[0].id).toBe(201);
});
it('never resolves ambiguous remakes or series to a playback title', () => {
  const movie = movieOf(raw)!;
  const candidate = { id: '1', name: 'The Movie', year: '2020', path: '/watch/movie/1/a' };
  expect(matchMovie(movie, [candidate])).toBe(candidate);
  expect(matchMovie(movie, [candidate, { ...candidate, id: '2' }])).toBeUndefined();
  expect(matchMovie(movie, [{ ...candidate, year: '2019' }])).toBeUndefined();
  expect(matchMovie(movie, [{ ...candidate, path: '/watch/tv/1/a' }])).toBeUndefined();
  expect(matchMovie(movie, [{ ...candidate, name: 'Alternative', imdb: raw.imdb_id }])).toBeTruthy();
});
it('uses daily and weekly TMDB trending endpoints and paginates monthly discovery', async () => {
  const call = vi.fn(async (_method: string, request: { url: string }) => ({ status: 200, body: JSON.stringify(request.url.includes('/discover/') ? { results: [{ id: 55, name: 'Monthly Show', first_air_date: '2026-01-01', vote_average: 8.4, vote_count: 800 }], total_pages: 2 } : { results: [{ id: 42, title: 'Daily Movie', release_date: '2026-01-01', vote_average: 8, vote_count: 500 }], total_pages: 2 }) }));
  const service = new TmdbService({ call } as unknown as Platform), signal = new AbortController().signal;
  const daily = await service.trending('movie', 'day', 1, signal);
  expect(daily.titles[0]).toMatchObject({ id: 'tmdb:42', name: 'Daily Movie' });
  expect(call.mock.calls[0][1].url).toContain('/trending/movie/day');
  const monthly = await service.trending('tv', 'month', 1, signal);
  expect(monthly.titles[0]).toMatchObject({ id: 'tmdb:55', name: 'Monthly Show', type: 'series' });
  expect(call.mock.calls[1][1].url).toContain('/discover/tv');
  expect(call.mock.calls[1][1].url).toContain('sort_by=popularity.desc');
});
it('chooses a stable best poster and exposes all TMDB backdrops for rotating selections', async () => {
  const call = vi.fn(async (_method: string, request: { url: string }) => ({
    status: 200,
    body: JSON.stringify({
      posters: [
        { file_path: '/lower-rated.jpg', vote_average: 6, vote_count: 100, width: 1200, height: 1800 },
        { file_path: '/best-rated.jpg', vote_average: 8, vote_count: 20, width: 500, height: 750 },
        { file_path: '/best-resolution.jpg', vote_average: 8, vote_count: 20, width: 1000, height: 1500 },
      ],
      backdrops: [{ file_path: '/backdrop-1.jpg' }, { file_path: '/backdrop-2.jpg' }],
    }),
  }));
  const service = new TmdbService({ call } as unknown as Platform);
  const result = await service.images({ type: 'movie', tmdbId: 603, name: 'The Matrix', year: '1999' });
  expect(result).toEqual({
    tmdbId: 603,
    poster: 'https://image.tmdb.org/t/p/w500/best-resolution.jpg',
    backdrops: ['https://image.tmdb.org/t/p/w1280/backdrop-1.jpg', 'https://image.tmdb.org/t/p/w1280/backdrop-2.jpg'],
  });
  expect(new URL(call.mock.calls[0][1].url).pathname).toBe('/3/movie/603/images');
  expect(new URL(call.mock.calls[0][1].url).searchParams.get('include_image_language')).toBe('en,null');
});
it('rotates a selected media backdrop while keeping its best poster stable', () => {
  const choices = ['tmdb-1', 'tmdb-2'];
  expect(randomBackdrop(choices, 'tmdb-1', () => 0)).toBe('tmdb-2');
  expect(randomBackdrop(['only-image'], 'only-image', () => 0)).toBe('only-image');
  const selected = fillArtwork({ poster: 'provider-poster', backdrop: 'provider-backdrop' }, {
    poster: 'best-tmdb-poster', backdrop: 'tmdb-2',
  });
  expect(selected).toEqual({ poster: 'best-tmdb-poster', backdrop: 'tmdb-2' });
});
it('supports year-scoped popular discovery', async () => {
  const call = vi.fn(async (_method: string, request: { url: string }) => ({
    status: 200,
    body: JSON.stringify({ results: [{ id: 56, title: 'Year Movie', release_date: '2026-01-01', vote_average: 8.1, vote_count: 600 }], total_pages: 2 }),
  }));
  const service = new TmdbService({ call } as unknown as Platform);
  const yearly = await service.trending('movie', 'year', 1);
  expect(yearly.titles[0]).toMatchObject({ id: 'tmdb:56', name: 'Year Movie' });
  const url = new URL(call.mock.calls[0][1].url);
  expect(url.pathname).toBe('/3/discover/movie');
  expect(url.searchParams.get('primary_release_date.gte')).toBeTruthy();
  expect(yearly.next).toBe(2);
});
it('supports latest catalogues and Japanese anime TV discovery with combined genres', async () => {
  const call = vi.fn(async (_method: string, request: { url: string }) => ({
    status: 200,
    body: JSON.stringify({ results: [{ id: 57, name: 'Anime Series', first_air_date: '2026-01-01', vote_average: 8.3, vote_count: 600 }], total_pages: 1 }),
  }));
  const service = new TmdbService({ call } as unknown as Platform), signal = new AbortController().signal;
  const latest = await service.catalog('tv', 'latest', 'week', 1, signal, [16, 10759], 'ja');
  expect(latest.titles[0]).toMatchObject({ id: 'tmdb:57', type: 'series', name: 'Anime Series' });
  const request = new URL(call.mock.calls[0][1].url);
  expect(request.pathname).toBe('/3/discover/tv');
  expect(request.searchParams.get('sort_by')).toBe('first_air_date.desc');
  expect(request.searchParams.get('with_genres')).toBe('16,10759');
  expect(request.searchParams.get('with_original_language')).toBe('ja');
  expect(request.searchParams.has('first_air_date.lte')).toBe(true);
  expect(request.searchParams.has('first_air_date.gte')).toBe(false);
});
it('supports all-time popular catalogues without release-date bounds', async () => {
  const call = vi.fn(async (_method: string, request: { url: string }) => ({
    status: 200,
    body: JSON.stringify({ results: [{ ...raw, id: 58 }], total_pages: 1 }),
  }));
  const service = new TmdbService({ call } as unknown as Platform);
  await service.catalog('movie', 'popular', 'all', 1);
  const request = new URL(call.mock.calls[0][1].url);
  expect(request.searchParams.get('sort_by')).toBe('popularity.desc');
  expect(request.searchParams.has('primary_release_date.gte')).toBe(false);
  expect(request.searchParams.has('primary_release_date.lte')).toBe(false);
});
it('filters popular titles by genre and returns title-type-specific recommendations', async () => {
  const call = vi.fn(async (_method: string, request: { url: string }) => {
    const url = new URL(request.url);
    if (url.pathname === '/3/trending/movie/week') return { status: 200, body: JSON.stringify({ results: [
      { ...raw, id: 8, title: 'Comedy Movie', genre_ids: [35] },
      { ...raw, id: 9, title: 'Drama Movie', genre_ids: [18] },
    ], total_pages: 1 }) };
    if (url.pathname === '/3/search/tv') return { status: 200, body: JSON.stringify({ results: [{ id: 77, name: 'Fixture Show', first_air_date: '2024-01-01' }] }) };
    if (url.pathname === '/3/tv/77/recommendations') return { status: 200, body: JSON.stringify({ results: [{ id: 78, name: 'Similar Show', first_air_date: '2025-01-01' }] }) };
    return { status: 200, body: JSON.stringify({}) };
  });
  const service = new TmdbService({ call } as unknown as Platform);
  const filtered = await service.trending('movie', 'week', 1, undefined, 35);
  expect(new URL(call.mock.calls[0][1].url).pathname).toBe('/3/trending/movie/week');
  expect(filtered.titles).toMatchObject([{ name: 'Comedy Movie' }]);
  expect(filtered.titles).toHaveLength(1);
  const related = await service.related({ name: 'Fixture Show', year: '2024', path: '/watch/tv/7/fixture', type: 'SERIES' }, 'tv');
  expect(related[0]).toMatchObject({ name: 'Similar Show', type: 'series' });
  expect(call.mock.calls.at(-1)?.[1].url).toContain('/tv/77/recommendations');
  expect(filtered.titles).toHaveLength(1);
});
it('sorts top-rated titles by selected release period and genre', async () => {
  const call = vi.fn(async (_method: string, request: { url: string }) => ({ status: 200, body: JSON.stringify({ results: [{ ...raw, id: 8 }], total_pages: 1 }) }));
  const service = new TmdbService({ call } as unknown as Platform), signal = new AbortController().signal;
  await service.rated('movie', 'five-years', 1, signal, 99);
  const request = new URL(call.mock.calls[0][1].url);
  expect(request.pathname).toBe('/3/discover/movie');
  expect(request.searchParams.get('sort_by')).toBe('vote_average.desc');
  expect(request.searchParams.get('with_genres')).toBe('99');
  expect(request.searchParams.get('vote_count.gte')).toBe('10');
  expect(request.searchParams.get('primary_release_date.gte')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(request.searchParams.get('primary_release_date.lte')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await service.rated('tv', 'all', 1, signal);
  const allTime = new URL(call.mock.calls[1][1].url);
  expect(allTime.pathname).toBe('/3/discover/tv');
  expect(allTime.searchParams.get('vote_count.gte')).toBe('200');
  expect(allTime.searchParams.has('first_air_date.gte')).toBe(false);
});
it('uses dedicated scope, propagates AbortSignal, and paginates director results after filtering', async () => {
  const call = vi.fn(async () => ({ status: 200, body: JSON.stringify({ crew: [{ ...raw, job: 'Writer' }, { ...raw, job: 'Director' }] }) }));
  const service = new TmdbService({ call } as unknown as Platform), signal = new AbortController().signal;
  const results = await service.movies({ kind: 'director', entity: 9, page: 1 }, signal);
  expect(results.titles).toHaveLength(1); expect(results.next).toBeUndefined();
  expect(call).toHaveBeenCalledWith('http', expect.objectContaining({ client: 'tmdb', url: expect.stringContaining('/person/9/movie_credits') }), signal);
});
