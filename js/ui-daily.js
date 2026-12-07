// Daily 30: today's batch of words, plus every earlier batch for review.
// Two ways to look at any list of words: a compact list, or one flashcard at a time with Back / Next.
import { esc, saveProgress, todayKey } from './store.js';
import { headword, headwordHtml, formsLineHtml } from './text.js';
import { computeCardStatus } from './srs.js';
import { speakGerman, stopSpeaking } from './speech.js';
import { resolveBatches, addBatch, removeLastBatch, peekNext, todayBatches, studiedBatches } from './daily.js';

const D = { tab: 'today', selected: 'all', todaySel: null, pos: 0, revealed: false, card: false, key: '' };
let keyHandler = null;

export function cleanupDaily() {
  stopSpeaking();
  if (keyHandler) { document.removeEventListener('keydown', keyHandler); keyHandler = null; }
}

function fmtDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function wordListHtml(words) {
  return `<div class="vocab-list">${words.map((v, i) => `
    <article class="vocab-item" data-i="${i}">
      <div class="vocab-head">
        <div>
          <div class="vocab-de"><span class="muted small">${i + 1}.</span> ${headwordHtml(v)}</div>
          ${formsLineHtml(v)}
          <div class="vocab-en">${esc(v.meaning_en)}</div>
          <div class="vocab-my my-text">${esc(v.meaning_my || '')}</div>
        </div>
        <button class="btn btn-sm btn-ghost speak-btn" data-speak="${esc(headword(v))}" title="Pronounce German" aria-label="Pronounce">🔊</button>
      </div>
    </article>`).join('')}</div>`;
}

function cardHtml(words) {
  const v = words[D.pos];
  const last = words.length - 1;
  return `
    <div class="flashcard daily-card">
      <div class="fc-count small muted">${D.pos + 1} / ${words.length}</div>
      <div class="fc-de">${headwordHtml(v)}
        <button class="btn btn-sm btn-ghost speak-btn" data-speak="${esc(headword(v))}" title="Pronounce German" aria-label="Pronounce">🔊</button>
      </div>
      <div class="fc-gram">${formsLineHtml(v)}</div>
      <div class="fc-back ${D.revealed ? '' : 'hidden'}">
        <div class="fc-en">${esc(v.meaning_en)}</div>
        <div class="my-text muted">${esc(v.meaning_my || '')}</div>
        <div class="dlg-line" style="margin-top:0.8rem;">
          <div class="dlg-head"><strong>${esc(v.example_de)}</strong>
            <button class="btn btn-sm btn-ghost speak-btn" data-speak="${esc(v.example_de)}" title="Pronounce example" aria-label="Pronounce example">🔊</button>
          </div>
          <div class="small">${esc(v.example_en || '')}</div>
          <div class="small muted my-text">${esc(v.example_my || '')}</div>
        </div>
        <button class="btn btn-sm" id="fc-detail">Full details</button>
      </div>
      <div class="fc-nav">
        <button class="btn" id="fc-prev" ${D.pos === 0 ? 'disabled' : ''}>← Back</button>
        <button class="btn btn-primary" id="fc-flip">${D.revealed ? 'Hide meaning' : 'Show meaning'}</button>
        <button class="btn" id="fc-next" ${D.pos === last ? 'disabled' : ''}>Next →</button>
      </div>
    </div>`;
}

/** Draws a list of words as list or flashcards into `host`. */
function renderWords(host, words, ctx, listKey, onMode) {
  const { progress } = ctx;
  if (D.key !== listKey) { D.key = listKey; D.pos = 0; D.revealed = false; D.card = false; } // a new list always opens as a list
  if (D.pos > words.length - 1) D.pos = Math.max(0, words.length - 1);
  const mode = D.card && words.length ? 'card' : 'list';
  if (onMode) onMode();
  const ids = words.map((v) => v.id);

  // How far this set has come in Train (spaced repetition), so the list shows what is still untouched.
  let started = 0, mastered = 0, weak = 0;
  words.forEach((v) => { const st = computeCardStatus(progress, v.id); if (st !== 'new') started++; if (st === 'mastered') mastered++; if (st === 'weak') weak++; });
  host.innerHTML = `
    <div class="words-bar">
      <span class="small muted">${words.length} ${words.length === 1 ? 'word' : 'words'}${words.length ? ` · ${started} practised${weak ? ` · <span style="color:var(--danger)">${weak} weak</span>` : ''} · ${mastered} mastered` : ''}</span>
      ${words.length ? (mode === 'card'
        ? '<button class="btn btn-sm" id="fc-exit">← Back to list</button>'
        : `<div class="words-bar-actions">
             <button class="btn btn-sm" id="fc-start">Flashcards</button>
             <button class="btn btn-sm btn-primary" id="dl-train" title="Type and say these words in Train; this counts towards mastery">Practise these words</button>
           </div>`) : ''}
    </div>
    ${words.length && mode === 'list' ? `<div class="progress-bar" style="margin-bottom:0.75rem;" title="${started} of ${words.length} practised"><div class="progress-fill" style="width:${Math.round((started / words.length) * 100)}%"></div></div>` : ''}
    <div id="dl-words">${words.length === 0 ? '<div class="card">No words in this set.</div>' : mode === 'card' ? cardHtml(words) : wordListHtml(words)}</div>`;

  const setCard = (on) => { D.card = on; D.pos = 0; D.revealed = false; stopSpeaking(); renderWords(host, words, ctx, listKey, onMode); };
  const trainBtn = host.querySelector('#dl-train');
  if (trainBtn) trainBtn.onclick = () => ctx.navigate('train', { ids, label: host.dataset.label || 'Daily words', mode: 'mixed' });
  const startBtn = host.querySelector('#fc-start');
  if (startBtn) startBtn.onclick = () => setCard(true);
  const exitBtn = host.querySelector('#fc-exit');
  if (exitBtn) exitBtn.onclick = () => setCard(false);
  host.querySelectorAll('.speak-btn').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); speakGerman(b.dataset.speak, progress.settings.ttsRate); };
  });

  if (mode === 'list') {
    host.querySelectorAll('.vocab-item').forEach((el) => {
      el.onclick = (e) => { if (!e.target.closest('.speak-btn')) ctx.openVocabDetail(ids[Number(el.dataset.i)], ids); };
    });
  } else if (words.length) {
    const go = (n) => { D.pos = Math.min(Math.max(n, 0), words.length - 1); D.revealed = false; stopSpeaking(); renderWords(host, words, ctx, listKey, onMode); };
    const flip = () => { D.revealed = !D.revealed; renderWords(host, words, ctx, listKey, onMode); };
    host.querySelector('#fc-prev').onclick = () => go(D.pos - 1);
    host.querySelector('#fc-next').onclick = () => go(D.pos + 1);
    host.querySelector('#fc-flip').onclick = flip;
    const det = host.querySelector('#fc-detail');
    if (det) det.onclick = () => ctx.openVocabDetail(ids[D.pos], ids);
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = (e) => {
      if (!document.getElementById('modal-root').classList.contains('hidden')) return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target && e.target.tagName) || '')) return;
      if (e.key === 'ArrowRight') go(D.pos + 1);
      else if (e.key === 'ArrowLeft') go(D.pos - 1);
      else if (e.key === ' ' && !(e.target && e.target.tagName === 'BUTTON')) { e.preventDefault(); flip(); }
    };
    document.addEventListener('keydown', keyHandler);
  }
  if (mode === 'list' && keyHandler) { document.removeEventListener('keydown', keyHandler); keyHandler = null; }
}

export function renderDaily(container, ctx) {
  const { allVocab, progress } = ctx;
  const today = todayKey();
  const batches = resolveBatches(ctx.daily, allVocab);
  const next = peekNext(progress, batches.length);          // looking only: a batch is handed out when an Add button is pressed
  const mine = todayBatches(progress, today).filter((i) => batches[i]);
  const studied = studiedBatches(progress, today);
  const size = (ctx.daily && ctx.daily.batch_size) || 30;
  if (D.tab === 'studied' && studied.length === 0) D.tab = 'today';
  cleanupDaily();

  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Daily ${size}</h2>
        <p class="muted small" style="margin:0.15rem 0 0;">Add a new set of ${size} words whenever you are ready, as many as you like. Earlier days stay under “Previous days”.</p>
      </div>
    </div>
    <div class="tabs" role="tablist">
      <button class="tab-btn ${D.tab === 'today' ? 'active' : ''}" data-dtab="today">Today</button>
      <button class="tab-btn ${D.tab === 'studied' ? 'active' : ''}" data-dtab="studied" ${studied.length ? '' : 'disabled'}>Previous days (${studied.length})</button>
    </div>
    <div id="dl-body"></div>`;
  container.querySelectorAll('[data-dtab]').forEach((b) => {
    b.onclick = () => { D.tab = b.dataset.dtab; renderDaily(container, ctx); };
  });
  const body = container.querySelector('#dl-body');

  if (D.tab === 'today') {
    const add = () => {
      const got = addBatch(progress, batches.length, today);
      if (got.state === 'new') {
        saveProgress(progress);
        D.todaySel = got.index;
        ctx.toast(`Batch ${got.index + 1} added (${batches[got.index].words.length} words)`);
      }
      renderDaily(container, ctx);
      window.scrollTo(0, 0);
    };
    const undo = async () => {
      const last = mine[mine.length - 1];
      const ok = await ctx.confirmDialog(`Remove batch ${last + 1}?`, `Batch ${last + 1} goes back to the waiting list and will be offered again by the Add button. Words you already practised from it keep their progress.`, 'Remove', true);
      if (!ok) return;
      removeLastBatch(progress, today);
      saveProgress(progress);
      D.todaySel = null;
      ctx.toast(`Batch ${last + 1} removed`);
      renderDaily(container, ctx);
    };
    const addLabel = `+ Add next ${size} words`;
    const addInfo = next.state === 'ready' ? `Batch ${next.index + 1} of ${batches.length} is next.` : '';
    if (batches.length === 0) {
      body.innerHTML = `<div class="card"><h3>No daily words yet</h3><p class="small muted" style="margin:0;">No sets have been added yet. Once they are, you can add a new set of ${size} here.</p></div>`;
    } else if (mine.length === 0) {
      body.innerHTML = next.state === 'ready'
        ? `<div class="card cta-card">
             <div><h3 style="margin:0;">Ready for ${size} new words?</h3>
             <p class="small muted" style="margin:0.15rem 0 0;">${esc(fmtDate(today))} · ${esc(addInfo)} Nothing is used up until you press the button.</p></div>
             <button class="btn btn-primary" id="dl-get">Get today’s words</button>
           </div>`
        : `<div class="callout ok"><strong>All ${batches.length} batches are done.</strong> Open “Previous days” to review any of them. New batches appear here when they are added.</div>`;
      const g = body.querySelector('#dl-get'); if (g) g.onclick = add;
    } else {
      if (D.todaySel !== 'all' && !mine.includes(D.todaySel)) D.todaySel = mine[mine.length - 1]; // default: the newest batch
      const sel = D.todaySel;
      const words = sel === 'all' ? mine.flatMap((i) => batches[i].words) : batches[sel].words;
      const label = sel === 'all' ? `Today’s words (${mine.length} batches)` : `Daily batch ${sel + 1}`;
      body.innerHTML = `
        <div class="card cta-card" style="margin-bottom:0.9rem;">
          <div><h3 style="margin:0;">Today · ${mine.length} ${mine.length === 1 ? 'batch' : 'batches'}</h3>
          <p class="small muted" style="margin:0.15rem 0 0;">${esc(fmtDate(today))} · ${mine.reduce((n, i) => n + batches[i].words.length, 0)} words${next.state === 'ready' ? ' · ' + esc(addInfo) : ''}</p></div>
          <div class="cta-actions">
            ${next.state === 'ready' ? `<button class="btn btn-primary" id="dl-add">${addLabel}</button>` : '<span class="badge badge-ok">All batches used</span>'}
            <button class="btn btn-sm btn-ghost" id="dl-undo">Undo last batch</button>
          </div>
        </div>
        ${mine.length > 1 ? `<div class="chip-row" role="group" aria-label="Today’s batches">
          ${mine.map((i) => `<button class="seg-chip ${sel === i ? 'active' : ''}" data-sel="${i}">Batch ${i + 1}</button>`).join('')}
          <button class="seg-chip ${sel === 'all' ? 'active' : ''}" data-sel="all">All</button></div>` : ''}
        <div id="dl-words-host"></div>
        ${next.state === 'ready' ? `<div class="dl-bottom-add"><button class="btn btn-primary" id="dl-add2">${addLabel}</button></div>` : ''}
        ${next.state === 'ready' && !(D.card && D.key === 'today:' + sel) ? `<button class="fab-add" id="dl-fab" aria-label="${esc(addLabel)}">+ ${size} words</button>` : ''}`;
      body.querySelectorAll('[data-sel]').forEach((b) => { b.onclick = () => { D.todaySel = b.dataset.sel === 'all' ? 'all' : Number(b.dataset.sel); renderDaily(container, ctx); }; });
      body.querySelector('#dl-undo').onclick = undo;
      ['#dl-add', '#dl-add2', '#dl-fab'].forEach((q) => { const el = body.querySelector(q); if (el) el.onclick = add; });
      const host = body.querySelector('#dl-words-host');
      host.dataset.label = label;
      renderWords(host, words, ctx, 'today:' + sel, () => {
        // flashcard mode hides the floating Add button, list mode shows it again
        const fab = body.querySelector('#dl-fab');
        if (fab) fab.classList.toggle('hidden', D.card);
        const bot = body.querySelector('.dl-bottom-add'); if (bot) bot.classList.toggle('hidden', D.card);
      });
    }
  } else {
    if (D.selected !== 'all' && !studied.some((s) => String(s.index) === String(D.selected))) D.selected = 'all';
    const allWords = studied.flatMap((s) => (batches[s.index] ? batches[s.index].words : []));
    body.innerHTML = `
      <div class="filters-bar">
        <select id="dl-sel" class="grow" aria-label="Choose batch">
          <option value="all" ${D.selected === 'all' ? 'selected' : ''}>All previous words (${allWords.length})</option>
          ${studied.map((s) => `<option value="${s.index}" ${String(D.selected) === String(s.index) ? 'selected' : ''}>Batch ${s.index + 1} · ${esc(fmtDate(s.date))} (${batches[s.index] ? batches[s.index].words.length : 0})</option>`).join('')}
        </select>
      </div>
      <div id="dl-words-host"></div>`;
    body.querySelector('#dl-sel').onchange = (e) => { D.selected = e.target.value; renderDaily(container, ctx); };
    const words = D.selected === 'all' ? allWords : (batches[Number(D.selected)] ? batches[Number(D.selected)].words : []);
    const host = body.querySelector('#dl-words-host');
    host.dataset.label = D.selected === 'all' ? 'All previous daily words' : `Daily batch ${Number(D.selected) + 1}`;
    renderWords(host, words, ctx, 'studied:' + D.selected);
  }
}
