import { loadProgress, saveProgress, esc } from './store.js';
import { renderDashboard } from './ui-dashboard.js';
import { renderVocab, buildVocabDetailModal, buildAddCustomModal } from './ui-vocab.js';
import { renderTrain, setTrainParams } from './ui-train.js';
import { renderDialogues } from './ui-dialogues.js';
import { renderSpeaking, cleanupSpeaking } from './ui-speaking.js';
import { renderRoleplay } from './ui-roleplay.js';

const state = {
  view: 'dashboard',
  baseVocab: [],
  dialogues: [],
  speaking: { discourse: [], repair: [], prompts: [] },
  roleplays: [],
  progress: loadProgress()
};

function getAllVocab() {
  return [...state.baseVocab, ...(state.progress.customVocab || [])];
}

function applyDisplaySettings() {
  document.documentElement.setAttribute('data-theme', state.progress.settings.theme === 'dark' ? 'dark' : 'light');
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
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

function openModal(node) {
  const root = document.getElementById('modal-root');
  root.innerHTML = '';
  root.appendChild(node);
  root.classList.remove('hidden');
  root.onclick = (e) => { if (e.target === root) closeModal(); };
}
function closeModal() {
  const root = document.getElementById('modal-root');
  root.classList.add('hidden');
  root.innerHTML = '';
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
    toast,
    closeModal,
    openVocabDetail: (id) => {
      const item = getAllVocab().find(v => v.id === id);
      if (item) openModal(buildVocabDetailModal(item, makeCtx()));
    },
    openAddCustomModal: () => openModal(buildAddCustomModal(makeCtx()))
  };
}

function navigate(view, params = null) {
  if (state.view === 'speaking' && view !== 'speaking') cleanupSpeaking();
  state.view = view;
  if (view === 'train' && params) setTrainParams(params);
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderCurrentView() {
  const main = document.getElementById('main-content');
  const ctx = makeCtx();
  if (state.view === 'dashboard') renderDashboard(main, ctx);
  else if (state.view === 'vocab') renderVocab(main, ctx);
  else if (state.view === 'train') renderTrain(main, ctx);
  else if (state.view === 'dialogues') renderDialogues(main, ctx);
  else if (state.view === 'speaking') renderSpeaking(main, ctx);
  else if (state.view === 'roleplay') renderRoleplay(main, ctx);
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

  document.getElementById('btn-toggle-my').onclick = () => {
    state.progress.settings.showBurmese = !state.progress.settings.showBurmese;
    saveProgress(state.progress);
    applyDisplaySettings();
  };
  document.getElementById('btn-toggle-theme').onclick = () => {
    state.progress.settings.theme = state.progress.settings.theme === 'dark' ? 'light' : 'dark';
    saveProgress(state.progress);
    applyDisplaySettings();
  };
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.onclick = () => navigate(btn.dataset.view);
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  try {
    await loadData();
    renderCurrentView();
  } catch (err) {
    document.getElementById('main-content').innerHTML = `
      <div class="card">
        <h3>Could not load app data</h3>
        <p class="muted">${esc(err.message)}</p>
        <p class="small muted">If opening locally from your computer, serve the folder via a local HTTP server (e.g., <code>python3 -m http.server</code>) or deploy to GitHub Pages, because browsers block ES module &amp; JSON fetches over <code>file://</code>.</p>
      </div>
    `;
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
