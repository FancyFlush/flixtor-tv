import { expect, test, type Page } from '@playwright/test';
import { dehydrate, QueryClient } from '@tanstack/solid-query';

type Reply = { body: string; status?: number; delay?: number };
const empty = '<div class=contentList>No results</div>';
function cards(label: string, start = 1, count = 18) {
  return Array.from({ length: count }, (_, offset) => `<div class=cflip data-href="/watch/movie/${start + offset}/fixture"><div class=front><div class=card-footer>${label} ${start + offset}</div></div></div>`).join('');
}
function metadataCards(items: { id: number; name: string; year: number; rating: number; genre: string }[]) {
  return items.map(item => `<div class=cflip data-href="/watch/movie/${item.id}/fixture"><div class=front><div class="card-badge top"><span class=badge>${item.year}</span></div><div class="card-badge bottom"><span class=badge>${item.rating}</span></div><div class=card-footer>${item.name}</div><div class=genres>${item.genre}</div></div></div>`).join('');
}
function anime(label: string, count = 18) {
  return `<div class=film_list-wrap>${Array.from({ length: count }, (_, offset) => `<div class=flw-item><h3 class=film-name><a href=/fixture-${offset + 1}>${label} ${offset + 1}</a></h3><span class=fdi-item>TV</span></div>`).join('')}</div>`;
}
async function setup(page: Page, overrides: Record<string, Reply>) {
  await page.addInitScript(overrides => localStorage.setItem('flixtor-fixture:httpOverrides', JSON.stringify(overrides)), overrides);
  await page.goto('/');
  await page.getByRole('button', { name: 'My profile', exact: true }).focus(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/home/);
}
async function activate(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).first().focus(); await page.keyboard.press('Enter');
}
const focused = (page: Page) => page.locator('button[data-focused="true"]');
async function override(page: Page, path: string, reply: Reply) {
  await page.evaluate(({ path, reply }) => {
    const data = JSON.parse(localStorage.getItem('flixtor-fixture:httpOverrides') || '{}');
    data[path] = reply; localStorage.setItem('flixtor-fixture:httpOverrides', JSON.stringify(data));
  }, { path, reply });
}
for (const [destination, rightSteps] of [['Home', 5], ['Movies', 4], ['TV shows', 3], ['Anime', 2], ['My List', 1]] as const) {
  test(`Up from ${destination} reaches navigation and Search using only arrows`, async ({ page }) => {
    await setup(page, {});
    if (destination !== 'Home') await activate(page, destination);
    if (destination === 'Home') { await page.keyboard.press('ArrowDown'); await expect(focused(page)).toHaveText('Northbound'); }
    else await expect(focused(page)).toHaveText(destination === 'Anime' ? 'Anime fixture 1' : destination === 'My List' ? 'Browse movies' : 'The Test Series');
    await expect(page.getByRole('button', { name: 'Search anime', exact: true })).toHaveCount(0);
    for (let index = 0; index < 8 && await focused(page).textContent() !== destination; index++) await page.keyboard.press('ArrowUp');
    await expect(focused(page)).toHaveText(destination);
    for (let index = 0; index < rightSteps; index++) await page.keyboard.press('ArrowRight');
    await expect(focused(page)).toHaveText('Search');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/search/);
    await expect(page.getByRole('textbox', { name: 'Search films and TV shows', exact: true })).toBeAttached();
  });
}
async function requests(page: Page) {
  return page.evaluate(() => JSON.parse(sessionStorage.getItem('flixtor-fixture:requests') || '[]') as string[]);
}
function cachedBrowseSnapshot(updatedAt: number) {
  const client = new QueryClient();
  client.setQueryData(['catalog-browse', 'movies', 'latest', 'week', undefined, 'default', 0, 'https://hianime.fm'], {
    pages: [{ page: 1, source: 'tmdb', titles: [
      { id: 'tmdb:999', type: 'movie', name: 'Saved catalogue title', year: String(new Date().getUTCFullYear()), genres: [] },
    ] }],
    pageParams: [1],
  }, { updatedAt });
  const value = JSON.stringify({ version: 1, savedAt: Date.now(), state: dehydrate(client) });
  client.clear();
  return value;
}
function cachedPlayableSnapshot() {
  const client = new QueryClient();
  client.setQueryData(['catalog-browse', 'movies', 'latest', 'week', undefined, 'default', 0, 'https://hianime.fm'], {
    pages: [{ page: 1, source: 'provider', titles: [
      { id: 'cached-1', path: '/watch/movie/cached-1/offline-saved-film', name: 'Offline Saved Film', year: String(new Date().getUTCFullYear()), source: 'FLIXTOR', type: 'MOVIE' },
    ] }],
    pageParams: [1],
  });
  const value = JSON.stringify({ version: 1, savedAt: Date.now(), state: dehydrate(client) });
  client.clear();
  return value;
}

test('desktop mouse hover, wheel and click operate catalog navigation', async ({ page }) => {
  await setup(page, {});
  const focused = page.locator('button[data-focused="true"]');
  await page.getByRole('button', { name: 'Browse genres', exact: true }).hover();
  await expect(focused).toHaveText('Browse genres');
  await page.mouse.wheel(0, 500);
  await expect(focused).toHaveText('Northbound');
  await page.mouse.wheel(500, 0);
  await expect(focused).toHaveText('Quiet Harbour');
  await page.getByRole('button', { name: 'Movies', exact: true }).click();
  await expect(page).toHaveURL(/#\/movies$/);
});

test('browse grid lays out poster rows without overlap', async ({ page }) => {
  await setup(page, { '/show/movies?ajax=1&page=1&sort=latest': { body: cards('Grid', 1, 12) } });
  await activate(page, 'Movies');
  const first = page.getByRole('button', { name: 'Grid 1', exact: true });
  const nextRow = page.getByRole('button', { name: 'Grid 7', exact: true });
  await expect(first).toBeAttached();
  await expect(nextRow).toBeAttached();
  const firstBox = await first.boundingBox(), nextRowBox = await nextRow.boundingBox();
  expect(firstBox).not.toBeNull();
  expect(nextRowBox).not.toBeNull();
  expect(nextRowBox!.y).toBeGreaterThanOrEqual(firstBox!.y + firstBox!.height - 2);
});

test('movie browse falls back to Cinemeta when the provider catalogue fails', async ({ page }) => {
  await setup(page, { '/show/movies?ajax=1&page=1&sort=latest': { status: 503, body: '{}' } });
  await activate(page, 'Movies');
  await expect(page.getByRole('button', { name: 'Popular Movie 9', exact: true })).toBeAttached();
  await expect(page.getByText(/Showing Cinemeta catalogue results/)).toBeAttached();
});

test('movie, TV, and anime browse grids share the saved poster size', async ({ page }) => {
  await setup(page, {
    '/show/movies?ajax=1&page=1&sort=latest': { body: cards('Sized', 1, 30) },
    '/show/tvshows?ajax=1&page=1&sort=latest': { body: cards('Sized', 1, 30) },
    '/recently-updated?page=1': { body: anime('Sized', 30) },
  });
  const control = page.getByRole('button', { name: /^Poster size:/ });
  const size = async (target: 'small' | 'medium' | 'large') => {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (await control.textContent() === `Poster size: ${target}`) return;
      await control.focus();
      await page.keyboard.press('Enter');
    }
    await expect(control).toHaveText(`Poster size: ${target}`);
  };
  const firstRowCount = async () => {
    const buttons = page.getByRole('button', { name: /^Sized \d+$/ });
    const positions = await buttons.evaluateAll(items => items.map(button => button.getBoundingClientRect().y));
    const firstY = Math.min(...positions);
    return positions.filter(y => Math.abs(y - firstY) < 2).length;
  };
  const visibleCount = async () => page.getByRole('button', { name: /^Sized \d+$/ }).count();
  const checkSizes = async (tab: string) => {
    await activate(page, tab);
    await expect(page.getByRole('button', { name: 'Sized 1', exact: true })).toBeAttached();
    await size('small');
    await expect.poll(firstRowCount).toBe(8);
    const smallCount = await firstRowCount(), smallVisible = await visibleCount();
    await size('medium');
    await expect.poll(firstRowCount).toBe(6);
    const mediumCount = await firstRowCount(), mediumVisible = await visibleCount();
    await size('large');
    await expect.poll(firstRowCount).toBe(4);
    const largeCount = await firstRowCount(), largeVisible = await visibleCount();
    expect(smallCount).toBeGreaterThan(mediumCount);
    expect(mediumCount).toBeGreaterThan(largeCount);
    expect(smallVisible).toBeGreaterThan(mediumVisible);
    expect(mediumVisible).toBeGreaterThan(largeVisible);
  };

  await checkSizes('Movies');
  await expect(control).toHaveText('Poster size: large');
  await checkSizes('TV shows');
  await checkSizes('Anime');
});

test('latest genres and weekly popularity use the selected filters', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flixtor-fixture:tmdb', 'true'));
  await setup(page, {});
  await activate(page, 'Movies');
  await expect(page.getByRole('button', { name: 'Latest 1', exact: true })).toBeAttached();
  await page.getByRole('button', { name: 'Genre: All genres', exact: true }).click();
  for (let index = 0; index < 4; index++) await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Discover by genre, Comedy');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/trendGenre=35/);
  await expect.poll(async () => (await requests(page)).some(url => url.includes('/3/discover/movie')
    && url.includes('sort_by=primary_release_date.desc') && url.includes('with_genres=35'))).toBe(true);

  await page.getByRole('button', { name: 'Sort by: Latest', exact: true }).click();
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Sort by, Most popular');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Period: This Week', exact: true })).toBeAttached();
  await expect.poll(async () => (await requests(page)).some(url => url.includes('/3/trending/movie/week'))).toBe(true);
  await expect(page.getByRole('button', { name: 'Northbound', exact: true })).toBeAttached();
});

test('genre filters combine with all-time popularity and rating', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flixtor-fixture:tmdb', 'true'));
  await setup(page, {});
  await activate(page, 'Movies');
  await page.getByRole('button', { name: 'Genre: All genres', exact: true }).click();
  for (let index = 0; index < 4; index++) await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Discover by genre, Comedy');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Sort by: Latest', exact: true }).click();
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Sort by, Most popular');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Period: This Week', exact: true }).click();
  for (let index = 0; index < 3; index++) await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Time period, All Time');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/period=all/);
  await expect(page.getByRole('button', { name: 'Comedy Popular All Time 1', exact: true })).toBeAttached();
  await expect.poll(async () => (await requests(page)).some(url => url.includes('/3/discover/movie') && url.includes('sort_by=popularity.desc') && !url.includes('primary_release_date.gte'))).toBe(true);

  await page.getByRole('button', { name: 'Genre: Comedy', exact: true }).click();
  for (let index = 0; index < 2; index++) await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Discover by genre, Documentary');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/trendGenre=99/);
  await expect(page.getByRole('button', { name: 'Documentary Popular All Time 1', exact: true })).toBeAttached();
  await expect.poll(async () => (await requests(page)).some(url => url.includes('/3/discover/movie') && url.includes('with_genres=99'))).toBe(true);

  await page.getByRole('button', { name: 'Sort by: Most popular', exact: true }).click();
  for (let index = 0; index < 2; index++) await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Sort by, Best rated');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Documentary Best Rated All Time 1', exact: true })).toBeAttached();
  await expect.poll(async () => (await requests(page)).some(url => url.includes('/3/discover/movie')
    && url.includes('sort_by=vote_average.desc') && url.includes('vote_count.gte=200') && url.includes('with_genres=99')
    && !url.includes('primary_release_date.gte'))).toBe(true);
});

test('browse sort and filter preferences persist independently across tabs', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flixtor-fixture:tmdb', 'true'));
  await setup(page, {});
  const choose = async (label: string, moves: number, expected: string) => {
    await page.getByRole('button', { name: label, exact: true }).click();
    for (let index = 0; index < Math.abs(moves); index++) await page.keyboard.press(moves < 0 ? 'ArrowUp' : 'ArrowDown');
    await expect(focused(page)).toHaveText(expected);
    await page.keyboard.press('Enter');
  };
  const preferences = () => page.evaluate(() => JSON.parse(localStorage.getItem('flixtor-fixture:app')!).browsePreferences);

  await activate(page, 'Movies');
  await choose('Sort by: Latest', 1, 'Sort by, Most popular');
  await choose('Period: This Week', 1, 'Time period, This Month');
  await choose('Genre: All genres', 4, 'Discover by genre, Comedy');
  await expect.poll(preferences).toMatchObject({ movies: { sort: 'popular', period: 'month', genreId: 35 } });

  await activate(page, 'TV shows');
  await choose('Sort by: Latest', 2, 'Sort by, Best rated');
  await choose('Period: This Week', 2, 'Time period, This Year');
  await choose('Genre: All genres', 6, 'Discover by genre, Drama');
  await expect.poll(preferences).toMatchObject({ shows: { sort: 'rated', period: 'year', genreId: 18 } });

  await activate(page, 'Anime');
  await choose('Sort by: Latest', 1, 'Sort by, Most popular');
  await choose('Period: This Week', -1, 'Time period, Today');
  await expect.poll(preferences).toMatchObject({ anime: { sort: 'popular', period: 'day' } });
});

test('Home recommendations combine recommendations from recent watched movies', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('flixtor-fixture:tmdb', 'true');
    const movie = (id: string, name: string, imdb: string) => ({
      id, path: `/watch/movie/${id}/${name.toLowerCase().replaceAll(' ', '-')}`, name, imdb, year: '2026', source: 'FLIXTOR', type: 'MOVIE',
    });
    localStorage.setItem('flixtor-fixture:app', JSON.stringify({
      schema: 1,
      profiles: [{ id: 'default', name: 'My profile', avatar: 0, quality: 0, autoplay: true, locked: false, largerBuffer: false }],
      libraries: { default: { favorites: [], viewing: [
        { title: movie('1', 'Northbound', 'tt1234567'), position: 90000, duration: 100000 },
        { title: movie('2', 'Quiet Harbour', 'tt1234568'), position: 90000, duration: 100000 },
      ] } },
      skip: {}, fit: { horizontal: 5, vertical: 5 }, searchPosterSize: 'medium', animeBaseUrl: 'https://hianime.fm',
    }));
  });
  await setup(page, {});
  await expect(page.getByRole('button', { name: 'Solar Path', exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Midnight City', exact: true })).toBeAttached();
  const solar = await page.getByRole('button', { name: 'Solar Path', exact: true }).boundingBox();
  const midnight = await page.getByRole('button', { name: 'Midnight City', exact: true }).boundingBox();
  expect(solar).not.toBeNull(); expect(midnight).not.toBeNull();
  expect(solar!.y).toBe(midnight!.y); expect(solar!.x).toBeLessThan(midnight!.x);
  await expect.poll(async () => (await requests(page)).some(url => url.includes('/3/movie/2/recommendations'))
    && (await requests(page)).some(url => url.includes('/3/movie/3/recommendations'))).toBe(true);
});

test('Anime uses TMDB animation and Japanese-language filters and checks HiAnime availability', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flixtor-fixture:tmdb', 'true'));
  await setup(page, {});
  await activate(page, 'Anime');
  await page.getByRole('button', { name: 'Genre: All genres', exact: true }).click();
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Discover by genre, Action & Adventure');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await requests(page)).some(url => url.includes('/3/discover/tv') && url.includes('with_genres=16%2C10759') && url.includes('with_original_language=ja'))).toBe(true);
  await expect(page.getByRole('button', { name: 'Anime Action & Adventure Latest 1', exact: true })).toBeAttached();
  await page.getByRole('button', { name: 'Anime Action & Adventure Latest 1', exact: true }).click();
  await expect.poll(async () => (await requests(page)).some(url => url.includes('/search?page=1&keyword=Anime+Action+%26+Adventure+Latest+1'))).toBe(true);
});

test('TMDB catalogue failures automatically fall back to FlixTor with a notice', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flixtor-fixture:tmdb', 'true'));
  await setup(page, {
    '/3/discover/movie': { body: 'Unavailable', status: 503 },
    '/show/movies?ajax=1&page=1&sort=latest': { body: cards('Fallback', 1, 3) },
  });
  await activate(page, 'Movies');
  await expect(page.getByRole('button', { name: 'Fallback 1', exact: true })).toBeAttached();
  await expect(page.getByText('TMDB unavailable. Showing best-available FlixTor results.')).toBeAttached();
});

test('provider browse fallback applies available genre and year filters without TMDB', async ({ page }) => {
  const year = new Date().getUTCFullYear();
  await setup(page, {
    '/show/movies?ajax=1&page=1&sort=best': { body: metadataCards([
      { id: 1, name: 'Current Comedy', year, rating: 8.2, genre: '' },
      { id: 2, name: 'Old Comedy', year: year - 1, rating: 9.4, genre: 'Comedy' },
      { id: 3, name: 'Current Drama', year, rating: 9.1, genre: 'Drama' },
    ]) },
    '/imdbRating/catalog/movie/imdbRating.json/genre=Comedy': { body: JSON.stringify({ metas: [{
      id: 'tt1234567', type: 'movie', name: 'Current Comedy', releaseInfo: String(year), genres: ['Comedy'], imdbRating: '8.2',
    }] }) },
  });
  await activate(page, 'Movies');
  await page.getByRole('button', { name: 'Sort by: Latest', exact: true }).click();
  for (let index = 0; index < 2; index++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Period: This Week', exact: true }).click();
  for (let index = 0; index < 2; index++) await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Time period, This Year');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Genre: All genres', exact: true }).click();
  for (let index = 0; index < 4; index++) await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Discover by genre, Comedy');
  await page.keyboard.press('Enter');

  await expect(page.getByRole('button', { name: 'Current Comedy', exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Old Comedy', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Current Drama', exact: true })).toHaveCount(0);
  await expect(page.getByText(/TMDB is not configured\. Showing best-available FlixTor results\./)).toBeAttached();
});

test('native sort choices remain available when TMDB is not configured', async ({ page }) => {
  await setup(page, {});
  await activate(page, 'Movies');
  await expect(page.getByRole('button', { name: 'Genre: All genres', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Sort by: Latest', exact: true }).click();
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Sort by, Most popular');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/sort=popular/);
  await expect(page.getByText(/TMDB is not configured\. Showing best-available FlixTor results\./)).toBeAttached();
  await page.getByRole('button', { name: 'Sort by: Most popular', exact: true }).click();
  for (let index = 0; index < 2; index++) await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Sort by, Best rated');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/sort=rated/);
  await expect(page.getByText(/TMDB is not configured\. Showing best-available FlixTor results\./)).toBeAttached();

  await activate(page, 'Anime');
  await page.getByRole('button', { name: 'Sort by: Latest', exact: true }).click();
  for (let index = 0; index < 2; index++) await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Sort by, Best rated');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/sort=rated/);
  await expect(page.getByText(/TMDB is not configured\. Showing best-available HiAnime results\./)).toBeAttached();
  await expect(page.getByText(/HiAnime does not provide ratings; showing top-airing results\./)).toBeAttached();
});

test('saved catalogue remains visible when refresh and provider fallback fail', async ({ page }) => {
  const snapshot = cachedBrowseSnapshot(Date.now() - 25 * 60 * 60_000);
  await page.addInitScript(value => localStorage.setItem('flixtor-fixture:querySnapshot', value), snapshot);
  await setup(page, { '/show/movies?ajax=1&page=1&sort=latest': { body: 'Unavailable', status: 503 } });
  await activate(page, 'Movies');
  await expect(page.getByRole('button', { name: 'Saved catalogue title', exact: true })).toBeAttached();
  await expect(page.getByText('Live catalogue sources are unavailable. Showing saved catalogue results; filters are best-effort.')).toBeAttached();
  await expect.poll(async () => (await requests(page)).some(url => url.includes('/show/movies?ajax=1&page=1&sort=latest'))).toBe(true);
});

test('search falls back to saved playable titles when live provider search fails', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flixtor-fixture:tmdb', 'true'));
  await page.addInitScript(value => localStorage.setItem('flixtor-fixture:querySnapshot', value), cachedPlayableSnapshot());
  await setup(page, { '/search/offline?ajax=1&page=1': { body: 'Unavailable', status: 503 } });
  await activate(page, 'Search');
  const field = page.getByRole('textbox', { name: 'Search films and TV shows', exact: true });
  await field.fill('offline');
  await expect(page.getByRole('button', { name: 'Offline Saved Film', exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: 'FlixTor is unavailable. Showing saved local matches.' })).toBeAttached();
  await expect.poll(async () => (await requests(page)).some(url => url.includes('/3/search/movie') && url.includes('query=offline'))).toBe(true);
});

test('search field accepts spaces without the global key handler suppressing repeat events', async ({ page }) => {
  await setup(page, {});
  await activate(page, 'Search');
  const field = page.getByRole('textbox', { name: 'Search films and TV shows', exact: true });
  await field.focus();
  const spaceDefaultPrevented = await field.evaluate(input => {
    const event = new KeyboardEvent('keydown', { key: ' ', repeat: true, bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(spaceDefaultPrevented).toBe(false);
  await field.fill('Northbound');
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  await expect(field).toHaveValue('Northbound ');
  await page.keyboard.type('Test');
  await expect(field).toHaveValue('Northbound Test');
});

test('home recommendations use recently watched movies', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('flixtor-fixture:tmdb', 'true');
    localStorage.setItem('flixtor-fixture:app', JSON.stringify({
      schema: 1,
      profiles: [{ id: 'default', name: 'My profile', avatar: 0, quality: 0, autoplay: true, largerBuffer: false, locked: false }],
      libraries: { default: { favorites: [], viewing: [
        { title: { id: '2', path: '/watch/movie/2/northbound', name: 'Northbound', year: '2026' }, position: 30_000, duration: 120_000 },
        { title: { id: '3', path: '/watch/movie/3/quiet-harbour', name: 'Quiet Harbour', year: '2025' }, position: 30_000, duration: 120_000 },
        { title: { id: '7', path: '/watch/tv/7/test-series', name: 'The Test Series', year: '2026', type: 'SERIES' }, position: 30_000, duration: 120_000 },
      ] } }, skip: {}, fit: { horizontal: 5, vertical: 5 },
    }));
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'My profile', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/home/);
  await expect.poll(async () => {
    const urls = await requests(page);
    return urls.some(url => url.includes('/3/movie/2/recommendations')) && urls.some(url => url.includes('/3/movie/3/recommendations'));
  }).toBe(true);
  await expect(page.getByRole('button', { name: 'Solar Path', exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Midnight City', exact: true })).toBeAttached();
});

test('search switches providers atomically, restores Anime details, and follows mode history', async ({ page }, info) => {
  await setup(page, {}); await activate(page, 'Search');
  const field = page.getByRole('textbox');
  await field.fill('Naruto');
  await page.getByRole('button', { name: 'Anime', exact: true }).last().focus(); await page.keyboard.press('Enter');
  await expect(field).toHaveAttribute('aria-label', 'Search anime');
  await expect(field).toHaveValue('Naruto');
  await expect(page).toHaveURL(/mode=anime/);
  await expect.poll(async () => (await requests(page)).some(url => url.includes('/search?page=1&keyword=Naruto'))).toBe(true);
  await expect(page.getByRole('button', { name: 'Anime fixture 1', exact: true })).toBeAttached();
  await page.screenshot({ path: info.outputPath('search-anime.png') });
  await activate(page, 'Anime fixture 1'); await expect(page).toHaveURL(/detail/);
  await page.goBack(); await expect(page).toHaveURL(/mode=anime/);
  await expect(focused(page)).toHaveText('Anime fixture 1');
  await activate(page, 'Movies & TV'); await expect(field).toHaveValue('Naruto');
  await expect(field).toHaveAttribute('aria-label', 'Search films and TV shows');
  await expect(page.getByRole('button', { name: 'The Test Series', exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Anime fixture 1', exact: true })).toHaveCount(0);
  await page.goBack(); await expect(page).toHaveURL(/mode=anime/);
  await expect(field).toHaveAttribute('aria-label', 'Search anime');
  await page.goForward(); await expect(field).toHaveAttribute('aria-label', 'Search films and TV shows');
});

test('anime search cancels obsolete results and handles empty, error, retry, and clearing', async ({ page }) => {
  await setup(page, {
    '/search?page=1&keyword=slow': { body: anime('Obsolete'), delay: 1000 },
    '/search?page=1&keyword=fast': { body: anime('Current') },
    '/search?page=1&keyword=jjk': { body: '<div id=main-content><div class="block_area-content film_list film_list-grid"><p>No animes found.</p></div></div>' },
    '/search?page=1&keyword=broken': { body: '', status: 503 },
  });
  await activate(page, 'Search');
  await page.getByRole('button', { name: 'Anime', exact: true }).last().focus(); await page.keyboard.press('Enter');
  const field = page.getByRole('textbox', { name: 'Search anime', exact: true });
  await field.fill('slow'); await expect(page).toHaveURL(/q=slow/);
  await field.fill('fast'); await expect(page.getByRole('button', { name: 'Current 1', exact: true })).toBeAttached();
  await page.waitForTimeout(1100);
  await expect(page.getByRole('button', { name: 'Obsolete 1', exact: true })).toHaveCount(0);
  await field.fill('jjk'); await expect(page.locator('#status')).toContainText('No results');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await field.fill('broken'); await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeAttached();
  await page.evaluate(() => localStorage.setItem('flixtor-fixture:httpOverrides', '{}'));
  await activate(page, 'Try again'); await expect(page.getByRole('button', { name: 'Anime fixture 1', exact: true })).toBeAttached();
  await field.fill(''); await expect(page.locator('#status')).toContainText('Use your remote or type a title.');
  await expect(page.getByRole('button', { name: 'Anime fixture 1', exact: true })).toHaveCount(0);
});

test('search poster sizes control grid density and persist the selection', async ({ page }) => {
  await setup(page, { '/search/layout?ajax=1&page=1': { body: cards('Sized', 1, 30) } });
  await activate(page, 'Search');
  const field = page.getByRole('textbox', { name: 'Search films and TV shows', exact: true });
  const fieldBounds = await field.boundingBox(), navBounds = await page.getByRole('button', { name: 'Search', exact: true }).boundingBox();
  expect(fieldBounds!.y - navBounds!.y - navBounds!.height).toBeGreaterThanOrEqual(190);
  const modeStart = await page.getByRole('button', { name: 'Movies & TV', exact: true }).boundingBox();
  const modeEnd = await page.getByRole('button', { name: 'Studios', exact: true }).boundingBox();
  expect(Math.abs((modeStart!.x + modeEnd!.x + modeEnd!.width) / 2 - 960)).toBeLessThan(2);
  await field.focus();
  await expect(field).toHaveAttribute('placeholder', '');
  expect(await field.evaluate(element => getComputedStyle(element).outlineStyle)).toBe('none');
  await field.evaluate(element => (element as HTMLInputElement).blur());
  await expect(field).toHaveAttribute('placeholder', 'Search');
  await field.fill('layout');
  const title = page.getByRole('button', { name: 'Sized 1', exact: true });
  await expect(title).toBeAttached();
  const cycleSize = async () => {
    await page.getByRole('button', { name: /^Poster size:/ }).focus();
    await page.keyboard.press('Enter');
  };
  const width = async () => (await title.boundingBox())!.width;
  const savedSize = () => page.evaluate(() => JSON.parse(localStorage.getItem('flixtor-fixture:app')!).searchPosterSize);
  const positions = () => page.getByRole('button', { name: /^Sized \d+$/, exact: true })
    .evaluateAll(buttons => buttons.map(button => ({ x: button.getBoundingClientRect().x, y: button.getBoundingClientRect().y })));
  const rows = async () => new Set((await positions()).map(point => Math.round(point.y / 10))).size;
  const firstRowCount = async () => {
    const points = await positions(), firstY = Math.min(...points.map(point => point.y));
    return points.filter(point => Math.abs(point.y - firstY) < 2).length;
  };

  await cycleSize();
  await cycleSize();
  await expect.poll(savedSize).toBe('small');
  await expect(page.getByRole('button', { name: 'Poster size: small', exact: true })).toBeAttached();
  expect((await page.getByRole('button', { name: 'Poster size: small', exact: true }).boundingBox())!.width).toBeGreaterThan(120);
  const smallWidth = await width();
  expect(await firstRowCount()).toBe(8);
  expect(await rows()).toBeGreaterThanOrEqual(3);
  await cycleSize();
  await expect.poll(savedSize).toBe('medium');
  await expect(page.getByRole('button', { name: 'Poster size: medium', exact: true })).toBeAttached();
  const mediumWidth = await width();
  expect(await firstRowCount()).toBe(6);
  expect(mediumWidth).toBeGreaterThan(smallWidth);
  expect(await rows()).toBeGreaterThanOrEqual(2);
  await cycleSize();
  await expect.poll(savedSize).toBe('large');
  await expect(page.getByRole('button', { name: 'Poster size: large', exact: true })).toBeAttached();
  expect(await firstRowCount()).toBe(4);
  expect(await width()).toBeGreaterThan(mediumWidth);
  expect(await rows()).toBeGreaterThanOrEqual(2);
});

for (const height of [1080, 720]) {
  test(`search preview and compact grid scroll at ${height}p`, async ({ page }, info) => {
    await page.setViewportSize({ width: height * 16 / 9, height });
    await setup(page, { '/search': { body: anime('Jujutsu Kaisen long anime title', 30) } });
    await activate(page, 'Search');
    await page.getByRole('button', { name: 'Anime', exact: true }).last().focus(); await page.keyboard.press('Enter');
    const field = page.getByRole('textbox', { name: 'Search anime' });
    await field.fill('jujutsu');
    await page.getByRole('button', { name: 'Jujutsu Kaisen long anime title 1', exact: true }).focus();
    for (const index of [7, 13, 19]) {
      await page.keyboard.press('ArrowDown'); await expect(focused(page)).toHaveText(`Jujutsu Kaisen long anime title ${index}`);
    }
    await expect.poll(async () => {
      const input = await field.boundingBox(), poster = await focused(page).boundingBox();
      return !!input && !!poster && poster.x >= input.x + input.width && poster.height > poster.width * 1.3;
    }).toBe(true);
    const mode = await page.getByRole('button', { name: 'Anime', exact: true }).last().boundingBox();
    expect(mode).toBeTruthy();
    expect(mode!.y + mode!.height).toBeLessThan((await field.boundingBox())!.y);
    await page.screenshot({ path: info.outputPath('search-scrolled.png') });
  });

  test(`library grids scroll their heading with media and restore focus at ${height}p`, async ({ page }, info) => {
    await page.setViewportSize({ width: height * 16 / 9, height });
    await page.addInitScript(() => {
      const titles = Array.from({ length: 30 }, (_, index) => ({ id: String(index + 1), source: 'FLIXTOR', type: 'MOVIE',
        path: `/watch/movie/${index + 1}/fixture`, name: `Library title ${index + 1}`, year: '2026' }));
      localStorage.setItem('flixtor-fixture:app', JSON.stringify({ schema: 1,
        profiles: [{ id: 'default', name: 'My profile', avatar: 0, quality: 0, autoplay: true, largerBuffer: false, locked: false }],
        libraries: { default: { favorites: titles, viewing: titles.map(title => ({ title, position: 30_000, duration: 120_000 })) } },
        skip: {}, fit: { horizontal: 10, vertical: 10 } }));
    });
    await setup(page, {});
    for (const route of ['list', 'continue']) {
      await page.evaluate(route => { location.hash = '/' + route; }, route);
      await expect(focused(page)).toHaveText('Library title 1');
      await page.keyboard.press('ArrowDown'); await expect(focused(page)).toHaveText('Library title 7');
      await page.keyboard.press('ArrowDown'); await expect(focused(page)).toHaveText('Library title 13');
      await page.screenshot({ path: info.outputPath(`${route}-grid-scrolled.png`) });
      const poster = await focused(page).boundingBox(), navigation = await page.getByRole('button', { name: 'Home', exact: true }).boundingBox();
      expect(poster!.y).toBeGreaterThan(navigation!.y + navigation!.height);
      await page.keyboard.press('Enter'); await expect(page).toHaveURL(/detail/);
      await page.goBack(); await expect(focused(page)).toHaveText('Library title 13');
      await page.keyboard.press('ArrowUp'); await expect(focused(page)).toHaveText('Library title 7');
      await page.keyboard.press('ArrowUp'); await expect(focused(page)).toHaveText('Library title 1');
      await page.keyboard.press('ArrowUp'); await expect(focused(page)).toHaveText(route === 'list' ? 'My List' : 'Home');
    }
  });

  test(`media headings scroll with shelves without colliding at ${height}p`, async ({ page }, info) => {
    await page.setViewportSize({ width: height * 16 / 9, height });
    await setup(page, {});
    const headingBounds = (label: string) => page.evaluate(async label => {
      const path = '/src/ui/focus.ts';
      const { activeElement, nodeRect } = await import(path);
      let root = activeElement(); while (root?.parent) root = root.parent;
      const visit = (node: typeof root): ReturnType<typeof nodeRect> | undefined => {
        if (!node?.lng) return;
        if (node.lng.text === label && node.lng.fontSize >= 36) return nodeRect(node);
        for (const child of node.children || []) { const found = visit(child); if (found) return found; }
      };
      return visit(root);
    }, label);
    for (const destination of ['Movies', 'TV shows', 'Anime']) {
      await activate(page, destination);
      if (destination !== 'Anime') {
        await page.keyboard.press('ArrowUp');
        await expect.poll(async () => (await headingBounds(destination))?.visible).toBe(true);
        const heading = (await headingBounds(destination))!, shelf = (await headingBounds('Latest'))!;
        expect(heading.y + heading.height).toBeLessThan(shelf.y);
        await page.screenshot({ path: info.outputPath(`${destination}-heading.png`) });
        await page.keyboard.press('ArrowDown');
      }
      await page.keyboard.press('ArrowDown');
      await expect.poll(async () => (await headingBounds(destination))?.visible).toBe(false);
      await page.screenshot({ path: info.outputPath(`${destination}-scrolled.png`) });
      const poster = await focused(page).boundingBox(), navigation = await page.getByRole('button', { name: destination, exact: true }).boundingBox();
      expect(poster!.y).toBeGreaterThan(navigation!.y + navigation!.height);
    }
  });
}

for (const destination of ['Movies', 'TV shows', 'Anime']) {
  test(`${destination} uses independent rails, keeps horizontal position, and restores Details/Back`, async ({ page }) => {
    const kind = destination === 'Movies' ? 'movies' : 'tvshows';
    const overrides: Record<string, Reply> = destination === 'Anime' ? {
      '/most-popular': { body: anime('Popular') }, '/top-airing': { body: anime('Airing') }, '/recently-updated': { body: anime('Updated') },
    } : Object.fromEntries(['latest', 'best', 'name'].map(sort => [`/show/${kind}?ajax=1&page=1&sort=${sort}`, { body: cards(sort) }]));
    await setup(page, overrides); await activate(page, destination);
    const first = destination === 'Anime' ? 'Popular' : 'latest', second = destination === 'Anime' ? 'Airing' : 'best';
    await expect(focused(page)).toHaveText(`${first} 1`);
    for (let i = 2; i <= 11; i++) { await page.keyboard.press('ArrowRight'); await expect(focused(page)).toHaveText(`${first} ${i}`); }
    await page.waitForTimeout(300);
    const original = await focused(page).boundingBox();
    await page.keyboard.press('ArrowDown'); await expect(focused(page)).toHaveText(new RegExp(`^${second} [1-6]$`));
    await page.keyboard.press('ArrowUp'); await expect(focused(page)).toHaveText(`${first} 11`);
    await page.waitForTimeout(300);
    expect((await focused(page).boundingBox())!.x).toBeCloseTo(original!.x, 0);
    await page.keyboard.press('Enter'); await expect(page).toHaveURL(/detail/);
    await page.goBack(); await expect(focused(page)).toHaveText(`${first} 11`);
    await page.waitForTimeout(300);
    expect((await focused(page).boundingBox())!.x).toBeCloseTo(original!.x, 0);
  });
}

test('only the active shelf paginates; append preserves focus and repeated pages stop', async ({ page }) => {
  await setup(page, {
    '/show/movies?ajax=1&page=1&sort=latest': { body: cards('Latest', 1, 12) },
    '/show/movies?ajax=1&page=2&sort=latest': { body: cards('Latest', 13, 12), delay: 650 },
    '/show/movies?ajax=1&page=3&sort=latest': { body: cards('Latest', 13, 12) },
    '/show/movies?ajax=1&page=1&sort=best': { body: cards('Best', 101, 12) },
    '/show/movies?ajax=1&page=1&sort=name': { body: cards('Alphabetical', 201, 12) },
  });
  await activate(page, 'Movies'); await expect(focused(page)).toHaveText('Latest 1');
  for (let i = 2; i <= 9; i++) { await page.keyboard.press('ArrowRight'); await expect(focused(page)).toHaveText(`Latest ${i}`); }
  await expect.poll(async () => (await requests(page)).filter(r => r.includes('page=2&sort=latest')).length).toBe(1);
  await page.waitForTimeout(800); await expect(focused(page)).toHaveText('Latest 9');
  for (let i = 10; i <= 24; i++) { await page.keyboard.press('ArrowRight'); await expect(focused(page)).toHaveText(`Latest ${i}`); }
  await page.keyboard.press('ArrowRight'); await expect(focused(page)).toHaveText('Latest 24');
  const fetched = await requests(page);
  expect(fetched.some(r => /page=2&sort=(best|name)/.test(r))).toBe(false);
  expect(fetched.some(r => r.includes('page=4'))).toBe(false);
});

test('slow, empty, and failing shelves remain independent and retry is reachable', async ({ page }) => {
  await setup(page, {
    '/show/movies?ajax=1&page=1&sort=latest': { body: cards('Latest', 1, 3), delay: 800 },
    '/show/movies?ajax=1&page=1&sort=best': { body: 'Access denied', status: 403 },
    '/show/movies?ajax=1&page=1&sort=name': { body: empty },
  });
  await activate(page, 'Movies');
  // Empty state is derived from successful results, never from an in-flight query.
  await expect(page.getByRole('button', { name: 'Latest', exact: true })).toBeAttached();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(focused(page)).toHaveText('Try again');
  await page.evaluate(body => {
    const data = JSON.parse(localStorage.getItem('flixtor-fixture:httpOverrides')!);
    data['/show/movies?ajax=1&page=1&sort=best'] = { body };
    localStorage.setItem('flixtor-fixture:httpOverrides', JSON.stringify(data));
  }, cards('Best', 101, 3));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Best 101', exact: true, includeHidden: true })).toBeAttached();
  expect((await requests(page)).filter(path => path === '/show/movies?ajax=1&page=1&sort=latest')).toHaveLength(1);
});

test('Anime URL search replaces categories and clearing it restores shelves through browser history', async ({ page }) => {
  await setup(page, { '/most-popular': { body: anime('Popular') }, '/top-airing': { body: anime('Airing') },
    '/recently-updated': { body: anime('Updated') }, '/search': { body: anime('Result') } });
  await activate(page, 'Anime'); await expect(focused(page)).toHaveText('Popular 1');
  await page.evaluate(() => { location.hash = '/anime?q=Naruto'; });
  await expect(focused(page)).toHaveText('Result 1');
  await expect(page.getByRole('button', { name: 'Airing 1', exact: true, includeHidden: true })).toHaveCount(0);
  await page.evaluate(() => { location.hash = '/anime'; });
  await expect(focused(page)).toHaveText('Popular 1');
  await page.goBack(); await expect(focused(page)).toHaveText('Result 1');
});

test('one dialog retries concurrent failures and remains open after unsuccessful retry', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const best = '/show/movies?ajax=1&page=1&sort=best', name = '/show/movies?ajax=1&page=1&sort=name';
  await setup(page, { [best]: { body: 'Access denied', status: 403 }, [name]: { body: 'Unavailable', status: 503, delay: 300 } });
  await activate(page, 'Movies');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect.poll(async () => (await requests(page)).filter(path => path === name).length).toBe(1);
  await activate(page, 'Try again');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeEnabled();
  await override(page, best, { body: cards('Best', 101, 3), delay: 500 });
  await override(page, name, { body: cards('Name', 201, 3), delay: 500 });
  await activate(page, 'Try again');
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeDisabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Best 101', exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Name 201', exact: true, includeHidden: true })).toBeAttached();
  expect((await requests(page)).filter(path => path === '/show/movies?ajax=1&page=1&sort=latest')).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('dismissal suppresses late failures, permits reopening, and resets across navigation', async ({ page }) => {
  await setup(page, {
    '/show/movies?ajax=1&page=1&sort=best': { body: 'Access denied', status: 403 },
    '/show/movies?ajax=1&page=1&sort=name': { body: 'Unavailable', status: 503, delay: 1000 },
  });
  await activate(page, 'Movies'); await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retry loading', exact: true })).toBeAttached();
  await page.waitForTimeout(1200);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await activate(page, 'Retry loading'); await expect(page.getByRole('dialog')).toHaveCount(1);
  await activate(page, 'Close');
  await activate(page, 'TV shows'); await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

test('capacity dialog opens account settings and offers both sign-in methods', async ({ page }) => {
  await setup(page, { '/show/movies?ajax=1&page=1&sort=best': {
    body: '<div id="content">All our servers are full. We cannot accept additional users.</div>',
  } });
  await activate(page, 'Movies'); await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(focused(page)).toHaveText('Sign in');
  await page.keyboard.press('Enter'); await expect(page).toHaveURL(/settings\/account/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Account, Sign in with email', exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Account, Sign in with phone', exact: true })).toBeAttached();
});

test('search failure uses one dialog and ignores typing behind modal', async ({ page }) => {
  await setup(page, { '/search/test': { body: 'Access denied', status: 403 } });
  await page.evaluate(() => { location.hash = '/search?q=test'; });
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.type('hidden'); await expect(page).toHaveURL(/q=test$/);
  await override(page, '/search/test', { body: cards('Found', 501, 3) });
  await activate(page, 'Try again'); await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Found 501', exact: true })).toBeAttached();
});

test('details failure retries in dialog at 720p with screen-fit margins', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const detailPath = '/watch/tv/1/fixture';
  await setup(page, { [detailPath]: { body: 'Access denied', status: 403 } });
  await activate(page, 'TV shows'); await activate(page, 'The Test Series');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  for (const button of await page.getByRole('dialog').getByRole('button').all()) {
    const box = await button.boundingBox(); expect(box).toBeTruthy();
    expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(1280); expect(box!.y + box!.height).toBeLessThanOrEqual(720);
  }
  await page.evaluate(path => {
    const data = JSON.parse(localStorage.getItem('flixtor-fixture:httpOverrides')!); delete data[path!];
    localStorage.setItem('flixtor-fixture:httpOverrides', JSON.stringify(data));
  }, detailPath);
  await activate(page, 'Try again'); await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeAttached();
});
