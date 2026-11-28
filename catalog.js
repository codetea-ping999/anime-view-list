// The AniList API is used only when the user explicitly requests a title search.
// No personal reviews, ratings, or watch history are sent to this endpoint.
export const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

const SEARCH_QUERY = `
query SearchAnime($search: String!) {
  Page(page: 1, perPage: 10) {
    media(search: $search, type: ANIME, isAdult: false) {
      id
      title { native romaji english }
      format
      seasonYear
      startDate { year }
      episodes
      genres
      coverImage { large }
      siteUrl
      isAdult
    }
  }
}`;

function safeSiteUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'anilist.co' && url.pathname.startsWith('/anime/') ? url.href : '';
  } catch { return ''; }
}

function safeCover(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /^(s\d+|cdn)\.anilist\.co$/i.test(url.hostname) ? url.href : '';
  } catch { return ''; }
}

export function mapAniListMedia(item) {
  if (!item || !Number.isSafeInteger(item.id) || item.id <= 0 || item.isAdult === true) return null;
  const title = [item.title?.native, item.title?.romaji, item.title?.english].find(value => typeof value === 'string' && value.trim())?.trim();
  if (!title) return null;
  const type = item.format === 'MOVIE' ? 'movie' : ['OVA', 'ONA'].includes(item.format) ? 'ova' :
    ['TV', 'TV_SHORT'].includes(item.format) ? 'tv' : 'other';
  const year = Number(item.seasonYear ?? item.startDate?.year);
  const episodes = Number(item.episodes);
  return {
    anilistId: item.id,
    title: title.slice(0, 120),
    alternativeTitle: item.title?.romaji && item.title.romaji !== title ? item.title.romaji.slice(0, 120) : '',
    year: Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null,
    type,
    totalEpisodes: Number.isInteger(episodes) && episodes > 0 && episodes <= 10000 ? episodes : null,
    tags: Array.isArray(item.genres) ? item.genres.filter(g => typeof g === 'string').slice(0, 8) : [],
    coverImage: safeCover(item.coverImage?.large),
    externalUrl: safeSiteUrl(item.siteUrl),
  };
}

export async function searchAniList(query, { request = fetch, signal } = {}) {
  const keyword = String(query).trim().slice(0, 80);
  if (keyword.length < 2) throw new Error('2文字以上の作品名を入力してください。');
  const response = await request(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: SEARCH_QUERY, variables: { search: keyword } }),
    signal,
  });
  if (response.status === 429) {
    const retryAfter = Number(response.headers?.get?.('Retry-After'));
    throw new Error(`AniListの検索回数制限に達しました。${retryAfter > 0 && retryAfter <= 3600 ? `${retryAfter}秒後に` : '少し時間をおいて'}再試行してください。`);
  }
  if (!response.ok) throw new Error('AniListに接続できません。時間をおくか、手入力で記録してください。');
  const payload = await response.json();
  if (payload.errors?.length) throw new Error('AniListの検索が失敗しました。手入力は引き続き利用できます。');
  if (!Array.isArray(payload.data?.Page?.media)) throw new Error('AniListから正しい作品情報を受信できませんでした。');
  return payload.data.Page.media.map(mapAniListMedia).filter(Boolean);
}
