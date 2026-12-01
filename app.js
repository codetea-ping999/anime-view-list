import { STORAGE_KEY, STATUS_LABELS, TYPE_LABELS, normalizeEntry, parseImport, mergeEntries, serializeBackup, getStats, getInsights, selectEntries } from './store.js';
import { searchAniList } from './catalog.js';

const $ = id => document.getElementById(id);
const state = { entries: [], status: 'all', query: '', sort: 'updated', favoritesOnly: false, editingId: null, detailId: null, selectedCatalog: null, autofill: {}, locked: false };
const MAX_BACKUP_BYTES = 32 * 1024 * 1024;
const revealedSpoilers = new Set();
let toastTimer;
let searchController;

function notify(message) {
  $('toast').textContent = message;
  $('toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 4000);
}

// Errors are also shown inside the open modal dialog: showModal() puts the dialog and its backdrop in
// the top layer, so the fixed-position toast would otherwise be hidden behind them.
function notifyError(message) {
  notify(message);
  const box = document.querySelector('dialog[open] .dialog-error');
  if (box) { box.textContent = message; box.hidden = false; }
}

function clearDialogErrors() {
  for (const box of document.querySelectorAll('.dialog-error')) { box.textContent = ''; box.hidden = true; }
}

function currentEntry(id) {
  return state.entries.find(item => item.id === id) ?? null;
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    state.entries = raw ? parseImport(raw) : [];
    state.locked = false;
  } catch (error) {
    state.locked = true;
    notifyError('保存データを読み込めません。上書きを防ぐため保存を停止しました。バックアップから復元してください。');
    console.error('Cannot read stored anime journal:', error);
  }
}

function persist(next) {
  if (state.locked) { notifyError('現在のデータを保護するため保存できません。バックアップを読み込んで復元してください。'); return false; }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    state.entries = next;
    render();
    return true;
  } catch {
    notifyError('保存に失敗しました。ブラウザの空き容量と保存設定をご確認ください。');
    return false;
  }
}

function makeElement(tag, className, content) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (content !== undefined) el.textContent = content;
  return el;
}

function coverPalette(title) {
  const palettes = [
    ['#f4a89a', '#b95c90'], ['#6a80ca', '#9c67bc'], ['#e7ae78', '#cf7791'],
    ['#60a2aa', '#5a70c0'], ['#a28ae1', '#d785aa'], ['#83b494', '#6e8cc8'],
  ];
  const hash = [...title].reduce((sum, character) => (sum * 31 + character.codePointAt(0)) >>> 0, 7);
  return palettes[hash % palettes.length];
}

function formatDate(value) {
  return value ? value.replaceAll('-', '.') : '';
}

function createCard(entry) {
  const article = makeElement('article', 'anime-card');
  const cover = makeElement('div', 'anime-cover');
  const [first, second] = coverPalette(entry.title);
  cover.style.background = `linear-gradient(145deg, ${first}, ${second})`;
  if (entry.coverImage) {
    const artwork = makeElement('img', 'cover-image');
    artwork.src = entry.coverImage;
    artwork.alt = `${entry.title} の作品画像`;
    artwork.loading = 'lazy';
    artwork.referrerPolicy = 'no-referrer';
    cover.classList.add('has-artwork');
    cover.append(artwork);
  }
  const decoration = makeElement('div', 'cover-decoration', '✳');
  const coverText = makeElement('div', 'cover-title', entry.title);
  const coverFoot = makeElement('span', 'cover-foot', 'ANIME JOURNAL');
  cover.append(decoration, coverText, coverFoot);
  const favorite = makeElement('span', 'cover-favorite', '★');
  favorite.title = 'お気に入り';
  if (entry.favorite) cover.append(favorite);

  const content = makeElement('div', 'card-content');
  const meta = makeElement('div', 'card-meta');
  meta.append(makeElement('span', `status-pill status-${entry.status}`, STATUS_LABELS[entry.status]), makeElement('span', 'card-kind', `${TYPE_LABELS[entry.type]}${entry.year ? ` · ${entry.year}` : ''}`));
  content.append(meta, makeElement('h3', 'card-title', entry.title));
  const review = entry.spoiler ? '🔒 ネタバレを含む感想です' : entry.shortReview || entry.review || '感想はまだありません';
  content.append(makeElement('p', `card-excerpt${entry.spoiler ? ' is-spoiler' : ''}`, review));
  const tags = makeElement('div', 'card-tags');
  for (const tag of entry.tags.slice(0, 3)) tags.append(makeElement('span', 'tag', `#${tag}`));
  content.append(tags);
  const footer = makeElement('div', 'card-footer');
  footer.append(makeElement('span', 'card-date', entry.finishedAt ? `視聴完了 ${formatDate(entry.finishedAt)}` : entry.watchedEpisodes !== null ? `${entry.watchedEpisodes}${entry.totalEpisodes !== null ? ` / ${entry.totalEpisodes}` : ''} 話` : '')); 
  footer.append(makeElement('span', `card-score${entry.score === null ? ' score-unrated' : ''}`, entry.score === null ? '未評価' : `★ ${entry.score} / 10`));
  content.append(footer);
  article.append(cover, content);
  const button = makeElement('button', 'card-open');
  button.type = 'button';
  button.setAttribute('aria-label', `${entry.title} の記録を見る`);
  button.addEventListener('click', () => showDetail(entry.id));
  article.append(button);
  return article;
}

function render() {
  const stats = getStats(state.entries);
  $('totalCount').textContent = stats.total;
  $('completedCount').textContent = stats.completed;
  $('watchingCount').textContent = stats.watching;
  $('favoriteCount').textContent = stats.favorites;
  const insights = getInsights(state.entries);
  $('loggedEpisodesCount').textContent = insights.episodesLogged;
  $('thisMonthCount').textContent = insights.loggedThisMonth;
  $('monthCompletedCount').textContent = insights.completedThisMonth;
  $('averageScoreValue').textContent = insights.averageScore ?? '—';
  const visible = selectEntries(state.entries, state);
  $('resultCount').textContent = visible.length;
  const grid = $('animeGrid');
  grid.replaceChildren(...visible.map(createCard));
  const empty = visible.length === 0;
  $('emptyState').hidden = !empty;
  if (empty) {
    const noEntries = state.entries.length === 0;
    $('emptyTitle').textContent = noEntries ? 'まだ記録がありません' : '該当する作品がありません';
    $('emptyMessage').textContent = noEntries
      ? '最初の一作品を登録して、あなただけの視聴日記を始めましょう。'
      : '検索キーワードや絞り込み条件を変えてみてください。';
    $('emptyAddButton').hidden = !noEntries;
  }
  for (const button of $('statusFilters').querySelectorAll('button')) {
    const selected = button.dataset.status === state.status;
    button.classList.toggle('is-active', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}

function showForm(id = null) {
  const entry = id ? state.entries.find(item => item.id === id) : null;
  if (id && !entry) return;
  clearDialogErrors();
  state.autofill = {};
  state.editingId = id;
  state.selectedCatalog = entry?.anilistId ? { anilistId: entry.anilistId, title: entry.title, coverImage: entry.coverImage } : null;
  searchController?.abort();
  $('catalogPanel').hidden = true;
  const form = $('entryForm');
  form.reset();
  $('entryDialogTitle').textContent = entry ? '記録を編集' : '作品を記録';
  if (entry) {
    for (const field of ['title', 'type', 'status', 'year', 'startedAt', 'finishedAt', 'watchedEpisodes', 'totalEpisodes', 'score', 'shortReview', 'review', 'memorableScene', 'externalUrl']) {
      form.elements.namedItem(field).value = entry[field] ?? '';
    }
    $('tagsField').value = entry.tags.join(', ');
    $('favoriteField').checked = entry.favorite;
    $('spoilerField').checked = entry.spoiler;
  }
  $('entryDialog').showModal();
  $('titleField').focus();
}

function formToEntry() {
  const values = Object.fromEntries(new FormData($('entryForm')).entries());
  const old = state.entries.find(entry => entry.id === state.editingId);
  const now = new Date().toISOString();
  return normalizeEntry({
    ...values,
    id: old?.id,
    createdAt: old?.createdAt ?? now,
    updatedAt: now,
    favorite: $('favoriteField').checked,
    spoiler: $('spoilerField').checked,
    anilistId: state.selectedCatalog?.anilistId ?? null,
    coverImage: state.selectedCatalog?.coverImage ?? '',
    watchLog: old?.watchLog ?? [],
  }, { now, makeId: () => globalThis.crypto?.randomUUID?.() ?? `anime-${Date.now()}-${Math.random().toString(36).slice(2)}` });
}

function saveForm(event) {
  event.preventDefault();
  if (!$('entryForm').reportValidity()) return;
  clearDialogErrors();
  if (state.editingId && !currentEntry(state.editingId)) {
    // Deleted from another tab while this form was open. Keep the typed values and let the next
    // "save" create a new record instead of reporting a successful update that saved nothing.
    state.editingId = null;
    $('entryDialogTitle').textContent = '作品を記録';
    notifyError('この記録は別のタブで削除されました。入力内容はそのまま残しています。もう一度「保存する」を押すと新しい記録として保存します。');
    return;
  }
  try {
    const entry = formToEntry();
    if (entry.watchedEpisodes !== null && entry.totalEpisodes !== null && entry.watchedEpisodes > entry.totalEpisodes) {
      notifyError('視聴済み話数は全話数以下にしてください。');
      return;
    }
    const next = state.editingId ? state.entries.map(item => item.id === state.editingId ? entry : item) : [...state.entries, entry];
    if (next.length > 2000) { notifyError('保存できる作品は2000件までです。'); return; }
    if (persist(next)) { $('entryDialog').close(); notify(state.editingId ? '記録を更新しました。' : '作品を記録しました。'); }
  } catch (error) { notifyError(error.message || '入力内容を確認してください。'); }
}

// Fill a field from the selected AniList result unless the user typed their own value. Values
// filled by an earlier selection are remembered so choosing a different result replaces them
// (or clears them when the new result has no such value) instead of mixing two works.
function autofillField(name, input, value) {
  const current = input.value.trim();
  if (current !== '' && current !== state.autofill[name]) return;
  const next = value ? String(value) : '';
  input.value = next;
  state.autofill[name] = next || undefined;
}

function fillFromAniList(anime) {
  state.selectedCatalog = anime;
  $('titleField').value = anime.title;
  $('typeField').value = anime.type;
  autofillField('year', $('yearField'), anime.year);
  autofillField('totalEpisodes', $('totalEpisodesField'), anime.totalEpisodes);
  autofillField('url', $('urlField'), anime.externalUrl);
  autofillField('tags', $('tagsField'), anime.tags.length ? anime.tags.join(', ') : '');
  $('catalogPanel').hidden = true;
  notify(`「${anime.title}」の作品情報を入力しました。`);
}

async function searchCatalog() {
  const keyword = $('titleField').value.trim();
  if (keyword.length < 2) { notifyError('作品名を2文字以上入力してください。'); return; }
  searchController?.abort();
  const controller = new AbortController();
  searchController = controller;
  const timeout = setTimeout(() => controller.abort(), 10000);
  $('catalogPanel').hidden = false;
  $('catalogStatus').textContent = 'AniListで作品を検索しています…';
  $('catalogResults').replaceChildren();
  $('anilistSearchButton').disabled = true;
  try {
    const items = await searchAniList(keyword, { signal: controller.signal });
    if (controller !== searchController) return;
    $('catalogStatus').textContent = items.length ? `${items.length}件の候補から選択してください` : '一致する作品がありませんでした。';
    for (const anime of items) {
      const button = makeElement('button', 'catalog-result');
      button.type = 'button';
      if (anime.coverImage) {
        const img = makeElement('img', 'catalog-thumbnail');
        img.src = anime.coverImage;
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        button.append(img);
      } else button.append(makeElement('span', 'catalog-thumbnail catalog-fallback', '✳'));
      const info = makeElement('div', 'catalog-result-info');
      info.append(makeElement('strong', '', anime.title));
      if (anime.alternativeTitle) info.append(makeElement('span', '', anime.alternativeTitle));
      info.append(makeElement('small', '', `${TYPE_LABELS[anime.type]}${anime.year ? ` · ${anime.year}` : ''}${anime.totalEpisodes ? ` · ${anime.totalEpisodes}話` : ''}`));
      button.append(info, makeElement('span', 'catalog-select', '選択 ＋'));
      button.addEventListener('click', () => fillFromAniList(anime));
      $('catalogResults').append(button);
    }
  } catch (error) {
    if (error.name !== 'AbortError') $('catalogStatus').textContent = error.message || '検索できませんでした。手入力で登録できます。';
    else if (controller === searchController) $('catalogStatus').textContent = '検索がタイムアウトしました。再試行してください。';
  } finally {
    clearTimeout(timeout);
    if (controller === searchController) $('anilistSearchButton').disabled = false;
  }
}

function detailSection(container, heading, text) {
  if (!text) return;
  const section = makeElement('section', 'detail-section');
  section.append(makeElement('h3', '', heading), makeElement('p', 'detail-text', text));
  container.append(section);
}

function dateTodayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function logInput(labelText, input) {
  const label = makeElement('label', 'watchlog-label');
  label.append(makeElement('span', '', labelText), input);
  return label;
}

function addWatchLog(event, snapshot) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  clearDialogErrors();
  // Always mutate the latest stored record: this dialog may have been open while another tab edited it.
  const entry = currentEntry(snapshot.id);
  if (!entry) { notifyError('この記録は別のタブで削除されました。'); return; }
  const episode = Number(form.elements.namedItem('episode').value);
  const date = form.elements.namedItem('watchedAt').value;
  const note = form.elements.namedItem('note').value;
  const spoiler = form.elements.namedItem('spoiler').checked;
  if (entry.totalEpisodes !== null && episode > entry.totalEpisodes) {
    notifyError('登録済みの全話数より大きい話数です。作品の全話数を確認してください。');
    return;
  }
  const now = new Date().toISOString();
  const record = {
    id: globalThis.crypto?.randomUUID?.() ?? `log-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    episode, watchedAt: date, note, spoiler, createdAt: now,
  };
  try {
    const updated = normalizeEntry({
      ...entry,
      status: entry.status === 'planned' ? 'watching' : entry.status,
      startedAt: entry.startedAt || (entry.finishedAt ? '' : date),
      watchedEpisodes: Math.max(entry.watchedEpisodes ?? 0, episode),
      watchLog: [...entry.watchLog, record],
      updatedAt: now,
    });
    if (persist(state.entries.map(item => item.id === entry.id ? updated : item))) {
      renderDetail(updated, { resetDraft: true });
      notify(`${episode}話の視聴メモを追加しました。`);
    }
  } catch (error) { notifyError(error.message || '視聴メモを追加できませんでした。'); }
}

function deleteWatchLog(snapshot, log) {
  if (!confirm(`${log.episode}話（${log.watchedAt}）の視聴メモを削除しますか？`)) return;
  clearDialogErrors();
  const entry = currentEntry(snapshot.id);
  if (!entry) { notifyError('この記録は別のタブで削除されました。'); return; }
  const updated = { ...entry, watchLog: entry.watchLog.filter(item => item.id !== log.id), updatedAt: new Date().toISOString() };
  if (persist(state.entries.map(item => item.id === entry.id ? updated : item))) {
    // Deleting a saved note must not discard a note the user is still composing.
    renderDetail(updated);
    notify('視聴メモを削除しました。');
  }
}

function renderWatchLogs(container, entry) {
  const section = makeElement('section', 'watchlog-section');
  section.append(makeElement('h3', '', `エピソード視聴メモ · ${entry.watchLog.length}件`));
  const form = makeElement('form', 'watchlog-form');
  form.dataset.entryId = entry.id;
  const fields = makeElement('div', 'watchlog-fields');
  const episodeInput = makeElement('input');
  episodeInput.name = 'episode'; episodeInput.type = 'number'; episodeInput.min = '1'; episodeInput.max = String(entry.totalEpisodes ?? 10000);
  episodeInput.required = true; episodeInput.value = String(Math.min((entry.watchedEpisodes ?? 0) + 1, entry.totalEpisodes ?? 10000));
  const dateInput = makeElement('input');
  dateInput.name = 'watchedAt'; dateInput.type = 'date'; dateInput.required = true; dateInput.value = dateTodayLocal();
  fields.append(logInput('話数', episodeInput), logInput('視聴日', dateInput));
  const noteInput = makeElement('textarea'); noteInput.name = 'note'; noteInput.rows = 2; noteInput.maxLength = 1200; noteInput.placeholder = 'この話で感じたこと、気づいたこと…';
  const spoilerInput = makeElement('input'); spoilerInput.name = 'spoiler'; spoilerInput.type = 'checkbox';
  const spoilerLabel = makeElement('label', 'watchlog-spoiler'); spoilerLabel.append(spoilerInput, makeElement('span', '', 'ネタバレあり'));
  const submit = makeElement('button', 'button button-secondary', '＋ 視聴メモを残す'); submit.type = 'submit';
  const actions = makeElement('div', 'watchlog-actions'); actions.append(spoilerLabel, submit);
  form.append(fields, logInput('感想・メモ', noteInput), actions);
  form.addEventListener('submit', event => addWatchLog(event, entry));
  section.append(form);
  const list = makeElement('div', 'watchlog-list');
  const sorted = [...entry.watchLog].sort((a, b) => b.watchedAt.localeCompare(a.watchedAt) || b.createdAt.localeCompare(a.createdAt));
  for (const log of sorted) {
    const item = makeElement('article', 'watchlog-item');
    const header = makeElement('div', 'watchlog-item-header');
    header.append(makeElement('strong', '', `第${log.episode}話`), makeElement('span', '', formatDate(log.watchedAt)));
    const remove = makeElement('button', 'watchlog-remove', '削除'); remove.type = 'button';
    remove.setAttribute('aria-label', `第${log.episode}話 ${log.watchedAt} の視聴メモを削除`);
    remove.addEventListener('click', () => deleteWatchLog(entry, log));
    header.append(remove);
    item.append(header);
    if (log.note) {
      if (log.spoiler && !revealedSpoilers.has(`log-${entry.id}-${log.id}`)) {
        const reveal = makeElement('button', 'watchlog-reveal', '🔒 ネタバレのあるメモを表示する');
        reveal.type = 'button';
        reveal.addEventListener('click', () => { revealedSpoilers.add(`log-${entry.id}-${log.id}`); renderDetail(currentEntry(entry.id) ?? entry); });
        item.append(reveal);
      } else item.append(makeElement('p', 'watchlog-note', log.note));
    }
    list.append(item);
  }
  if (!sorted.length) list.append(makeElement('p', 'watchlog-empty', 'まだエピソード単位のメモはありません。観た日の気持ちを1話ずつ残せます。'));
  section.append(list);
  container.append(section);
}

// The unsaved episode-note form lives inside the detail body, which is rebuilt on every render
// (e.g. when a spoiler is revealed). Carry its contents over so a half-written note is not lost.
function captureWatchLogDraft(body, entryId) {
  const form = body.querySelector('.watchlog-form');
  if (!form || form.dataset.entryId !== entryId) return null;
  const field = name => form.elements.namedItem(name);
  return { episode: field('episode').value, watchedAt: field('watchedAt').value, note: field('note').value, spoiler: field('spoiler').checked };
}

function restoreWatchLogDraft(body, draft) {
  const form = body.querySelector('.watchlog-form');
  if (!form || !draft) return;
  const field = name => form.elements.namedItem(name);
  field('episode').value = draft.episode;
  field('watchedAt').value = draft.watchedAt;
  field('note').value = draft.note;
  field('spoiler').checked = draft.spoiler;
}

function renderDetail(entry, { resetDraft = false } = {}) {
  $('detailTitle').textContent = entry.title;
  const body = $('detailBody');
  const draft = resetDraft ? null : captureWatchLogDraft(body, entry.id);
  body.replaceChildren();
  const metadata = makeElement('div', 'detail-meta');
  metadata.append(makeElement('span', `status-pill status-${entry.status}`, STATUS_LABELS[entry.status]), makeElement('span', '', TYPE_LABELS[entry.type]));
  if (entry.year) metadata.append(makeElement('span', '', `${entry.year}年`));
  if (entry.favorite) metadata.append(makeElement('span', 'favorite-text', '★ お気に入り'));
  body.append(metadata);
  const score = makeElement('div', 'detail-score', entry.score === null ? '— / 10' : `★ ${entry.score} / 10`);
  body.append(score);
  const history = makeElement('div', 'detail-history');
  if (entry.startedAt) history.append(makeElement('span', '', `視聴開始 ${formatDate(entry.startedAt)}`));
  if (entry.finishedAt) history.append(makeElement('span', '', `視聴完了 ${formatDate(entry.finishedAt)}`));
  if (entry.watchedEpisodes !== null) history.append(makeElement('span', '', `${entry.watchedEpisodes}${entry.totalEpisodes !== null ? ` / ${entry.totalEpisodes}` : ''} 話視聴`));
  body.append(history);
  const canShowReview = !entry.spoiler || revealedSpoilers.has(entry.id);
  if (canShowReview) {
    detailSection(body, 'ひとこと感想', entry.shortReview);
    detailSection(body, '詳しい感想', entry.review);
    detailSection(body, '印象に残ったシーン・セリフ', entry.memorableScene);
  } else {
    const spoiler = makeElement('div', 'spoiler-gate');
    spoiler.append(makeElement('div', 'spoiler-symbol', '🔒'), makeElement('strong', '', 'この先はネタバレを含みます'), makeElement('p', '', '感想と印象的なシーンを表示するには、下のボタンを押してください。'));
    const reveal = makeElement('button', 'button button-secondary', '感想を表示する');
    reveal.type = 'button';
    reveal.addEventListener('click', () => { revealedSpoilers.add(entry.id); renderDetail(currentEntry(entry.id) ?? entry); });
    spoiler.append(reveal);
    body.append(spoiler);
  }
  if (entry.tags.length) {
    const tags = makeElement('div', 'detail-tags');
    for (const tag of entry.tags) tags.append(makeElement('span', 'tag', `#${tag}`));
    body.append(tags);
  }
  if (entry.externalUrl) {
    const link = makeElement('a', 'external-link', '作品リンクを開く ↗');
    link.href = entry.externalUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    body.append(link);
  }
  renderWatchLogs(body, entry);
  restoreWatchLogDraft(body, draft);
  body.append(makeElement('p', 'updated-label', `最終更新 ${new Date(entry.updatedAt).toLocaleDateString('ja-JP')}`));
}

function showDetail(id) {
  const entry = state.entries.find(item => item.id === id);
  if (!entry) return;
  clearDialogErrors();
  state.detailId = id;
  renderDetail(entry);
  $('detailDialog').showModal();
}

function removeEntry() {
  const entry = state.entries.find(item => item.id === state.detailId);
  if (!entry || !confirm(`「${entry.title}」の記録を削除しますか？\n削除は元に戻せません。`)) return;
  if (persist(state.entries.filter(item => item.id !== entry.id))) {
    $('detailDialog').close();
    revealedSpoilers.delete(entry.id);
    notify('記録を削除しました。');
  }
}

function exportEntries() {
  const backup = serializeBackup(state.entries);
  const blob = new Blob([backup], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `anime-log-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify(`${state.entries.length}件のバックアップを書き出しました。`);
}

async function importEntries(event) {
  const input = event.currentTarget;
  const file = input.files?.[0];
  if (!file) return;
  input.value = '';
  try {
    // Backups are pretty-printed JSON and can be larger than the data held in localStorage, so the
    // limit must stay above what the app itself can export (2000 entries of long reviews).
    if (file.size > MAX_BACKUP_BYTES) throw new Error('バックアップファイルが大きすぎます（上限 32MB）。');
    const imported = parseImport(await file.text());
    const question = state.locked
      ? `復元する${imported.length}件で、読み込めなかった保存データを上書きしますか？\n元のデータは失われる可能性があります。`
      : `${imported.length}件の記録を現在の${state.entries.length}件と統合しますか？\n同じ記録IDは更新日時が新しい方を残します。`;
    if (!confirm(question)) return;
    const next = state.locked ? imported : mergeEntries(state.entries, imported);
    const previousLocked = state.locked;
    state.locked = false;
    if (!persist(next)) state.locked = previousLocked;
    else notify(`${imported.length}件のバックアップを読み込みました。`);
  } catch (error) { notifyError(error.message || 'バックアップを読み込めませんでした。'); }
}

function init() {
  load();
  render();
  $('addButton').addEventListener('click', () => showForm());
  $('emptyAddButton').addEventListener('click', () => showForm());
  $('entryForm').addEventListener('submit', saveForm);
  $('anilistSearchButton').addEventListener('click', searchCatalog);
  $('catalogCloseButton').addEventListener('click', () => { searchController?.abort(); $('catalogPanel').hidden = true; $('anilistSearchButton').disabled = false; });
  $('titleField').addEventListener('input', event => {
    if (state.selectedCatalog && event.target.value.trim() !== state.selectedCatalog.title) state.selectedCatalog = null;
  });
  $('closeFormButton').addEventListener('click', () => $('entryDialog').close());
  $('cancelFormButton').addEventListener('click', () => $('entryDialog').close());
  $('closeDetailButton').addEventListener('click', () => $('detailDialog').close());
  $('editButton').addEventListener('click', () => { const id = state.detailId; $('detailDialog').close(); showForm(id); });
  $('deleteButton').addEventListener('click', removeEntry);
  $('statusFilters').addEventListener('click', event => { const status = event.target.closest('[data-status]')?.dataset.status; if (status) { state.status = status; render(); } });
  $('searchInput').addEventListener('input', event => { state.query = event.target.value; render(); });
  $('sortSelect').addEventListener('change', event => { state.sort = event.target.value; render(); });
  $('favoritesOnly').addEventListener('change', event => { state.favoritesOnly = event.target.checked; render(); });
  $('exportButton').addEventListener('click', exportEntries);
  $('importButton').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', importEntries);
  window.addEventListener('storage', event => { if (event.key === STORAGE_KEY) { load(); render(); notify('別のタブで更新された記録を反映しました。'); } });
}

init();
