import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEntry, parseImport, mergeEntries, serializeBackup, getStats, selectEntries } from '../store.js';

const now = '2026-11-29T01:00:00.000Z';
const makeId = () => 'test-id';
const entry = (fields = {}) => normalizeEntry({ title: '青い空の物語', status: 'completed', score: 9, ...fields }, { now, makeId });

test('作品を正規化し、未入力欄には安全な既定値を使う', () => {
  const result = entry({ tags: '青春, 感動、 青春', favorite: true });
  assert.equal(result.id, 'test-id');
  assert.equal(result.score, 9);
  assert.deepEqual(result.tags, ['青春', '感動']);
  assert.equal(result.favorite, true);
  assert.equal(result.finishedAt, '');
  assert.equal(result.watchedEpisodes, null);
});

test('不正な外部URLと逆転した視聴日付を拒否', () => {
  assert.throws(() => entry({ externalUrl: 'javascript:alert(1)' }), /作品リンク/);
  assert.throws(() => entry({ startedAt: '2026-11-20', finishedAt: '2026-11-19' }), /視聴完了日/);
  assert.equal(entry({ externalUrl: 'https://example.org/anime' }).externalUrl, 'https://example.org/anime');
});

test('ネタバレ、感想、話数がバックアップを経て復元できる', () => {
  const original = entry({ spoiler: true, shortReview: '良かった', review: '最終話が好き', watchedEpisodes: 12, totalEpisodes: 12 });
  const exported = serializeBackup([original], now);
  const imported = parseImport(exported, { now, makeId });
  assert.deepEqual(imported, [original]);
});

test('不正な形式、重複ID、空のタイトルを拒否', () => {
  const original = entry();
  assert.throws(() => parseImport('{not-json'), /JSON/);
  assert.throws(() => parseImport(JSON.stringify({ version: 2, entries: [] })), /対応していない/);
  assert.throws(() => parseImport(JSON.stringify([original, original])), /重複/);
  assert.throws(() => parseImport(JSON.stringify([{ title: '' }])), /タイトル/);
});

test('バックアップ統合はIDで重複を防ぎ、更新日の新しい記録を優先', () => {
  const older = entry({ updatedAt: '2026-11-01T00:00:00Z', score: 6 });
  const newer = entry({ updatedAt: '2026-11-28T00:00:00Z', score: 10 });
  assert.equal(mergeEntries([older], [newer]).length, 1);
  assert.equal(mergeEntries([older], [newer])[0].score, 10);
  assert.equal(mergeEntries([newer], [older])[0].score, 10);
});

test('検索・状態・お気に入りフィルターと評価順が動く', () => {
  const items = [
    entry({ id: 'a', title: '夏の星', tags: ['青春'], favorite: true, score: 8 }),
    entry({ id: 'b', title: '冬の音', status: 'watching', score: 10, review: '音楽が素敵' }),
    entry({ id: 'c', title: '春の花', score: null }),
  ];
  assert.equal(selectEntries(items, { query: '音楽' })[0].id, 'b');
  assert.deepEqual(selectEntries(items, { status: 'completed', favoritesOnly: true }).map(x => x.id), ['a']);
  assert.deepEqual(selectEntries(items, { sort: 'score' }).map(x => x.id), ['b', 'a', 'c']);
  assert.deepEqual(getStats(items), { total: 3, completed: 2, watching: 1, favorites: 1 });
});

test('配列形式の既存データも読み込める', () => {
  assert.equal(parseImport(JSON.stringify([entry()]), { now, makeId }).length, 1);
});
