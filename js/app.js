import { loadProgress, saveProgress, esc, lastSaveFailed } from './store.js';
import { renderDashboard } from './ui-dashboard.js';
import { renderVocab, buildVocabDetailModal, buildAddCustomModal } from './ui-vocab.js';
import { renderTrain, setTrainParams, leaveTrain, enterTrain } from './ui-train.js';
import { renderDialogues } from './ui-dialogues.js';
import { renderSpeaking, cleanupSpeaking } from './ui-speaking.js';
import { renderRoleplay } from './ui-roleplay.js';
import { renderSettings } from './ui-settings.js';

const VIEWS = ['dashboard', 'vocab', 'train', 'dialogues', 'speaking', 'roleplay', 'settings'];

const state = {
  view: 'dashboard',
  baseVocab: [],
  dialogues: [],
  speaking: { discourse: [], repair: [], prompts: [] },
  roleplays: [],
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
  lastFocus = document.activeElement;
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
    dialogues: state.dialogues,
    speaking: state.speaking,
    roleplays: state.roleplays,
    progress: state.progress,
    navigate,
    refresh: renderCurrentView,
    applyDisplaySettings,
    toast,
    closeModal,
    openModal,
    dialog,
    confirmDialog,
    openVocabDetail: (id) => {
      const item = getAllVocab().find(v => v.id === id);
      if (item) openModal(buildVocabDetailModal(item, makeCtx()));
    },
    openAddCustomModal: () => openModal(buildAddCustomModal(makeCtx()))
  };
}

// ---- routing: #/view, so the Android back button and reload work ---------------------------
function viewFromHash() {
  const m = /^#\/([a-z]+)/.exec(location.hash || '');
  return m && VIEWS.includes(m[1]) ? m[1] : 'dashboard';
}

function navigate(view, params = null) {
  if (!VIEWS.includes(view)) view = 'dashboard';
  pendingParams = params;
  const target = `#/${view}`;
  if (location.hash === target) route();
  else location.hash = target; // hashchange → route()
}

function route() {
  const view = viewFromHash();
  const prev = state.view;
  if (prev === 'speaking' && view !== 'speaking') cleanupSpeaking();
  if (prev === 'train' && view !== 'train') leaveTrain();
  closeModal();
  state.view = view;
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

function renderCurrentView() {
  const main = document.getElementById('main-content');
  const ctx = makeCtx();
  const v = state.view;
  if (v === 'dashboard') renderDashboard(main, ctx);
  else if (v === 'vocab') renderVocab(main, ctx);
  else if (v === 'train') renderTrain(main, ctx);
  else if (v === 'dialogues') renderDialogues(main, ctx);
  else if (v === 'speaking') renderSpeaking(main, ctx);
  else if (v === 'roleplay') renderRoleplay(main, ctx);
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
    if (e.key === 'Escape' && !document.getElementById('modal-root').classList.contains('hidden')) {
      const card = document.querySelector('#modal-root .modal-card');
      if (card && card._cancel) card._cancel(); else closeModal();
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
