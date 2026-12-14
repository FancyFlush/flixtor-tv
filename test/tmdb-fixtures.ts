/** Small deterministic metadata catalogue, never included in production builds. */
const north = { id: 2, title: 'Northbound', release_date: '2026-01-01', imdb_id: 'tt1234567', overview: 'A fixture film.', vote_average: 7.8, vote_count: 900, genres: [{ id: 12, name: 'Adventure' }], genre_ids: [12, 35, 99] };
const quiet = { id: 3, title: 'Quiet Harbour', release_date: '2025-01-01', imdb_id: 'tt1234568', overview: 'A fixture drama.', vote_average: 8.1, vote_count: 1000, genre_ids: [18, 35, 99] };
const solar = { id: 4, title: 'Solar Path', release_date: '2026-06-01', vote_average: 8.4, vote_count: 400, popularity: 10 };
const midnight = { id: 5, title: 'Midnight City', release_date: '2026-03-01', vote_average: 7.9, vote_count: 350, popularity: 50 };
const genreNames: Record<string, string> = {
  '12': 'Adventure', '16': 'Animation', '18': 'Drama', '28': 'Action', '35': 'Comedy',
  '80': 'Crime', '99': 'Documentary', '10751': 'Family', '10759': 'Action & Adventure',
  '10765': 'Sci-Fi & Fantasy',
};
function discoveryFixture(path: string, search: URLSearchParams) {
  const isMovie = path.includes('movie');
  const dateField = isMovie ? 'primary_release_date' : 'first_air_date';
  const sort = search.get('sort_by') || 'popularity.desc';
  const genreIds = (search.get('with_genres') || '').split(',').filter(Boolean);
  const anime = search.get('with_original_language') === 'ja';
  const genre = genreIds.filter(id => !(anime && id === '16')).map(id => genreNames[id]).filter(Boolean).join(' ');
  let period = path.endsWith('/day') ? 'Today' : path.endsWith('/week') ? 'This Week' : 'All Time';
  const lowerBound = search.get(`${dateField}.gte`);
  if (lowerBound) {
    const days = Math.max(0, (Date.now() - new Date(`${lowerBound}T00:00:00Z`).getTime()) / 86_400_000);
    period = days <= 1 ? 'Today' : days <= 7 ? 'This Week' : days <= 31 ? 'This Month' : 'This Year';
  }
  const ranking = sort.includes('vote_average') ? 'Best Rated' : sort.includes('_release_date') || sort.includes('first_air_date') ? 'Latest' : 'Popular';
  const prefix = [anime ? 'Anime' : '', !anime || genre !== 'Animation' ? genre : ''].filter(Boolean).join(' ');
  const label = [prefix, ranking, ranking === 'Latest' ? '' : period].filter(Boolean).join(' ');
  if (path.startsWith('/3/trending/') && path.endsWith('/week') && !genre && !anime && isMovie) {
    return { results: [north, quiet, ...Array.from({ length: 16 }, (_, index) => ({ ...north, id: 100 + index, title: `Popular Movie ${index + 3}` }))], total_pages: 1 };
  }
  if (path.startsWith('/3/trending/') && path.endsWith('/week') && !genre && !anime && !isMovie) {
    return { results: Array.from({ length: 18 }, (_, index) => ({
      id: 200 + index, name: index === 0 ? 'Popular TV One' : `Popular TV ${index + 1}`,
      first_air_date: `${2018 + index % 9}-01-01`, vote_average: 7.5 + (index % 5) * 0.1, vote_count: 400 + index * 20,
    })), total_pages: 1 };
  }
  return {
    results: Array.from({ length: 18 }, (_, index) => isMovie
      ? { id: 300 + index, title: `${label} ${index + 1}`, release_date: `${2026 - index % 5}-01-01`, vote_average: 9.5 - index / 10, vote_count: 500 + index * 20, poster_path: `/catalog-movie-${index + 1}.jpg` }
      : { id: 400 + index, name: `${label} ${index + 1}`, first_air_date: `${2026 - index % 5}-01-01`, vote_average: 9.5 - index / 10, vote_count: 500 + index * 20, poster_path: `/catalog-tv-${index + 1}.jpg` }),
    total_pages: 1,
  };
}
export function tmdbFixture(path: string, search: URLSearchParams) {
  if (path.startsWith('/3/find/')) return { movie_results: [path.includes('tt1234568') ? quiet : north] };
  if (path === '/3/search/movie') return { results: [search.get('query') === 'Quiet Harbour' ? quiet : north] };
  if (path === '/3/search/person') return { results: [{ id: 101, name: 'Alex Example' }], total_pages: 1 };
  if (path === '/3/search/company') return { results: [{ id: 201, name: 'Example Pictures' }], total_pages: 1 };
  if (path === '/3/search/tv') return { results: [{ id: 77, name: 'The Test Series', first_air_date: '2026-01-01' }] };
  if (path === '/3/tv/77/recommendations') return { results: [
    { id: 78, name: 'Similar Test Series', first_air_date: '2025-01-01', poster_path: '/series.jpg' },
  ], total_pages: 1 };
  if (path === '/3/movie/2/recommendations') return { results: [solar, midnight], total_pages: 1 };
  if (path === '/3/movie/3/recommendations') return { results: [solar], total_pages: 1 };
  if (path.includes('/person/')) return { cast: [north, quiet], crew: [{ ...north, job: 'Director' }, { ...quiet, job: 'Writer' }] };
  if (/\/movie\/\d+$/.test(path)) return { ...(path.includes('/3/movie/3') ? quiet : north), credits: {
    cast: [{ id: 101, name: 'Alex Example', character: 'The traveller' }], crew: [{ id: 102, name: 'Sam Director', job: 'Director' }, { id: 103, name: 'Writer Only', job: 'Writer' }],
  }, production_companies: [{ id: 201, name: 'Example Pictures' }], recommendations: { results: [quiet] } };
  if (path === '/3/discover/movie' && search.has('with_companies')) return { results: [north, quiet], total_pages: 1 };
  if (path.startsWith('/3/trending/') || path === '/3/discover/movie' || path === '/3/discover/tv') return discoveryFixture(path, search);
  return { results: path.includes('recommendations') ? [quiet] : search.get('sort_by') === 'vote_average.desc' ? [quiet, north] : [north, quiet], total_pages: 1 };
}
