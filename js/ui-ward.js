// Practice → Ward German: abbreviations, grammar for work, patient / team / documentation register,
// and numbers on the ward (vital signs by ear). Data: data/ward.json. Logic: js/ward.js.
import { esc, saveProgress, recordActivity } from './store.js';
import { shuffle } from './text.js';
import { speakGerman, speechSynthesisAvailable, stopSpeaking } from './speech.js';
import { VITAL_KINDS, makeVital, gradeNumbers, recordWard, recordAbbr, abbrOrder } from './ward.js';
import { makeQuery, textMatches } from './search.js';

const W = {
  sub: 'abbr', abbrQ: '', abbrGroup: '', abbrCards: null, abbrIdx: 0, abbrShown: false, abbrRound: [0, 0],
  grId: null, grAnswers: {}, grOrder: {},
  rgQuiz: null, rgPick: null,
  numKind: 'mix', numItem: null, numResult: null, numSession: [0, 0]
};
const SUBS = [['abbr', 'Abkürzungen'], ['grammar', 'Grammar for work'], ['register', 'Patient · Team · Doku'], ['numbers', 'Numbers by ear']];

export function cleanupWard() { stopSpeaking(); }

export function renderWard(container, ctx) {
  const ward = ctx.ward || {};
  container.innerHTML = `
    <div class="section-head"><div><h2>Ward German</h2>
      <p class="muted small" style="margin:0.15rem 0 0;">Short tools for the job: abbreviations from charts, the grammar that nursing notes and polite requests need, how one fact sounds to a patient, to the team and in the documentation, and numbers you hear at handover.</p></div></div>
    <div class="tabs" role="tablist" aria-label="Ward German">
      ${SUBS.map(([k, l]) => `<button class="tab-btn ${W.sub === k ? 'active' : ''}" role="tab" aria-selected="${W.sub === k}" data-wsub="${k}">${esc(l)}</button>`).join('')}
    </div>
    <div id="ward-body"></div>
    <p class="small muted" style="margin-top:0.8rem;">${esc(ward.note || '')}</p>`;
  container.querySelectorAll('[data-wsub]').forEach((b) => { b.onclick = () => { stopSpeaking(); W.sub = b.dataset.wsub; renderWard(container, ctx); }; });
  const body = container.querySelector('#ward-body');
  const rerender = () => renderWard(container, ctx);
  if (W.sub === 'grammar') renderGrammar(body, ctx, ward.grammar || [], rerender);
  else if (W.sub === 'register') renderRegister(body, ctx, ward.registers || [], rerender);
  else if (W.sub === 'numbers') renderNumbers(body, ctx, rerender);
  else renderAbbr(body, ctx, ward.abbreviations || [], rerender);
}

// ---- Abbreviations ----
function renderAbbr(body, ctx, list, rerender) {
  if (W.abbrCards) return renderAbbrCards(body, ctx, rerender);
  const groups = [...new Set(list.map((a) => a.group))];
  const q = makeQuery(W.abbrQ);
  const shown = list.filter((a) => (!W.abbrGroup || a.group === W.abbrGroup) &&
    textMatches(q, [a.abbr, a.de, a.en]));
  const rec = ctx.progress.ward || {};
  body.innerHTML = `
    <div class="filters-bar">
      <input id="ab-q" class="grow" type="search" placeholder="Search: i.v., Blutdruck, catheter …" value="${esc(W.abbrQ)}" aria-label="Search abbreviations" />
      <select id="ab-g" aria-label="Group"><option value="">All groups (${list.length})</option>${groups.map((g) => `<option ${g === W.abbrGroup ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>
      <button class="btn btn-primary" id="ab-cards" ${shown.length ? '' : 'disabled'}>Flashcards (${shown.length})</button>
    </div>
    <div class="card" style="padding:0.4rem 0.8rem;">
      ${shown.length ? shown.map((a) => {
        const r = rec[a.id];
        const mark = r ? ((r.m || 0) > (r.k || 0) ? ' <span class="badge badge-danger">practise</span>' : ' <span class="badge badge-ok">✓</span>') : '';
        return `<div style="display:flex;gap:0.8rem;padding:0.45rem 0;border-bottom:1px solid var(--border);">
          <strong style="min-width:5.5rem;font-family:ui-monospace,monospace;">${esc(a.abbr)}</strong>
          <div style="flex:1;min-width:0;"><span lang="de">${esc(a.de)}</span>${mark}
            <div class="small muted">${esc(a.en)}</div><div class="small my-text">${esc(a.my)}</div></div>
          <button class="btn btn-sm btn-ghost ab-say" data-de="${esc(a.de)}" aria-label="Listen">🔊</button></div>`;
      }).join('') : '<p class="muted">Nothing found.</p>'}
    </div>`;
  const qi = body.querySelector('#ab-q');
  qi.oninput = () => { W.abbrQ = qi.value; const pos = qi.selectionStart; rerender(); const n = document.getElementById('ab-q'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
  body.querySelector('#ab-g').onchange = (e) => { W.abbrGroup = e.target.value; rerender(); };
  body.querySelector('#ab-cards').onclick = () => { W.abbrCards = abbrOrder(shown, ctx.progress).slice(0, 20); W.abbrIdx = 0; W.abbrShown = false; W.abbrRound = [0, 0]; rerender(); };
  body.querySelectorAll('.ab-say').forEach((b) => { b.onclick = () => speakGerman(b.dataset.de); });
}

function renderAbbrCards(body, ctx, rerender) {
  const cards = W.abbrCards;
  if (W.abbrIdx >= cards.length) {
    body.innerHTML = `<div class="card"><h3>Round done</h3><p>You knew <strong>${W.abbrRound[0]}</strong> of ${W.abbrRound[1]}. The ones you did not know come first next time.</p>
      <button class="btn btn-primary" id="ab-again">Another round</button> <button class="btn" id="ab-back">Back to the list</button></div>`;
    body.querySelector('#ab-again').onclick = () => { W.abbrCards = abbrOrder(cards, ctx.progress); W.abbrIdx = 0; W.abbrShown = false; W.abbrRound = [0, 0]; rerender(); };
    body.querySelector('#ab-back').onclick = () => { W.abbrCards = null; rerender(); };
    return;
  }
  const a = cards[W.abbrIdx];
  body.innerHTML = `<div class="card" style="text-align:center;">
      <div class="small muted">${W.abbrIdx + 1} / ${cards.length} · ${esc(a.group)}</div>
      <div style="font-size:2rem;font-weight:700;margin:0.8rem 0;font-family:ui-monospace,monospace;">${esc(a.abbr)}</div>
      ${W.abbrShown ? `<div lang="de" style="font-size:1.1rem;">${esc(a.de)}</div><div class="small muted">${esc(a.en)}</div><div class="small my-text">${esc(a.my)}</div>
        <div style="margin-top:0.9rem;display:flex;gap:0.5rem;justify-content:center;flex-wrap:wrap;">
          <button class="btn btn-danger" id="ab-no">Not yet</button><button class="btn btn-primary" id="ab-yes">I knew it</button></div>`
      : `<p class="small muted">Say the full German term, then reveal.</p><button class="btn btn-primary" id="ab-show">Show</button>`}
      <div style="margin-top:0.8rem;"><button class="btn btn-sm btn-ghost" id="ab-stop">End round</button></div></div>`;
  const on = (s, f) => { const el = body.querySelector(s); if (el) el.onclick = f; };
  on('#ab-show', () => { W.abbrShown = true; speakGerman(a.de); rerender(); });
  const answer = (known) => { recordAbbr(ctx.progress, a.id, known); saveProgress(ctx.progress); W.abbrRound[1]++; if (known) W.abbrRound[0]++; W.abbrIdx++; W.abbrShown = false; if (W.abbrIdx >= cards.length) recordActivity(ctx.progress, 1); rerender(); };
  on('#ab-yes', () => answer(true));
  on('#ab-no', () => answer(false));
  on('#ab-stop', () => { W.abbrCards = null; rerender(); });
}

// ---- Grammar for work ----
function renderGrammar(body, ctx, topics, rerender) {
  const rec = ctx.progress.ward || {};
  const g = topics.find((x) => x.id === W.grId);
  if (!g) {
    body.innerHTML = `<p class="small muted">Nine short topics, each with the rule, ward examples and six questions. Not a full grammar course: only what notes, handovers and polite requests need most.</p>
      <div class="grid-2">${topics.map((t) => {
        const r = rec[t.id];
        return `<button class="card gr-open" data-id="${esc(t.id)}" style="text-align:left;cursor:pointer;">
          <div style="display:flex;justify-content:space-between;gap:0.5rem;"><strong>${esc(t.title)}</strong><span class="badge badge-cefr">${esc(t.cefr)}</span></div>
          <div class="small my-text">${esc(t.title_my)}</div>
          <div class="small muted" style="margin-top:0.3rem;">${esc(t.why)}</div>
          ${r && r.best ? `<div class="small" style="margin-top:0.3rem;">Best: ${r.best[0]}/${r.best[1]}</div>` : ''}</button>`;
      }).join('')}</div>`;
    body.querySelectorAll('.gr-open').forEach((b) => { b.onclick = () => { W.grId = b.dataset.id; W.grAnswers = {}; W.grOrder = {}; rerender(); }; });
    return;
  }
  g.drill.forEach((_, i) => { if (!W.grOrder[i]) W.grOrder[i] = shuffle(g.drill[i].options.map((__, k) => k)); });
  const a = W.grAnswers;
  const done = Object.keys(a).length === g.drill.length;
  const right = g.drill.filter((d, i) => a[i] === d.answer).length;
  body.innerHTML = `
    <button class="btn btn-sm btn-ghost" id="gr-back">← All topics</button>
    <div class="card">
      <h3 style="margin-bottom:0.1rem;">${esc(g.title)} <span class="badge badge-cefr">${esc(g.cefr)}</span></h3>
      <div class="small my-text">${esc(g.title_my)}</div>
      <p class="small muted">${esc(g.why)}</p>
      <ul style="margin:0.4rem 0 0.6rem 1.1rem;padding:0;">${g.rule.map((r) => `<li class="small" style="margin-bottom:0.2rem;">${esc(r)}</li>`).join('')}</ul>
      <div class="callout my-text small">${esc(g.rule_my)}</div>
      <h4 style="margin:0.8rem 0 0.4rem;">On the ward</h4>
      ${g.examples.map((e) => `<div style="display:flex;gap:0.5rem;align-items:flex-start;margin-bottom:0.35rem;">
        <button class="btn btn-sm btn-ghost gr-say" data-de="${esc(e.de)}" aria-label="Listen">🔊</button>
        <div><div lang="de">${esc(e.de)}</div><div class="small muted">${esc(e.en)}</div></div></div>`).join('')}
    </div>
    <h4 style="margin:1rem 0 0.4rem;">Practice (${g.drill.length})</h4>
    ${g.drill.map((d, qi) => `<div class="card" style="padding:0.7rem;margin-bottom:0.5rem;">
        <div style="margin-bottom:0.4rem;" lang="de"><strong>${qi + 1}.</strong> ${esc(d.q)}</div>
        <div style="display:flex;flex-direction:column;gap:0.3rem;">
          ${W.grOrder[qi].map((oi) => {
            const answered = a[qi] !== undefined; const chosen = a[qi] === oi;
            const cls = answered && oi === d.answer ? 'btn-primary' : chosen ? 'btn-danger' : '';
            return `<button class="btn btn-sm ${cls} gq" data-q="${qi}" data-o="${oi}" ${answered ? 'disabled' : ''} style="text-align:left;" lang="de">${esc(d.options[oi])}</button>`;
          }).join('')}
        </div>
        ${a[qi] !== undefined ? `<div class="small" style="margin-top:0.35rem;">${a[qi] === d.answer ? '✓' : `✗ Right: <strong lang="de">${esc(d.options[d.answer])}</strong>`} <span class="my-text">${esc(d.explain_my)}</span></div>` : ''}
      </div>`).join('')}
    ${done ? `<div class="callout">Result: ${right} / ${g.drill.length} <button class="btn btn-sm btn-ghost" id="gr-again">Try again</button></div>` : ''}`;
  body.querySelector('#gr-back').onclick = () => { W.grId = null; rerender(); };
  body.querySelectorAll('.gr-say').forEach((b) => { b.onclick = () => speakGerman(b.dataset.de); });
  body.querySelectorAll('.gq').forEach((b) => {
    b.onclick = () => {
      a[+b.dataset.q] = +b.dataset.o;
      if (Object.keys(a).length === g.drill.length) {
        recordWard(ctx.progress, g.id, g.drill.filter((d, i) => a[i] === d.answer).length, g.drill.length);
        recordActivity(ctx.progress, 1);
      }
      const y = window.scrollY; rerender(); window.scrollTo(0, y);
    };
  });
  const again = body.querySelector('#gr-again');
  if (again) again.onclick = () => { W.grAnswers = {}; W.grOrder = {}; rerender(); };
}

// ---- Patient · Team · Documentation ----
const RG_ROWS = [['patient', '👤 To the patient', 'Plain, warm, explains what happens next.'], ['team', '👥 To the team', 'Short and precise, full sentences.'], ['doku', '📝 Documentation', 'Telegram style: facts, measured values, what you did. No feelings, no "komisch".']];

function renderRegister(body, ctx, list, rerender) {
  const quiz = W.rgQuiz && list.find((r) => r.id === W.rgQuiz.id);
  let quizHtml = '';
  if (quiz) {
    const picked = W.rgPick;
    quizHtml = `<div class="card"><h3 style="margin-bottom:0.2rem;">Which sentence goes into the nursing note?</h3>
      <div class="small muted">${esc(quiz.situation)} <span class="my-text">· ${esc(quiz.situation_my)}</span></div>
      <div style="display:flex;flex-direction:column;gap:0.35rem;margin-top:0.5rem;">
      ${W.rgQuiz.order.map((k) => {
        const cls = picked ? (k === 'doku' ? 'btn-primary' : k === picked ? 'btn-danger' : '') : '';
        const tag = picked ? ` <span class="small muted">(${RG_ROWS.find((r) => r[0] === k)[1]})</span>` : '';
        return `<button class="btn btn-sm ${cls} rg-pick" data-k="${k}" ${picked ? 'disabled' : ''} style="text-align:left;" lang="de">${esc(quiz[k])}${tag}</button>`;
      }).join('')}</div>
      ${picked ? `<p class="small" style="margin:0.5rem 0 0;">${picked === 'doku' ? '✓ ' : '✗ '}The note is short, factual and measurable. The patient version explains and reassures; the team version is a full spoken sentence.</p>
        <button class="btn btn-sm btn-primary" id="rg-next" style="margin-top:0.5rem;">Next</button>` : ''}
      <button class="btn btn-sm btn-ghost" id="rg-end" style="margin-top:0.5rem;">End quiz</button></div>`;
  }
  body.innerHTML = `
    <p class="small muted">The same fact said three ways. Read each line aloud. Documentation style is the one learners find hardest: it leaves out the subject and the verb where it can and states what was measured and done.</p>
    ${quiz ? quizHtml : `<button class="btn btn-primary" id="rg-start">Quiz: find the note</button>`}
    ${list.map((r) => `<div class="card" style="margin-top:0.7rem;">
      <h3 style="margin-bottom:0.1rem;">${esc(r.situation)}</h3><div class="small my-text" style="margin-bottom:0.4rem;">${esc(r.situation_my)}</div>
      ${RG_ROWS.map(([k, label]) => `<div style="display:flex;gap:0.5rem;align-items:flex-start;margin-bottom:0.35rem;">
        <button class="btn btn-sm btn-ghost rg-say" data-de="${esc(r[k])}" aria-label="Listen">🔊</button>
        <div><div class="small muted">${label}</div><div lang="de">${esc(r[k])}</div></div></div>`).join('')}
    </div>`).join('')}
    <div class="callout small" style="margin-top:0.7rem;">${RG_ROWS.map(([, l, d]) => `<div><strong>${l}:</strong> ${esc(d)}</div>`).join('')}</div>`;
  const newQuiz = () => { const r = list[Math.floor(Math.random() * list.length)]; W.rgQuiz = { id: r.id, order: shuffle(['patient', 'team', 'doku']) }; W.rgPick = null; };
  const on = (s, f) => { const el = body.querySelector(s); if (el) el.onclick = f; };
  on('#rg-start', () => { newQuiz(); rerender(); });
  on('#rg-next', () => { newQuiz(); rerender(); });
  on('#rg-end', () => { W.rgQuiz = null; rerender(); });
  body.querySelectorAll('.rg-pick').forEach((b) => { b.onclick = () => { W.rgPick = b.dataset.k; if (b.dataset.k === 'doku') recordActivity(ctx.progress, 1); rerender(); }; });
  body.querySelectorAll('.rg-say').forEach((b) => { b.onclick = () => speakGerman(b.dataset.de); });
}

// ---- Numbers by ear ----
function renderNumbers(body, ctx, rerender) {
  const tts = speechSynthesisAvailable();
  if (!W.numItem) W.numItem = makeVital(W.numKind);
  const it = W.numItem; const res = W.numResult;
  const rec = (ctx.progress.ward || {}).nums;
  body.innerHTML = `
    <p class="small muted">The phone's German voice says a value as you would hear it at handover or on the phone. Type the numbers (decimal comma or point both work). Values are realistic vital signs, room numbers and times, never doses.</p>
    ${tts ? '' : '<div class="callout warn small">This browser has no speech output, so this exercise cannot play.</div>'}
    <div class="filters-bar">
      <select id="nm-kind" aria-label="What to hear"><option value="mix">Mixed</option>${VITAL_KINDS.map((k) => `<option value="${k.id}" ${W.numKind === k.id ? 'selected' : ''}>${esc(k.label)}</option>`).join('')}</select>
      <span class="small muted">This session: ${W.numSession[0]} / ${W.numSession[1]}${rec && rec.best ? ` · best 10-round: ${rec.best[0]}/${rec.best[1]}` : ''}</span>
    </div>
    <div class="card">
      <div class="small muted">${esc(it.label)} · ${esc(it.hint)}</div>
      <div style="display:flex;gap:0.5rem;margin:0.6rem 0;flex-wrap:wrap;">
        <button class="btn btn-primary" id="nm-play" ${tts ? '' : 'disabled'}>🔊 Play</button>
        <button class="btn" id="nm-slow" ${tts ? '' : 'disabled'}>🐢 Slower</button>
      </div>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
        <input id="nm-in" class="grow" type="text" inputmode="decimal" autocomplete="off" placeholder="${esc(it.hint)}" ${res ? 'disabled' : ''} aria-label="Numbers you heard" />
        ${res ? '<button class="btn btn-primary" id="nm-next">Next</button>' : '<button class="btn btn-primary" id="nm-check">Check</button>'}
      </div>
      ${res ? `<div class="callout ${res.ok ? 'ok' : 'danger'}" style="margin-top:0.6rem;">${res.ok ? '✓ Correct.' : '✗ Not quite.'}
        <div lang="de" style="margin-top:0.3rem;">${esc(it.say)}</div>
        ${res.ok ? '' : `<div class="small">${res.parts.map((p) => `<span class="badge ${p.ok ? 'badge-ok' : 'badge-danger'}">${String(p.want).replace('.', ',')}${p.ok ? '' : ` (you: ${p.got === undefined ? '–' : String(p.got).replace('.', ',')})`}</span>`).join(' ')}</div>`}</div>` : ''}
    </div>`;
  const input = body.querySelector('#nm-in');
  const play = (rate) => speakGerman(it.say, rate);
  body.querySelector('#nm-kind').onchange = (e) => { W.numKind = e.target.value; W.numItem = makeVital(W.numKind); W.numResult = null; rerender(); };
  body.querySelector('#nm-play').onclick = () => play(ctx.progress.settings.ttsRate || 0.9);
  body.querySelector('#nm-slow').onclick = () => play(0.6);
  const check = () => {
    if (!input.value.trim()) return;
    W.numResult = gradeNumbers(input.value, it.expect);
    W.numSession[1]++; if (W.numResult.ok) W.numSession[0]++;
    if (W.numSession[1] % 10 === 0) { recordWard(ctx.progress, 'nums', W.numSession[0], W.numSession[1]); recordActivity(ctx.progress, 1); W.numSession = [0, 0]; }
    rerender();
  };
  const chk = body.querySelector('#nm-check'); if (chk) chk.onclick = check;
  input.onkeydown = (e) => { if (e.key === 'Enter') check(); };
  const nx = body.querySelector('#nm-next');
  if (nx) { nx.onclick = () => { W.numItem = makeVital(W.numKind); W.numResult = null; rerender(); setTimeout(() => { if (tts) speakGerman(W.numItem.say, ctx.progress.settings.ttsRate || 0.9); const n = document.getElementById('nm-in'); if (n) n.focus(); }, 50); }; nx.focus(); }
  else input.focus({ preventScroll: true });
}
