// Daily 30: today's batch of words, plus every earlier batch for review.
// Two ways to look at any list of words: a compact list, or one flashcard at a time with Back / Next.
import { esc, saveProgress, todayKey } from './store.js';
import { headword, headwordHtml, formsLineHtml } from './text.js';
import { computeCardStatus } from './srs.js';
import { speakGerman, stopSpeaking } from './speech.js';
import { resolveBatches, addBatch, removeLastBatch, peekNext, todayBatches, studiedBatches, levelPool, addLevelSet, removeSet, setsOn, studiedSets, setWords, setLabel, SET_TYPES, SET_DOMAINS } from './daily.js';

const D = { tab: 'today', selected: 'all', todaySel: null, pref: { level: 'B1', type: 'all', domain: 'all', size: 30 }, pos: 0, revealed: false, card: false, key: '' };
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
  const batches = resolveBatches(ctx.daily, allVocab, progress);
  const next = peekNext(progress, batches.length);          // looking only: a batch is handed out when an Add button is pressed
  const size = (ctx.daily && ctx.daily.batch_size) || 30;
  const mine = todayBatches(progress, today).filter((i) => batches[i]);
  const mySets = setsOn(progress, today);
  const studied = studiedBatches(progress, today);
  const oldSets = studiedSets(progress, today);
  const hasPrevious = studied.length + oldSets.length > 0;
  if (D.tab === 'studied' && !hasPrevious) D.tab = 'today';
  cleanupDaily();

  // Everything handed out today, batches first, then level sets: [{key, label, words, set?}]
  const levelSeen = {};
  const items = [
    ...mine.map((i) => ({ key: 'b' + i, label: `Batch ${i + 1}`, words: batches[i].words, batch: i })),
    ...mySets.map((st) => { const base = setLabel(st); levelSeen[base] = (levelSeen[base] || 0) + 1; return { key: 's' + st.id, label: base + (levelSeen[base] > 1 ? ' ' + levelSeen[base] : ''), words: setWords(st, allVocab), set: st }; })
  ];

  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Daily ${size}</h2>
        <p class="muted small" style="margin:0.15rem 0 0;">Add a new set of ${size} words whenever you are ready, as many as you like. Earlier days stay under “Previous days”.</p>
      </div>
    </div>
    <div class="tabs" role="tablist">
      <button class="tab-btn ${D.tab === 'today' ? 'active' : ''}" data-dtab="today">Today</button>
      <button class="tab-btn ${D.tab === 'studied' ? 'active' : ''}" data-dtab="studied" ${hasPrevious ? '' : 'disabled'}>Previous days (${studied.length + oldSets.length})</button>
    </div>
    <div id="dl-body"></div>`;
  container.querySelectorAll('[data-dtab]').forEach((b) => {
    b.onclick = () => { D.tab = b.dataset.dtab; renderDaily(container, ctx); };
  });
  const body = container.querySelector('#dl-body');

  if (D.tab === 'today') {
    const rerender = () => { renderDaily(container, ctx); window.scrollTo(0, 0); };
    const add = () => {
      const got = addBatch(progress, batches.length, today);
      if (got.state === 'new') {
        saveProgress(progress);
        D.todaySel = 'b' + got.index;
        ctx.toast(`Batch ${got.index + 1} added (${batches[got.index].words.length} words)`);
      }
      rerender();
    };
    // Extra sets picked by level / word type / domain: words not had yet (also from batches still to come); resolveBatches leaves them out of their batch later.
    const addByLevel = () => {
      const P = D.pref;
      const wrap = document.createElement('div');
      wrap.className = 'modal-card modal-small';
      const group = (id, title, opts) => `<div class="opt-group"><div class="opt-title">${title}</div><div class="opt-chips" data-g="${id}">${opts.map(([v, l]) => `<button type="button" class="seg-chip" data-v="${esc(String(v))}">${esc(l)}</button>`).join('')}</div></div>`;
      wrap.innerHTML = `
        <div class="modal-head"><h3 style="margin:0">Add words by level</h3><button class="btn btn-sm modal-close" id="lv-x" aria-label="Close">✕</button></div>
        <p class="small muted" style="margin:0 0 0.6rem;">Picks the most useful words you have <strong>not had yet</strong>, also from batches that are still to come. Those words are then left out of their batch, so nothing comes up twice.</p>
        ${group('level', 'Level', [['B1', 'B1'], ['B2', 'B2'], ['C1', 'C1'], ['all', 'Any']])}
        ${group('type', 'Word type', SET_TYPES)}
        ${group('domain', 'Topic area', SET_DOMAINS)}
        ${group('size', 'How many', [[10, '10'], [20, '20'], [size, String(size)]])}
        <p class="small" id="lv-info" style="margin:0.4rem 0 0.8rem;"></p>
        <div class="dialog-actions"><button class="btn btn-primary" id="lv-add">Add</button><button class="btn btn-ghost" id="lv-cancel">Cancel</button></div>`;
      const refresh = () => {
        wrap.querySelectorAll('[data-g]').forEach((g) => g.querySelectorAll('[data-v]').forEach((b) => {
          const on = String(P[g.dataset.g]) === b.dataset.v;
          b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on));
        }));
        const n = levelPool(allVocab, ctx.daily, progress, P).length;
        const take = Math.min(n, P.size);
        wrap.querySelector('#lv-info').innerHTML = n ? `<strong>${n}</strong> words available · this adds <strong>${take}</strong>.` : '<span style="color:var(--warn)">No words left for this choice. Try another level or type.</span>';
        wrap.querySelector('#lv-add').disabled = !n;
      };
      wrap.querySelectorAll('[data-g]').forEach((g) => g.querySelectorAll('[data-v]').forEach((b) => {
        b.onclick = () => { P[g.dataset.g] = g.dataset.g === 'size' ? Number(b.dataset.v) : b.dataset.v; refresh(); };
      }));
      wrap.querySelector('#lv-x').onclick = ctx.closeModal;
      wrap.querySelector('#lv-cancel').onclick = ctx.closeModal;
      wrap.querySelector('#lv-add').onclick = () => {
        const got = addLevelSet(progress, allVocab, ctx.daily, P, P.size, today);
        ctx.closeModal();
        if (got.state === 'new') {
          saveProgress(progress);
          D.todaySel = 's' + got.set.id;
          ctx.toast(`${setLabel(got.set)} added (${got.set.ids.length} words)`);
        }
        rerender();
      };
      wrap._cancel = ctx.closeModal;
      refresh();
      ctx.openModal(wrap);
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
    const removeThisSet = async (item) => {
      const ok = await ctx.confirmDialog(`Remove ${item.label}?`, `Its ${item.words.length} words go back to the pool and can be picked again. Words you already practised from it keep their progress.`, 'Remove', true);
      if (!ok) return;
      removeSet(progress, item.set.id);
      saveProgress(progress);
      D.todaySel = null;
      ctx.toast(`${item.label} removed`);
      renderDaily(container, ctx);
    };
    const addLabel = `+ Add next ${size} words`;
    const addInfo = next.state === 'ready' ? `Batch ${next.index + 1} of ${batches.length} is next.` : '';
    const wire = (root) => {
      root.querySelectorAll('[data-act=add]').forEach((el) => { el.onclick = add; });
      root.querySelectorAll('[data-act=level]').forEach((el) => { el.onclick = addByLevel; });
    };

    if (batches.length === 0 && items.length === 0) {
      body.innerHTML = `<div class="card"><h3>No daily words yet</h3><p class="small muted" style="margin:0;">No sets have been added yet. Once they are, you can add a new set of ${size} here.</p></div>`;
    } else if (items.length === 0) {
      body.innerHTML = `<div class="card cta-card">
          <div><h3 style="margin:0;">Ready for ${size} new words?</h3>
          <p class="small muted" style="margin:0.15rem 0 0;">${esc(fmtDate(today))} · ${next.state === 'ready' ? esc(addInfo) + ' Nothing is used up until you press a button.' : `All ${batches.length} batches are done.`}</p></div>
          <div class="cta-actions">
            ${next.state === 'ready' ? '<button class="btn btn-primary" data-act="add">Get today’s words</button>' : ''}
            <button class="btn" data-act="level">Add by level…</button>
          </div>
        </div>`;
      wire(body);
    } else {
      if (D.todaySel !== 'all' && !items.some((it) => it.key === D.todaySel)) D.todaySel = items[items.length - 1].key; // default: the newest
      const sel = D.todaySel;
      const cur = items.find((it) => it.key === sel);
      const words = sel === 'all' ? items.flatMap((it) => it.words) : cur.words;
      const label = sel === 'all' ? `Today’s words (${items.length} sets)` : cur.label;
      const total = items.reduce((n, it) => n + it.words.length, 0);
      body.innerHTML = `
        <div class="card cta-card" style="margin-bottom:0.9rem;">
          <div><h3 style="margin:0;">Today · ${items.length} ${items.length === 1 ? 'set' : 'sets'}</h3>
          <p class="small muted" style="margin:0.15rem 0 0;">${esc(fmtDate(today))} · ${total} words${next.state === 'ready' ? ' · ' + esc(addInfo) : ''}</p></div>
          <div class="cta-actions">
            ${next.state === 'ready' ? `<button class="btn btn-primary" data-act="add">${addLabel}</button>` : '<span class="badge badge-ok">All batches used</span>'}
            <button class="btn" data-act="level">Add by level…</button>
            ${mine.length ? '<button class="btn btn-sm btn-ghost" id="dl-undo">Undo last batch</button>' : ''}
            ${cur && cur.set ? '<button class="btn btn-sm btn-ghost" id="dl-rmset">Remove this set</button>' : ''}
          </div>
        </div>
        ${items.length > 1 ? `<div class="chip-row" role="group" aria-label="Today’s sets">
          ${items.map((it) => `<button class="seg-chip ${sel === it.key ? 'active' : ''}" data-sel="${esc(it.key)}">${esc(it.label)}</button>`).join('')}
          <button class="seg-chip ${sel === 'all' ? 'active' : ''}" data-sel="all">All</button></div>` : ''}
        <div id="dl-words-host"></div>
        <div class="dl-bottom-add">
          ${next.state === 'ready' ? `<button class="btn btn-primary" data-act="add">${addLabel}</button>` : ''}
          <button class="btn" data-act="level">Add by level…</button>
        </div>
        ${next.state === 'ready' ? `<button class="fab-add" id="dl-fab" data-act="add" aria-label="${esc(addLabel)}">+ ${size} words</button>` : ''}`;
      body.querySelectorAll('[data-sel]').forEach((b) => { b.onclick = () => { D.todaySel = b.dataset.sel; renderDaily(container, ctx); }; });
      const u = body.querySelector('#dl-undo'); if (u) u.onclick = undo;
      const rs = body.querySelector('#dl-rmset'); if (rs) rs.onclick = () => removeThisSet(cur);
      wire(body);
      const host = body.querySelector('#dl-words-host');
      host.dataset.label = label;
      renderWords(host, words, ctx, 'today:' + sel, () => {
        // flashcard mode hides the floating Add button and the bottom buttons, list mode shows them again
        const fab = body.querySelector('#dl-fab'); if (fab) fab.classList.toggle('hidden', D.card);
        const bot = body.querySelector('.dl-bottom-add'); if (bot) bot.classList.toggle('hidden', D.card);
      });
    }
  } else {
    // previous days: numbered batches and level sets, each as one option
    const options = [
      ...studied.map((st) => ({ value: String(st.index), date: st.date, label: `Batch ${st.index + 1}`, words: batches[st.index] ? batches[st.index].words : [] })),
      ...oldSets.map((st) => ({ value: 's:' + st.id, date: st.date, label: setLabel(st), words: setWords(st, allVocab) }))
    ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    if (D.selected !== 'all' && !options.some((o) => o.value === String(D.selected))) D.selected = 'all';
    const allWords = options.flatMap((o) => o.words);
    body.innerHTML = `
      <div class="filters-bar">
        <select id="dl-sel" class="grow" aria-label="Choose set">
          <option value="all" ${D.selected === 'all' ? 'selected' : ''}>All previous words (${allWords.length})</option>
          ${options.map((o) => `<option value="${esc(o.value)}" ${String(D.selected) === o.value ? 'selected' : ''}>${esc(o.label)} · ${esc(fmtDate(o.date))} (${o.words.length})</option>`).join('')}
        </select>
      </div>
      <div id="dl-words-host"></div>`;
    body.querySelector('#dl-sel').onchange = (e) => { D.selected = e.target.value; renderDaily(container, ctx); };
    const chosen = options.find((o) => o.value === String(D.selected));
    const words = chosen ? chosen.words : allWords;
    const host = body.querySelector('#dl-words-host');
    host.dataset.label = chosen ? chosen.label : 'All previous daily words';
    renderWords(host, words, ctx, 'studied:' + D.selected);
  }
}
