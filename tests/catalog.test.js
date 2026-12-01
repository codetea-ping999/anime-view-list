import test from 'node:test';
import assert from 'node:assert/strict';
import { ANILIST_ENDPOINT, mapAniListMedia, searchAniList } from '../catalog.js';

const example = {
  id: 12189, title: { native: 'テストアニメ', romaji: 'Test Anime' },
  format: 'TV', seasonYear: 2026, episodes: 12, genres: ['Drama', 'Music'],
  coverImage: { large: 'https://s4.anilist.co/file/anilistcdn/cover.png' },
  siteUrl: 'https://anilist.co/anime/12189/Test-Anime', isAdult: false,
};

test('AniListの作品データを取り込み用の情報へ変換', () => {
  const mapped = mapAniListMedia(example);
  assert.equal(mapped.title, 'テストアニメ');
  assert.equal(mapped.totalEpisodes, 12);
  assert.equal(mapped.year, 2026);
  assert.equal(mapped.type, 'tv');
  assert.deepEqual(mapped.tags, ['Drama', 'Music']);
  assert.equal(mapAniListMedia({ ...example, isAdult: true }), null);
  assert.equal(mapAniListMedia({ ...example, coverImage: { large: 'https://bad.example/p.png' } }).coverImage, '');
});

test('検索はユーザーの入力した検索語だけをAniListに送る', async () => {
  let requestBody;
  const result = await searchAniList('テスト', {
    request: async (url, options) => {
      assert.equal(url, ANILIST_ENDPOINT);
      assert.equal(options.method, 'POST');
      requestBody = JSON.parse(options.body);
      return { ok: true, json: async () => ({ data: { Page: { media: [example] } } }) };
    },
  });
  assert.equal(result.length, 1);
  assert.equal(requestBody.variables.search, 'テスト');
  assert.match(requestBody.query, /isAdult:\s*false/);
  assert.equal(Object.keys(requestBody.variables).length, 1);
});

test('AniListの回数制限・通信失敗を説明する', async () => {
  await assert.rejects(() => searchAniList('テスト', {
    request: async () => ({ ok: false, status: 429, headers: { get: () => '35' } }),
  }), /35秒後/);
  await assert.rejects(() => searchAniList('テスト', {
    request: async () => ({ ok: false, status: 503 }),
  }), /接続できません/);
  await assert.rejects(() => searchAniList('x'), /2文字以上/);
});
