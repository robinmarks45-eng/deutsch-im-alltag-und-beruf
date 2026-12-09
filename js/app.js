import { loadProgress, saveProgress, esc, lastSaveFailed } from './store.js';
import { renderDashboard } from './ui-dashboard.js';
import { renderVocab, buildVocabDetailModal, buildAddCustomModal } from './ui-vocab.js';
import { renderTrain, setTrainParams, leaveTrain, enterTrain } from './ui-train.js';
import { renderDaily, cleanupDaily } from './ui-daily.js';
import { needsDailyMigration, legacyLayoutsNeeded, migrateDaily } from './daily.js';
import { renderPractice, cleanupPractice, PRACTICE_TABS } from './ui-practice.js';
import { renderSettings } from './ui-settings.js';

// 'vocab' is the All Words page, 'daily' the Daily 30 page, 'practice' groups Dialogues, Speaking
// and Roleplay, plus the Der · Die · Das drill (#/genus, the default tab). The old routes #/dialogues, #/speaking and #/roleplay still work.
const VIEWS = ['dashboard', 'vocab', 'daily', 'train', 'practice', 'settings'];

const state = {
  view: 'dashboard',
  practiceTab: 'genus',
  baseVocab: [],
  daily: { batch_size: 30, batches: [] },
  dialogues: [],
  speaking: { discourse: [], repair: [], prompts: [] },
  roleplays: [],
  texts: { reading: [], writing: [] },
  ward: { abbreviations: [], grammar: [], registers: [] },
  progress: loadProgress(),
  ready: false
};
let pendingParams = null;

function getAllVocab() {
  return [...state.baseVocab, ...(state.progress.customVocab || [])];
}

// ---- display ------------------------------------------------------------------------------
const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
function effectiveTheme() {
  const t = state.progress.settings.theme;
  if (t === 'dark' || t === 'light') return t;
  return darkQuery && darkQuery.matches ? 'dark' : 'light';
}
function applyDisplaySettings() {
  document.documentElement.setAttribute('data-theme', effectiveTheme());
  document.body.classList.toggle('hide-my', !state.progress.settings.showBurmese);
  const myLbl = document.getElementById('my-state-label');
  const myBtn = document.getElementById('btn-toggle-my');
  if (myLbl) myLbl.textContent = state.progress.settings.showBurmese ? 'ON' : 'OFF';
  if (myBtn) myBtn.setAttribute('aria-pressed', String(state.progress.settings.showBurmese));
}

let toastTimer = null;
function toast(msg) {
  const el = document.getElementById('toast-root');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

// ---- modal + in-app dialogs ---------------------------------------------------------------
let lastFocus = null;
function openModal(node) {
  const root = document.getElementById('modal-root');
  if (root.classList.contains('hidden')) lastFocus = document.activeElement; // keep the original opener while stepping Back/Next
  root.innerHTML = '';
  root.appendChild(node);
  root.classList.remove('hidden');
  root.onclick = (e) => { if (e.target === root) closeModal(); };
  const focusable = node.querySelector('input, select, textarea, button');
  if (focusable) focusable.focus();
}
function closeModal() {
  const root = document.getElementById('modal-root');
  root.classList.add('hidden');
  root.innerHTML = '';
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  lastFocus = null;
}

/**
 * In-app replacement for window.confirm. actions: [{label, value, kind?}] (kind: 'primary' | 'danger').
 * Resolves with the chosen value, or null when dismissed.
 */
function dialog({ title, body, actions }) {
  return new Promise((resolve) => {
    const card = document.createElement('div');
    card.className = 'modal-card modal-small';
    card.setAttribute('role', 'alertdialog');
    card.innerHTML = `
      <div class="modal-head"><h3 style="margin:0">${esc(title)}</h3></div>
      <div class="small" style="margin-bottom:1rem;">${body}</div>
      <div class="dialog-actions">
        ${actions.map((a, i) => `<button class="btn ${a.kind === 'primary' ? 'btn-primary' : a.kind === 'danger' ? 'btn-danger' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}
        <button class="btn btn-ghost" data-i="-1">Cancel</button>
      </div>`;
    let done = false;
    const finish = (v) => { if (done) return; done = true; closeModal(); resolve(v); };
    card.querySelectorAll('button').forEach((b) => {
      b.onclick = () => { const i = Number(b.dataset.i); finish(i < 0 ? null : actions[i].value); };
    });
    openModal(card);
    document.getElementById('modal-root').onclick = (e) => { if (e.target.id === 'modal-root') finish(null); };
    card._cancel = () => finish(null);
  });
}
function confirmDialog(title, body, okLabel = 'OK', danger = false) {
  return dialog({ title, body, actions: [{ label: okLabel, value: true, kind: danger ? 'danger' : 'primary' }] }).then((v) => v === true);
}

function makeCtx() {
  return {
    allVocab: getAllVocab(),
    daily: state.daily,
    dialogues: state.dialogues,
    speaking: state.speaking,
    roleplays: state.roleplays,
    texts: state.texts,
    ward: state.ward,
    progress: state.progress,
    navigate,
    refresh: renderCurrentView,
    applyDisplaySettings,
    toast,
    closeModal,
    openModal,
    dialog,
    confirmDialog,
    // navIds: the list the word was opened from, so the detail view can step Back / Next through it.
    openVocabDetail: (id, navIds = null) => {
      const item = getAllVocab().find(v => v.id === id);
      if (item) openModal(buildVocabDetailModal(item, { ...makeCtx(), navIds }));
    },
    openAddCustomModal: () => openModal(buildAddCustomModal(makeCtx()))
  };
}

// ---- routing: #/view, so the Android back button and reload work ---------------------------
function viewFromHash() {
  const m = /^#\/([a-z]+)/.exec(location.hash || '');
  if (!m) return { view: 'dashboard' };
  if (PRACTICE_TABS.includes(m[1])) return { view: 'practice', tab: m[1] };
  return { view: VIEWS.includes(m[1]) ? m[1] : 'dashboard' };
}

function navigate(view, params = null) {
  if (!VIEWS.includes(view) && !PRACTICE_TABS.includes(view)) view = 'dashboard';
  pendingParams = params;
  const target = `#/${view}`;
  if (location.hash === target) route();
  else location.hash = target; // hashchange → route()
}

function route() {
  const { view, tab } = viewFromHash();
  const prev = state.view;
  if (tab) state.practiceTab = tab;
  if (prev === 'practice' && (view !== 'practice' || (tab && tab !== state.lastPracticeTab))) cleanupPractice();
  if (prev === 'daily' && view !== 'daily') cleanupDaily();
  if (prev === 'train' && view !== 'train') leaveTrain();
  closeModal();
  state.view = view;
  state.lastPracticeTab = state.practiceTab;
  if (view === 'train' && prev !== 'train') enterTrain();
  if (view === 'train' && pendingParams) setTrainParams(pendingParams);
  pendingParams = null;
  document.querySelectorAll('[data-view]').forEach(btn => {
    const on = btn.dataset.view === view;
    btn.classList.toggle('active', on);
    if (on) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
  });
  if (!state.ready) return;
  renderCurrentView();
  window.scrollTo(0, 0);
  const main = document.getElementById('main-content');
  if (main) main.focus({ preventScroll: true });
}

// The Daily batches were re-ordered (new `layout` in data/daily.json), or an older backup was merged in:
// turn the batches handed out under the old order into "Batch N (old order)" sets before showing anything.
let migrating = false;
let migrateFailed = false;
function maybeMigrateDaily() {
  if (migrating || migrateFailed || !needsDailyMigration(state.progress, state.daily)) return false;
  migrating = true;
  const layouts = legacyLayoutsNeeded(state.progress, state.daily);
  Promise.all(layouts.map((l) => fetchJSON(`./data/daily-legacy-${l}.json`).then((d) => [l, d]).catch(() => [l, null])))
    .then((pairs) => {
      const moved = migrateDaily(state.progress, state.daily, Object.fromEntries(pairs));
      saveProgress(state.progress);
      if (state.daily && state.daily.fresh_start) toast('Daily list re-sorted from the start: ward words first, then by frequency. Your word progress is kept.');
      else if (moved) toast(`Daily list re-ordered by frequency. Your ${moved} earlier batch${moved === 1 ? '' : 'es'} are kept under Previous days.`);
    })
    .catch((e) => { migrateFailed = true; console.warn('Daily migration failed:', e); })
    .finally(() => { migrating = false; renderCurrentView(); });
  return true;
}

function renderCurrentView() {
  const main = document.getElementById('main-content');
  if (state.ready && maybeMigrateDaily()) {
    main.innerHTML = '<div class="card"><p class="muted" style="margin:0;">Updating your Daily list …</p></div>';
    return;
  }
  const ctx = makeCtx();
  const v = state.view;
  if (v === 'dashboard') renderDashboard(main, ctx);
  else if (v === 'vocab') renderVocab(main, ctx);
  else if (v === 'daily') renderDaily(main, ctx);
  else if (v === 'train') renderTrain(main, ctx);
  else if (v === 'practice') renderPractice(main, ctx, state.practiceTab);
  else if (v === 'settings') renderSettings(main, ctx);
  if (lastSaveFailed()) {
    const warn = document.createElement('div');
    warn.className = 'callout warn';
    warn.innerHTML = '<strong>Progress cannot be saved on this device right now</strong> (private mode or storage blocked). Your session still works, but it will be lost when you close the page. Use Settings → Export to keep a copy.';
    main.prepend(warn);
  }
}

async function fetchJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Failed to load ${path} (HTTP ${res.status})`);
  return res.json();
}

async function loadData() {
  const manifest = await fetchJSON('./data/manifest.json');
  const vocabBatches = await Promise.all(manifest.vocab_files.map(fetchJSON));
  state.baseVocab = vocabBatches.flat();
  const dlgBatches = await Promise.all(manifest.dialogues_files.map(fetchJSON));
  state.dialogues = dlgBatches.flat();
  state.speaking = await fetchJSON(manifest.speaking_file);
  state.roleplays = await fetchJSON(manifest.roleplays_file);
  // Listening / Reading / Writing texts are optional, like the Daily list.
  if (manifest.texts_file) {
    try { state.texts = await fetchJSON(manifest.texts_file); } catch (e) { console.warn('Texts not loaded:', e); }
  }
  // Ward German (abbreviations, grammar, register) is optional too.
  if (manifest.ward_file) {
    try { state.ward = await fetchJSON(manifest.ward_file); } catch (e) { console.warn('Ward German not loaded:', e); }
  }
  // The Daily 30 list is optional: a missing or broken file must not stop the rest of the app.
  if (manifest.daily_file) {
    try { state.daily = await fetchJSON(manifest.daily_file); } catch (e) { console.warn('Daily list not loaded:', e); }
  }
}

async function init() {
  applyDisplaySettings();
  if (darkQuery) darkQuery.addEventListener?.('change', applyDisplaySettings);

  document.getElementById('btn-toggle-my').onclick = () => {
    state.progress.settings.showBurmese = !state.progress.settings.showBurmese;
    saveProgress(state.progress);
    applyDisplaySettings();
    if (state.view === 'settings') renderCurrentView();
  };
  document.getElementById('btn-toggle-theme').onclick = () => {
    state.progress.settings.theme = effectiveTheme() === 'dark' ? 'light' : 'dark';
    saveProgress(state.progress);
    applyDisplaySettings();
    if (state.view === 'settings') renderCurrentView();
  };
  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.onclick = () => navigate(btn.dataset.view);
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('keydown', (e) => {
    const modalOpen = !document.getElementById('modal-root').classList.contains('hidden');
    if (e.key === 'Escape' && modalOpen) {
      const card = document.querySelector('#modal-root .modal-card');
      if (card && card._cancel) card._cancel(); else closeModal();
    } else if (modalOpen && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      // Word detail: arrow keys step Back / Next (not while typing a note).
      const card = document.querySelector('#modal-root .modal-card');
      if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target && e.target.tagName) || '')) return;
      const step = card && (e.key === 'ArrowLeft' ? card._prev : card._next);
      if (step) step();
    }
  });

  try {
    await loadData();
    state.ready = true;
    route();
  } catch (err) {
    document.getElementById('main-content').innerHTML = `
      <div class="card">
        <h3>Could not load app data</h3>
        <p class="muted">${esc(err.message)}</p>
        <p class="small muted">If you open the files directly from your computer, serve the folder through a local web server (for example <code>python3 -m http.server</code>) or use GitHub Pages: browsers block ES modules and JSON requests over <code>file://</code>.</p>
      </div>`;
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
