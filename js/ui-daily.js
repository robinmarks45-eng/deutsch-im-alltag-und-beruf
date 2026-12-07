// Daily 30: today's batch of words, plus every earlier batch for review.
// Two ways to look at any list of words: a compact list, or one flashcard at a time with Back / Next.
import { esc, saveProgress, todayKey } from './store.js';
import { headword, headwordHtml, formsLineHtml } from './text.js';
import { computeCardStatus } from './srs.js';
import { speakGerman, stopSpeaking } from './speech.js';
import { resolveBatches, ensureToday, peekToday, studiedBatches } from './daily.js';

const D = { tab: 'today', selected: 'all', pos: 0, revealed: false, card: false, key: '' };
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
function renderWords(host, words, ctx, listKey) {
  const { progress } = ctx;
  if (D.key !== listKey) { D.key = listKey; D.pos = 0; D.revealed = false; D.card = false; } // a new list always opens as a list
  if (D.pos > words.length - 1) D.pos = Math.max(0, words.length - 1);
  const mode = D.card && words.length ? 'card' : 'list';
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

  const setCard = (on) => { D.card = on; D.pos = 0; D.revealed = false; stopSpeaking(); renderWords(host, words, ctx, listKey); };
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
    const go = (n) => { D.pos = Math.min(Math.max(n, 0), words.length - 1); D.revealed = false; stopSpeaking(); renderWords(host, words, ctx, listKey); };
    const flip = () => { D.revealed = !D.revealed; renderWords(host, words, ctx, listKey); };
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
  const res = peekToday(progress, batches.length, today);   // looking only: a batch is handed out when the button is pressed
  const studied = studiedBatches(progress, today);
  const size = (ctx.daily && ctx.daily.batch_size) || 30;
  if (D.tab === 'studied' && studied.length === 0) D.tab = 'today';
  cleanupDaily();

  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Daily ${size}</h2>
        <p class="muted small" style="margin:0.15rem 0 0;">Press the button once a day to get a new set of ${size} words. Earlier sets stay under “Previous days” for review.</p>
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
    if (res.state === 'empty') {
      body.innerHTML = `<div class="card"><h3>No daily words yet</h3><p class="small muted" style="margin:0;">Today’s words have not been chosen yet. Once they are added, you can get a new set of ${size} here once a day.</p></div>`;
    } else if (res.state === 'finished') {
      body.innerHTML = `<div class="callout ok"><strong>All ${batches.length} batches are done.</strong> Open the “Previous days” tab to review any of them. New batches appear here when they are added.</div>`;
    } else if (res.state === 'ready') {
      body.innerHTML = `
        <div class="card cta-card">
          <div><h3 style="margin:0;">Ready for today’s ${size} words?</h3>
          <p class="small muted" style="margin:0.15rem 0 0;">${esc(fmtDate(today))} · Batch ${res.index + 1} of ${batches.length}. Nothing is used up until you press the button.</p></div>
          <button class="btn btn-primary" id="dl-get">Get today’s words</button>
        </div>`;
      body.querySelector('#dl-get').onclick = () => {
        const got = ensureToday(progress, batches.length, today);
        if (got.state === 'new') saveProgress(progress);
        renderDaily(container, ctx);
      };
    } else {
      const b = batches[res.index];
      body.innerHTML = `
        <div class="card cta-card" style="margin-bottom:0.9rem;">
          <div><h3 style="margin:0;">Batch ${b.index + 1} <span class="muted small">of ${batches.length}</span></h3>
          <p class="small muted" style="margin:0.15rem 0 0;">${esc(fmtDate(today))} · ${b.words.length} words</p></div>
        </div>
        <div id="dl-words-host"></div>`;
      const host = body.querySelector('#dl-words-host');
      host.dataset.label = `Daily batch ${b.index + 1}`;
      renderWords(host, b.words, ctx, 'today:' + b.index);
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
