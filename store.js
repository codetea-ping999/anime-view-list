export const STORAGE_KEY = 'anime-view-list:entries:v1';
export const STATUS_LABELS = Object.freeze({
  completed: '視聴済み', watching: '視聴中', planned: '観たい',
  on_hold: '保留', dropped: '断念',
});
export const TYPE_LABELS = Object.freeze({ tv: 'TVアニメ', movie: '劇場版', ova: 'OVA / ONA', other: 'その他' });
const MAX_ENTRIES = 2000;
const MAX_WATCH_LOG = 3000;

function stringField(value, max = 10000) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function dateField(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? '' : value;
}

function episodeField(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 10000 ? n : null;
}

// The canonical href may be longer than the typed text (non-ASCII characters are percent-encoded), so the
// limit applies to the typed input and to the canonical form separately. Truncating a canonical URL on reload
// would silently change its destination, so oversized values are rejected instead.
const MAX_URL_HREF = 4096;

function urlField(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  if (raw.length <= MAX_URL_HREF) {
    try {
      const parsed = new URL(raw);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.href.length <= MAX_URL_HREF) return parsed.href;
    } catch { /* invalid URL */ }
  }
  throw new Error('作品リンクは http:// または https:// のURL（4096文字以内）にしてください。');
}

function coverField(value) {
  const url = stringField(value, 500);
  if (!url) return '';
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' && /^(s\d+|cdn)\.anilist\.co$/i.test(parsed.hostname)) return parsed.href;
  } catch { /* ignore invalid URLs */ }
  return '';
}

function positiveId(value) {
  const n = Number(value);
  return value !== '' && value !== null && value !== undefined && Number.isSafeInteger(n) && n > 0 ? n : null;
}

function normalizeWatchLog(log, { now, makeId }) {
  if (log === undefined || log === null) return [];
  if (!Array.isArray(log) || log.length > MAX_WATCH_LOG) throw new Error('視聴メモが多すぎるか、形式が正しくありません。');
  const normalized = log.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('視聴メモの形式が正しくありません。');
    const episode = Number(item.episode);
    if (!Number.isInteger(episode) || episode < 1 || episode > 10000) throw new Error('視聴メモの話数が正しくありません。');
    const watchedAt = dateField(item.watchedAt);
    if (!watchedAt) throw new Error('視聴メモの日付が正しくありません。');
    return {
      id: typeof item.id === 'string' && /^[\w-]{1,80}$/.test(item.id) ? item.id : makeId(),
      episode, watchedAt, note: stringField(item.note, 1200), spoiler: item.spoiler === true,
      createdAt: isoTime(item.createdAt, now),
    };
  });
  if (new Set(normalized.map(item => item.id)).size !== normalized.length) throw new Error('視聴メモのIDが重複しています。');
  return normalized;
}

function isoTime(value, fallback) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : fallback;
}

export function normalizeEntry(source, { now = new Date().toISOString(), makeId = () => crypto.randomUUID() } = {}) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('作品データの形式が正しくありません。');
  const title = stringField(source.title, 120);
  if (!title) throw new Error('タイトルが空の作品データがあります。');
  const status = Object.hasOwn(STATUS_LABELS, source.status) ? source.status : 'completed';
  const type = Object.hasOwn(TYPE_LABELS, source.type) ? source.type : 'tv';
  const yearNumber = Number(source.year);
  const year = source.year === '' || source.year === null || source.year === undefined ? null :
    (Number.isInteger(yearNumber) && yearNumber >= 1900 && yearNumber <= 2100 ? yearNumber : null);
  const scoreNumber = Number(source.score);
  const score = source.score === '' || source.score === null || source.score === undefined ? null :
    (Number.isInteger(scoreNumber) && scoreNumber >= 1 && scoreNumber <= 10 ? scoreNumber : null);
  const tags = Array.isArray(source.tags) ? source.tags : stringField(source.tags, 400).split(/[,、，]/);
  const normalizedTags = [...new Set(tags.map(tag => stringField(tag, 24)).filter(Boolean))].slice(0, 12);
  const startedAt = dateField(source.startedAt);
  const finishedAt = dateField(source.finishedAt);
  if (startedAt && finishedAt && finishedAt < startedAt) throw new Error('視聴完了日は視聴開始日以降にしてください。');
  const createdAt = isoTime(source.createdAt, now);
  return {
    id: typeof source.id === 'string' && /^[\w-]{1,80}$/.test(source.id) ? source.id : makeId(),
    title, type, status, year, score, startedAt, finishedAt,
    watchedEpisodes: episodeField(source.watchedEpisodes),
    totalEpisodes: episodeField(source.totalEpisodes),
    favorite: source.favorite === true, spoiler: source.spoiler === true,
    shortReview: stringField(source.shortReview, 240),
    review: stringField(source.review, 10000),
    memorableScene: stringField(source.memorableScene, 3000),
    tags: normalizedTags,
    externalUrl: urlField(source.externalUrl),
    anilistId: positiveId(source.anilistId),
    coverImage: coverField(source.coverImage),
    watchLog: normalizeWatchLog(source.watchLog, { now, makeId }),
    createdAt, updatedAt: isoTime(source.updatedAt, now),
  };
}

export function parseImport(json, options = {}) {
  let parsed;
  try { parsed = JSON.parse(json); } catch { throw new Error('JSONファイルを読み込めませんでした。'); }
  const list = Array.isArray(parsed) ? parsed : parsed?.version === 1 ? parsed.entries : null;
  if (!Array.isArray(list)) throw new Error('対応していないバックアップ形式です。');
  if (list.length > MAX_ENTRIES) throw new Error(`一度に読み込める作品は${MAX_ENTRIES}件までです。`);
  const entries = list.map(entry => normalizeEntry(entry, options));
  const ids = new Set(entries.map(entry => entry.id));
  if (ids.size !== entries.length) throw new Error('バックアップ内で作品IDが重複しています。');
  return entries;
}

export function mergeEntries(current, imported) {
  const byId = new Map(current.map(entry => [entry.id, entry]));
  for (const entry of imported) {
    const previous = byId.get(entry.id);
    if (!previous || entry.updatedAt > previous.updatedAt) byId.set(entry.id, entry);
  }
  if (byId.size > MAX_ENTRIES) throw new Error(`保存できる作品は${MAX_ENTRIES}件までです。`);
  return [...byId.values()];
}

export function serializeBackup(entries, now = new Date().toISOString()) {
  return JSON.stringify({ version: 1, exportedAt: now, entries }, null, 2);
}

export function getStats(entries) {
  return {
    total: entries.length,
    completed: entries.filter(entry => entry.status === 'completed').length,
    watching: entries.filter(entry => entry.status === 'watching').length,
    favorites: entries.filter(entry => entry.favorite).length,
  };
}

export function getInsights(entries, month) {
  const current = new Date();
  const monthKey = month ?? `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}`;
  const logs = entries.flatMap(entry => entry.watchLog ?? []);
  const ratings = entries.filter(entry => entry.score !== null).map(entry => entry.score);
  return {
    episodesLogged: logs.length,
    loggedThisMonth: logs.filter(log => log.watchedAt.startsWith(monthKey)).length,
    completedThisMonth: entries.filter(entry => entry.status === 'completed' && entry.finishedAt.startsWith(monthKey)).length,
    averageScore: ratings.length ? Math.round(ratings.reduce((a, b) => a + b, 0) / ratings.length * 10) / 10 : null,
  };
}

export function selectEntries(entries, { query = '', status = 'all', favoritesOnly = false, sort = 'updated' } = {}) {
  const term = query.trim().toLocaleLowerCase('ja-JP');
  const filtered = entries.filter(entry => {
    if (status !== 'all' && entry.status !== status) return false;
    if (favoritesOnly && !entry.favorite) return false;
    if (!term) return true;
    return [entry.title, entry.shortReview, entry.review, entry.memorableScene, ...entry.tags, ...(entry.watchLog ?? []).map(log => log.note)]
      .some(value => value.toLocaleLowerCase('ja-JP').includes(term));
  });
  return filtered.sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title, 'ja');
    if (sort === 'score') return (b.score ?? -1) - (a.score ?? -1) || b.updatedAt.localeCompare(a.updatedAt);
    if (sort === 'finished') return b.finishedAt.localeCompare(a.finishedAt) || b.updatedAt.localeCompare(a.updatedAt);
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}
