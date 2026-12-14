import { describe, expect, it, vi } from 'vitest';
import type { Platform } from '../src/platform/platform';
import { OmdbService, TraktService } from '../src/services/metadata-fallback';

const title = { id: 'tt1234567', type: 'movie' as const, name: 'Northbound', year: '2026', genres: [] };

function platform(call: (method: string, args?: Record<string, unknown>) => unknown) {
  const mock = vi.fn(async (method: string, args?: Record<string, unknown>) => call(method, args));
  return { host: { call: mock } as unknown as Platform, mock };
}

describe('metadata credential fallbacks', () => {
  it('does not request Trakt until a client ID is configured', async () => {
    const { host, mock } = platform(method => method === 'api-credentials.status' ? { trakt: false, omdb: false } : undefined);
    const service = new TraktService(host);
    await expect(service.trending('movie', 1)).resolves.toBeUndefined();
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('maps Trakt trending records into discovery titles', async () => {
    const { host, mock } = platform(method => method === 'api-credentials.status'
      ? { trakt: true, omdb: false }
      : { status: 200, body: JSON.stringify([{ watchers: 24, movie: { title: 'Northbound', year: 2026, rating: 7.8, ids: { imdb: 'tt1234567', tmdb: 42, trakt: 11 } } }]) });
    const service = new TraktService(host);
    await expect(service.trending('movie', 1)).resolves.toMatchObject([
      { id: 'tt1234567', tmdbId: 42, name: 'Northbound', year: '2026', rating: '7.8', watchers: 24 },
    ]);
    expect(mock).toHaveBeenLastCalledWith('http', {
      client: 'trakt', url: 'https://api.trakt.tv/movies/trending?page=1&limit=18',
    }, undefined);
  });

  it('keeps OMDb keys native and rejects a different title for the requested IMDb ID', async () => {
    const { host, mock } = platform(method => method === 'api-credentials.status'
      ? { trakt: false, omdb: true }
      : { status: 200, body: JSON.stringify({ Response: 'True', imdbID: 'tt1234567', Title: 'A Different Film', Year: '2026' }) });
    const service = new OmdbService(host);
    await expect(service.enrich(title)).resolves.toBeUndefined();
    expect(mock).toHaveBeenCalledTimes(2);
    const request = mock.mock.calls[1][1] as { client: string; url: string };
    expect(request.client).toBe('omdb');
    expect(request.url).toContain('i=tt1234567');
    expect(request.url).not.toContain('apikey');
  });

  it('merges safe OMDb metadata only for the matching title', async () => {
    const { host } = platform(method => method === 'api-credentials.status'
      ? { trakt: false, omdb: true }
      : { status: 200, body: JSON.stringify({ Response: 'True', imdbID: 'tt1234567', Title: 'Northbound', Year: '2026', imdbRating: '7.8', Genre: 'Adventure, Drama', Plot: 'A story.', Poster: 'https://images.example/poster.jpg' }) });
    const service = new OmdbService(host);
    await expect(service.enrich(title)).resolves.toEqual({
      year: '2026', rating: '7.8', genres: ['Adventure', 'Drama'], synopsis: 'A story.', poster: 'https://images.example/poster.jpg',
    });
  });
});
