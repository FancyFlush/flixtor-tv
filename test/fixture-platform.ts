import { catalogFixture } from './catalog-fixture';
import { tmdbFixture } from './tmdb-fixtures';
import fixtures from './fixtures/http.json';
import type { Platform, PlatformEvent, PlayerEvent } from '../src/platform/platform';
import { deviceInput } from '../src/ui/device-input';

/** Development fixtures only. Production never substitutes mock networking. */
const episodeInfoFixture = (episode: string) => `<div class="text-dark"><div class="d-flex mx-1 mt-1"><div class="text-info t14 poptitle">Chapter ${episode}</div></div><div class="d-flex mt-1 mx-2 t12">Fixture synopsis for Chapter ${episode}.</div><div class="d-flex my-1 p-1 justify-content-between t12 graybg"><div><span class="fa fa-calendar"></span> Sun, Oct 26th, 2025</div></div><div class="d-flex my-1 p-1 justify-content-between t12 graybg"><div><span class="fa fa-star"></span> 8.2 /10 (120 votes)</div><div><span class="fa fa-certificate"></span> TV-14</div></div></div>`;
export function fixturePlatform(): Platform {
  const input = deviceInput();
  const listeners = new Set<(event: PlatformEvent) => void>();
  const apiCredentials = new Map<string, string>();
  let player: PlayerEvent = { id: '', position: 0, duration: 120_000, buffered: 120_000, playing: false, playRequested: false, buffering: false, ended: false, time: performance.now(), tracks: [], bytes: 0, byteLimit: 1_000_000 };
  const timer = setInterval(() => {
    const now = performance.now(); if (player.playing) player.position = Math.min(player.duration, player.position + now - player.time);
    player = { ...player, time: now, ended: player.position >= player.duration };
    if (player.ended) player.playing = false;
    if (player.id) listeners.forEach(fn => fn({ type: 'player', value: { ...player } }));
  }, 250);
  async function digest(profile: string, pin: string) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${profile}:${pin}`)))].map(b => b.toString(16).padStart(2, '0')).join(''); }
  async function call<T>(method: string, args: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    let value: unknown = null;
    if (method === 'voice.search') { const response = JSON.parse(localStorage.getItem('flixtor-fixture:voice') || 'null'); if (response?.delay) await new Promise(resolve => setTimeout(resolve, response.delay)); signal?.throwIfAborted(); return (response?.text || null) as T; }
    if (method === 'ready') value = { platform: 'browser-fixture', version: 'development', versionCode: 2, sdk: 34, commit: 'fixture', reportUrl: '', contribution: false, tmdb: localStorage.getItem('flixtor-fixture:tmdb') === 'true', voice: localStorage.getItem('flixtor-fixture:voice') !== null };
    else if (method === 'api-credentials.status') value = { trakt: apiCredentials.has('trakt'), omdb: apiCredentials.has('omdb') };
    else if (method === 'api-credentials.set') { const name = String(args.name); if (!['trakt', 'omdb'].includes(name)) throw new Error('Invalid credential'); apiCredentials.set(name, String(args.value)); value = true; }
    else if (method === 'api-credentials.remove') { const name = String(args.name); if (!['trakt', 'omdb'].includes(name)) throw new Error('Invalid credential'); apiCredentials.delete(name); value = true; }
    else if (method === 'storage.get') value = localStorage.getItem('flixtor-fixture:' + args.key);
    else if (method === 'storage.set') localStorage.setItem('flixtor-fixture:' + args.key, String(args.value));
    else if (method === 'storage.remove') localStorage.removeItem('flixtor-fixture:' + args.key);
    else if (method === 'legacy') value = {};
    else if (method === 'input') value = await input.open(args);
    else if (method === 'credentials.verify') { const stored = localStorage.getItem(`flixtor-fixture:pin:${args.profile}`); value = !stored || stored === await digest(String(args.profile), String(args.pin)); }
    else if (method === 'credentials.commit') { localStorage.setItem(`flixtor-fixture:pin:${args.profile}`, args.pin ? await digest(String(args.profile), String(args.pin)) : ''); localStorage.setItem('flixtor-fixture:app', String(args.value)); }
    else if (method === 'http') {
      const url = new URL(String(args.url)); const path = url.pathname;
      const overrides = JSON.parse(localStorage.getItem('flixtor-fixture:httpOverrides') || '{}') as Record<string, { status?: number; body: string; delay?: number }>;
      const override = overrides[path + url.search] || overrides[path];
      const requests = JSON.parse(sessionStorage.getItem('flixtor-fixture:requests') || '[]') as string[];
      sessionStorage.setItem('flixtor-fixture:requests', JSON.stringify([...requests.slice(-199), path + url.search]));
      const delay = override?.delay ?? Number(localStorage.getItem('flixtor-fixture:httpDelay') || 0);
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, Math.min(delay, 5000)));
      signal?.throwIfAborted();
      if (override) return { status: override.status ?? 200, body: override.body, location: '' } as T;
      const entries = fixtures as Record<string, string>;
      const discovery = url.hostname === 'cinemeta-catalogs.strem.io' ? (() => {
        const [, type, catalog] = /\/catalog\/(movie|series)\/([^/.]+)\.json$/.exec(path) || [];
        const metas = type === 'movie'
          ? Array.from({ length: catalog === 'imdbRating' ? 12 : 18 }, (_, index) => ({
              id: `tt${String(1234567 + index).padStart(7, '0')}`, type, name: index === 0 ? 'Northbound' : index === 1 ? 'Quiet Harbour' : `Popular Movie ${index + 1}`,
              releaseInfo: String(2018 + index % 9), poster: `https://image.tmdb.org/t/p/w500/movie-${index + 1}.jpg`,
              background: `https://image.tmdb.org/t/p/original/movie-bg-${index + 1}.jpg`, genres: index % 2 ? ['Drama'] : ['Adventure'],
              description: 'A fixture film.', imdbRating: (7 + (index % 14) / 10).toFixed(1),
            }))
          : Array.from({ length: catalog === 'imdbRating' ? 12 : 18 }, (_, index) => ({
              id: `tt${String(1234569 + index).padStart(7, '0')}`, type, name: index === 0 ? 'The Test Series' : `Popular Series ${index + 1}`,
              releaseInfo: String(2018 + index % 9), poster: `https://image.tmdb.org/t/p/w500/series-${index + 1}.jpg`,
              background: `https://image.tmdb.org/t/p/original/series-bg-${index + 1}.jpg`, genres: ['Drama'],
              description: 'A fixture series.', imdbRating: (7.2 + (index % 16) / 10).toFixed(1),
            }));
        return JSON.stringify({ metas });
      })() : undefined;
      const body = (args.client === 'tmdb' ? JSON.stringify(tmdbFixture(path, url.searchParams)) : undefined) ?? discovery ?? (args.client === 'anime' ? path.includes('/episode/list/') ? fixtures.animeEpisodes : path.includes('/episode/servers') ? fixtures.animeServers : path.includes('/mal/') ? fixtures.animeEmbed : ['/most-popular', '/top-airing', '/recently-updated', '/search'].includes(path) ? fixtures.anime : fixtures.animeDetail : entries[path] ?? (path.startsWith('/ajax/info/e/') ? episodeInfoFixture(path.split('/').at(-1) || '1') : path.startsWith('/ajax/v4/') ? fixtures.stream : path.startsWith('/watch/movie/') ? fixtures.detail.replaceAll('class=eplist', 'class=fixture-episode') : path.startsWith('/watch/') ? fixtures.detail : path.startsWith('/show/') ? catalogFixture(fixtures.catalog, url.searchParams.get('sort'), url.searchParams.get('page')) : args.client === 'flixtor' && path.startsWith('/search/') ? fixtures.catalog : '{}'));
      const sourceFixture = args.client === 'trakt'
        ? JSON.stringify([{ watchers: 500, movie: { title: 'Northbound', year: 2026, ids: { imdb: 'tt1234567', tmdb: 2, trakt: 11 } } }])
        : args.client === 'omdb'
          ? JSON.stringify({ Response: 'True', imdbID: url.searchParams.get('i'), Title: 'Northbound', Year: '2026', imdbRating: '7.8', Genre: 'Adventure, Drama', Plot: 'A fixture film.', Poster: 'https://image.tmdb.org/t/p/w500/movie-1.jpg' })
          : undefined;
      value = { status: 200, body: sourceFixture ?? body, location: '' };
    } else if (method === 'player.load') player = { ...player, id: String(args.id), position: Number(args.position || 0), playing: args.play !== false, playRequested: args.play !== false, error: undefined, ended: false, time: performance.now() };
    else if (method === 'player.command' && args.id === player.id) {
      if (args.action === 'seek') {
        const from = player.position, position = Number(args.position);
        player.position = position;
        const seeks = JSON.parse(sessionStorage.getItem('flixtor-fixture:playerSeeks') || '[]') as { from: number; position: number }[];
        sessionStorage.setItem('flixtor-fixture:playerSeeks', JSON.stringify([...seeks.slice(-19), { from, position }]));
      }
      if (args.action === 'play' || args.action === 'pause') player.playing = player.playRequested = args.action === 'play';
      if (args.action === 'stop') player = { ...player, id: '', playing: false, playRequested: false };
    } else if (method === 'art') {
      const fixture = localStorage.getItem('flixtor-fixture:art');
      value = fixture ? fixture.replace(';base64,', `;fixture=${encodeURIComponent(String(args.url))};base64,`) : '';
    }
    return value as T;
  }
  return { call, onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); }, dispose() { input.dispose(); clearInterval(timer); listeners.clear(); } };
}
