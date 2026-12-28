# anime.log

[日本語](README.md) · [License](LICENSE)

Keep a private viewing journal in your browser. Save a short review, hide spoilers behind a reveal step, or compare what caught your eye on two visits to the same episode.

![Fictional Paper Moon Tram journal. Two dated notes for episode three, with progress at three of twelve.](docs/rewatch.svg)

## Try a rewatch

From the repository root, serve the static files with Python 3. No package installation or account is required. Opening the HTML directly can block JavaScript modules.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open http://127.0.0.1:8000 in a fresh browser profile. The interface is in Japanese. The illustration uses original artwork and invented entries.

1. Choose **作品を記録する**. Type **Paper Moon Tram** manually, set **視聴状況** to **視聴中** and **全話数** to 12. Select **保存する**.
2. Open the title. Under **エピソード視聴メモ**, enter episode 3, April 4, 2026 and a note about the clouds. Select **視聴メモを残す**.
3. Change the suggested next episode back to 3. Add an April 11 note about the hidden bell. Progress stays at 3 of 12, while the recap counts two notes. Search for “bell” to find the entry.

## Storage and privacy

Records live in localStorage for this browser profile and origin. Switching between localhost and 127.0.0.1, or changing ports, opens a different store. There is no sign-in or device sync. Clearing site data or closing a private session can erase entries.

Use **バックアップ** to save JSON and **読み込む** to import it. Import limits are 2 MB and 2,000 titles. For matching IDs, the newer update wins. Keep exported notes private.

Manual entry needs no catalog request. Optional AniList search sends the search term, and displaying imported cover art fetches remote images. Reviews, ratings and viewing history stay local.

## Development

Run `npm test` with Node.js 20 or newer. See [journal logic](store.js) and [catalog integration](catalog.js).
