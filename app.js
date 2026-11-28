import { STORAGE_KEY, STATUS_LABELS, TYPE_LABELS, normalizeEntry, parseImport, mergeEntries, serializeBackup, getStats, selectEntries } from './store.js';

const $ = id => document.getElementById(id);
const state = { entries: [], status: 'all', query: '', sort: 'updated', favoritesOnly: false, editingId: null, detailId: null, locked: false };
const revealedSpoilers = new Set();
let toastTimer;

function notify(message) {
  $('toast').textContent = message;
  $('toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 4000);
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    state.entries = raw ? parseImport(raw) : [];
    state.locked = false;
  } catch (error) {
    state.locked = true;
    notify('保存データを読み込めません。上書きを防ぐため保存を停止しました。バックアップから復元してください。');
    console.error('Cannot read stored anime journal:', error);
  }
}

function persist(next) {
  if (state.locked) { notify('現在のデータを保護するため保存できません。バックアップを読み込んで復元してください。'); return false; }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    state.entries = next;
    render();
    return true;
  } catch {
    notify('保存に失敗しました。ブラウザの空き容量と保存設定をご確認ください。');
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
  state.editingId = id;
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
  }, { now, makeId: () => globalThis.crypto?.randomUUID?.() ?? `anime-${Date.now()}-${Math.random().toString(36).slice(2)}` });
}

function saveForm(event) {
  event.preventDefault();
  if (!$('entryForm').reportValidity()) return;
  try {
    const entry = formToEntry();
    if (entry.watchedEpisodes !== null && entry.totalEpisodes !== null && entry.watchedEpisodes > entry.totalEpisodes) {
      notify('視聴済み話数は全話数以下にしてください。');
      return;
    }
    const next = state.editingId ? state.entries.map(item => item.id === state.editingId ? entry : item) : [...state.entries, entry];
    if (next.length > 2000) { notify('保存できる作品は2000件までです。'); return; }
    if (persist(next)) { $('entryDialog').close(); notify(state.editingId ? '記録を更新しました。' : '作品を記録しました。'); }
  } catch (error) { notify(error.message || '入力内容を確認してください。'); }
}

function detailSection(container, heading, text) {
  if (!text) return;
  const section = makeElement('section', 'detail-section');
  section.append(makeElement('h3', '', heading), makeElement('p', 'detail-text', text));
  container.append(section);
}

function renderDetail(entry) {
  $('detailTitle').textContent = entry.title;
  const body = $('detailBody');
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
    reveal.addEventListener('click', () => { revealedSpoilers.add(entry.id); renderDetail(entry); });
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
  body.append(makeElement('p', 'updated-label', `最終更新 ${new Date(entry.updatedAt).toLocaleDateString('ja-JP')}`));
}

function showDetail(id) {
  const entry = state.entries.find(item => item.id === id);
  if (!entry) return;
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
    if (file.size > 2 * 1024 * 1024) throw new Error('バックアップファイルは2MB以下にしてください。');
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
  } catch (error) { notify(error.message || 'バックアップを読み込めませんでした。'); }
}

function init() {
  load();
  render();
  $('addButton').addEventListener('click', () => showForm());
  $('emptyAddButton').addEventListener('click', () => showForm());
  $('entryForm').addEventListener('submit', saveForm);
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
