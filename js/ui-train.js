import { esc, recordActivity, saveProgress, todayKey } from './store.js';
import { computeCardStatus, reviewCard, buildSession, dailyCounts, isProductionMode, pickMixedMode, ratingChoices } from './srs.js';
import { gradeTyped, gradeHeadword, gradeDictation, headword, headwordHtml, formsLineHtml, norm, shuffle } from './text.js';
import { makeCloze } from './cloze.js';
import { speakGerman, stopSpeaking, speechSynthesisAvailable, isSpeechRecognitionSupported, startGermanDictation } from './speech.js';

// ---------------------------------------------------------------------------------------------
// Exercise catalogue
const MODES = {
  mixed:     { label: 'Mixed (recommended)', prod: null, help: 'New words start with a flip card, then each word is tested by typing or speaking, with different exercises over time.' },
  flashcard: { label: 'Flip cards (DE → meaning)', prod: false, help: 'Recognition only. Good for a first look; does not count towards mastery.' },
  recall:    { label: 'Active recall (meaning → DE)', prod: true, help: 'Type the German word or phrase from its meaning.' },
  cloze:     { label: 'Sentence with a gap', prod: true, help: 'Type the missing form in a real sentence.' },
  dictation: { label: 'Dictation (audio → text)', prod: true, help: 'Listen and type the word or the whole sentence. Needs speech output on this device.' },
  speak:     { label: 'Say the phrase (situation → DE)', prod: true, help: 'Phrases only. Say the phrase aloud, reveal it, then rate yourself honestly.' },
  build:     { label: 'Sentence building', prod: false, help: 'Put chunks in the right order. Recognition: does not count towards mastery.' },
  situation: { label: 'Phrase → situation (choice)', prod: false, help: 'Phrases only. Pick the expression that fits the situation. Recognition only.' }
};

const SCOPES = {
  daily:    'Today’s session (due, weak, then new words)',
  weak:     'Weak words only',
  new:      'New words (up to today’s limit)',
  extra:    '5 extra new words',
  medical:  'Practice: surgical nursing',
  work:     'Practice: workplace',
  everyday: 'Practice: everyday',
  all:      'Practice: everything'
};

const T = {
  phase: 'menu',            // 'menu' | 'session' | 'summary'
  mode: 'mixed',
  scope: 'daily',
  singleId: null,
  ids: null,                 // a fixed word set (e.g. a Daily batch) instead of the SRS queue
  idsLabel: '',
  autostart: false,
  s: null                    // session
};

export function setTrainParams(params = {}) {
  if (params.mode) T.mode = params.mode;
  T.ids = null; T.idsLabel = '';
  if (params.scope) { T.scope = params.scope; T.singleId = null; }
  if (params.singleId) { T.singleId = params.singleId; T.scope = 'daily'; }
  if (Array.isArray(params.ids) && params.ids.length) { T.ids = params.ids.slice(); T.idsLabel = params.label || 'Chosen words'; T.singleId = null; }
  T.autostart = !!(params.autostart || params.singleId || T.ids);
  T.phase = 'menu';
  T.s = null;
}

export function leaveTrain() { stopSpeaking(); }
/** Called when the learner comes back to the Train page: a finished session should not reappear. */
export function enterTrain() { if (T.phase === 'summary') { T.phase = 'menu'; T.s = null; } }

function eligible(mode, item, tts) {
  if (mode === 'dictation') return tts;
  if (mode === 'speak' || mode === 'situation') return item.type === 'phrase';
  if (mode === 'build') return (item.example_de || '').split(/\s+/).length >= 3;
  return true;
}

// ---------------------------------------------------------------------------------------------
export function renderTrain(container, ctx) {
  if (T.phase === 'menu' && T.autostart) { T.autostart = false; startSession(ctx); }
  if (T.phase === 'session' && T.s) return renderCard(container, ctx);
  if (T.phase === 'summary' && T.s) return renderSummary(container, ctx);
  return renderMenu(container, ctx);
}

function startSession(ctx) {
  const { allVocab, progress } = ctx;
  const tts = speechSynthesisAvailable();
  const today = progress.dailyLog[todayKey()] || { newSeen: 0 };
  let ids;
  if (T.singleId) ids = allVocab.some((v) => v.id === T.singleId) ? [T.singleId] : [];
  else if (T.ids) {
    // A fixed set: weak and due words first, then words not started yet, then the rest; mastered words last.
    const have = new Set(allVocab.map((v) => v.id));
    const rank = { weak: 0, due: 1, new: 2, learning: 3, mastered: 4 };
    ids = T.ids.filter((id) => have.has(id))
      .map((id, i) => ({ id, i, r: rank[computeCardStatus(progress, id)] ?? 3 }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.id);
  } else {
    ids = buildSession({
      vocab: allVocab, progress, scope: T.scope,
      newLimit: progress.settings.newPerDay, newDoneToday: today.newSeen || 0,
      size: Math.max(5, progress.settings.dailyTarget)
    });
  }
  const byId = new Map(allVocab.map((v) => [v.id, v]));
  let skipped = 0;
  if (T.mode !== 'mixed') {
    const before = ids.length;
    ids = ids.filter((id) => eligible(T.mode, byId.get(id), tts));
    skipped = before - ids.length;
  }
  T.s = { queue: ids, i: 0, done: new Set(), requeues: {}, skipped, stats: { n: 0, good: 0, fresh: 0, prodN: 0, prodOk: 0 }, card: null };
  T.phase = ids.length ? 'session' : 'summary';
  T.s.empty = !ids.length;
}

function renderMenu(container, ctx) {
  const { allVocab, progress, navigate } = ctx;
  const today = progress.dailyLog[todayKey()] || { newSeen: 0 };
  const c = dailyCounts({ vocab: allVocab, progress, newLimit: progress.settings.newPerDay, newDoneToday: today.newSeen || 0 });
  const tts = speechSynthesisAvailable();
  const m = MODES[T.mode];

  container.innerHTML = `
    <div class="section-head"><div><h2>Train</h2>
      <p class="muted small" style="margin:0.15rem 0 0;">A word counts as <strong>mastered</strong> only after you produce it correctly in several spaced reviews. Recognition alone never gets there.</p></div></div>

    <div class="card">
      <div class="stat-row" style="margin-bottom:0.6rem;">
        <div><div class="stat-label">Due</div><div class="stat-val">${c.due}</div></div>
        <div><div class="stat-label">Weak</div><div class="stat-val" style="color:var(--warn)">${c.weak}</div></div>
        <div><div class="stat-label">New today</div><div class="stat-val">${c.newAvailable}</div></div>
      </div>
      <div class="form-row"><label for="tr-scope">What to practise</label>
        <select id="tr-scope">${Object.entries(SCOPES).map(([k, l]) => `<option value="${k}" ${T.scope === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      <div class="form-row"><label for="tr-mode">Exercise type</label>
        <select id="tr-mode">${Object.entries(MODES).map(([k, v]) => `<option value="${k}" ${T.mode === k ? 'selected' : ''} ${k === 'dictation' && !tts ? 'disabled' : ''}>${esc(v.label)}${v.prod === true ? ' · production' : v.prod === false ? ' · recognition' : ''}</option>`).join('')}</select></div>
      <p class="small muted" id="mode-help" style="margin:0 0 0.8rem;">${esc(m.help)}</p>
      ${!tts ? '<div class="callout warn small">Speech output is not available in this browser, so audio exercises are switched off.</div>' : ''}
      <button class="btn btn-primary" id="tr-start">Start session</button>
    </div>

    <div class="card">
      <h3>Other practice</h3>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
        <button class="btn" data-go="dialogues">Dialogues</button>
        <button class="btn" data-go="speaking">Speaking skills</button>
        <button class="btn" data-go="roleplay">Roleplay</button>
      </div>
    </div>`;

  container.querySelector('#tr-scope').onchange = (e) => { T.scope = e.target.value; };
  container.querySelector('#tr-mode').onchange = (e) => {
    T.mode = e.target.value;
    container.querySelector('#mode-help').textContent = MODES[T.mode].help;
  };
  container.querySelector('#tr-start').onclick = () => { T.singleId = null; T.ids = null; startSession(ctx); renderTrain(container, ctx); };
  container.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => navigate(b.dataset.go); });
}

// ---------------------------------------------------------------------------------------------
function prepareCard(ctx, item) {
  const { allVocab, progress } = ctx;
  const rec = progress.srs[item.id];
  const tts = speechSynthesisAvailable();
  let mode = T.mode === 'mixed' ? pickMixedMode(rec, item, { tts }) : T.mode;
  if (!eligible(mode, item, tts)) mode = 'recall';
  const card = { id: item.id, mode, result: null, revealed: false, text: '', dictTarget: item.type === 'noun' || item.type === 'adj' ? 'word' : 'sentence' };
  if (mode === 'cloze') card.cloze = makeCloze(item);
  if (mode === 'build') {
    const words = (item.example_de || item.de).split(/\s+/).filter(Boolean);
    const chunks = [];
    for (let i = 0; i < words.length; i += 2) chunks.push(words.slice(i, i + 2).join(' '));
    card.bank = shuffle(chunks.map((text, id) => ({ id, text })));
    if (chunks.length > 1 && card.bank.every((t, k) => t.id === k)) card.bank.reverse();
    card.built = [];
  }
  if (mode === 'situation') {
    let pool = allVocab.filter((v) => v.id !== item.id && v.type === 'phrase');
    if (pool.length < 3) pool = allVocab.filter((v) => v.id !== item.id && v.domain === item.domain);
    card.options = shuffle([item, ...shuffle(pool).slice(0, 3)]);
  }
  return card;
}

function renderCard(container, ctx) {
  const { allVocab, progress, toast, openVocabDetail, navigate } = ctx;
  const S = T.s;
  if (S.i >= S.queue.length) { T.phase = 'summary'; return renderSummary(container, ctx); }
  const item = allVocab.find((v) => v.id === S.queue[S.i]);
  if (!item) { S.i++; return renderCard(container, ctx); }
  if (!S.card || S.card.id !== item.id || S.card.index !== S.i) { S.card = prepareCard(ctx, item); S.card.index = S.i; stopSpeaking(); }
  const card = S.card;
  const mode = card.mode;
  const prod = isProductionMode(mode);
  const hw = headword(item);
  const st = computeCardStatus(progress, item.id);
  const rec = progress.srs[item.id] || { prodReps: 0 };
  const rate = progress.settings.ttsRate;
  const tts = speechSynthesisAvailable();
  const rerender = () => renderCard(container, ctx);

  const finish = (rating) => {
    const wasNew = computeCardStatus(progress, item.id) === 'new';
    const first = !S.done.has(item.id);
    reviewCard(progress, item.id, rating, prod);
    if (first) {
      S.done.add(item.id);
      recordActivity(progress, 1, { isNew: wasNew });
      S.stats.n++;
      if (rating !== 'again') S.stats.good++;
      if (wasNew) S.stats.fresh++;
      if (prod) { S.stats.prodN++; if (rating !== 'again') S.stats.prodOk++; }
    } else saveProgress(progress);
    if (rating === 'again' && (S.requeues[item.id] || 0) < 2) {
      S.requeues[item.id] = (S.requeues[item.id] || 0) + 1;
      S.queue.splice(Math.min(S.queue.length, S.i + 4), 0, item.id);
    }
    S.i++;
    S.card = null;
    stopSpeaking();
    rerender();
  };

  const rateButtons = (result) => `
    <div class="small muted" style="margin-top:0.9rem;">${result ? 'How did it go? The suggested rating comes first.' : 'Rate how well you knew it:'}</div>
    <div class="rate-row">${ratingChoices(result).map(([r, label], k) => `<button class="rate-btn ${r}" data-rate="${r}" ${k === 0 && result ? 'data-first="1"' : ''}>${esc(label)}</button>`).join('')}</div>`;

  const answerBox = () => `
    <div class="callout" style="margin-top:0.8rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
        <strong style="font-size:1.1rem;">${headwordHtml(item)}</strong>
        <button class="btn btn-sm" id="ans-speak" ${tts ? '' : 'disabled'}>🔊 Example</button>
      </div>
      ${formsLineHtml(item)}
      <div>${esc(item.meaning_en)}</div>
      <div class="my-text muted small">${esc(item.meaning_my || '')}</div>
      <div style="margin-top:0.5rem;">${esc(item.example_de)}</div>
      <div class="small muted">${esc(item.example_en)}</div>
      ${(item.collocations || []).length ? `<div class="small" style="margin-top:0.4rem;"><strong>Chunks:</strong> ${item.collocations.slice(0, 4).map((c) => esc(c.phrase || c)).join(' · ')}</div>` : ''}
      ${item.common_mistake ? `<div class="small" style="margin-top:0.35rem;color:var(--warn);"><strong>Watch out:</strong> ${esc(item.common_mistake)}</div>` : ''}
    </div>`;

  const resultBox = () => {
    const r = card.result;
    const cls = r.result === 'exact' ? 'ok' : r.result === 'near' ? 'warn' : 'danger';
    const title = r.result === 'exact' ? 'Correct.' : r.result === 'near' ? 'Almost.' : 'Not quite.';
    return `<div class="callout ${cls}"><strong>${title}</strong> ${esc(r.note || '')}${r.typed !== undefined ? `<br>You wrote: <em>${esc(r.typed || '—')}</em>` : ''}${r.expected ? `<br>Expected: <strong>${esc(r.expected)}</strong>` : ''}${r.extraHtml || ''}</div>`;
  };

  const tag = prod ? '<span class="badge badge-ok">production</span>' : '<span class="badge">recognition</span>';
  const head = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.4rem;">
      <button class="btn btn-sm btn-ghost" id="tr-end">← End session</button>
      <span class="small muted">${T.ids ? esc(T.idsLabel) + ' · ' : ''}${Math.min(S.i + 1, S.queue.length)} / ${S.queue.length}</span>
    </div>
    <div class="progress-bar" style="margin-bottom:0.8rem;"><div class="progress-fill" style="width:${(S.i / S.queue.length) * 100}%"></div></div>
    <div class="badge-row" style="margin:0 0 0.8rem;">
      <span class="badge badge-cefr">${esc(item.cefr)}</span><span class="badge">${esc(item.domain)} · ${esc(item.register || '')}</span>
      <span class="badge">${esc(MODES[mode].label.split(' (')[0])}</span>${tag}<span class="badge">${esc(st)} · produced ${rec.prodReps || 0}/3</span>
      <button class="btn btn-sm btn-ghost" id="tr-inspect">Details</button>
    </div>`;

  let body = '';
  const typedForm = (placeholder, button = 'Check') => `
    <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.6rem;">
      <input id="inp" type="text" class="grow" placeholder="${esc(placeholder)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(card.text)}" ${card.result ? 'disabled' : ''} />
      ${!card.result && mode === 'recall' && isSpeechRecognitionSupported() ? '<button class="btn" id="btn-mic" title="Browser speech-to-text (transcription only)">🎤</button>' : ''}
      ${!card.result ? `<button class="btn btn-primary" id="btn-check">${button}</button>` : ''}
    </div>
    ${!card.result ? '<div style="margin-top:0.5rem;display:flex;gap:0.5rem;"><button class="btn btn-sm btn-ghost" id="btn-hint">Hint</button><button class="btn btn-sm btn-ghost" id="btn-giveup">I don’t know</button></div><div class="small muted" id="hint-out"></div>' : ''}`;

  if (mode === 'flashcard') {
    body = `
      <div style="text-align:center;padding:1rem 0;">
        <div style="font-size:1.6rem;font-weight:700;">${headwordHtml(item)}</div>
        <div style="margin-top:0.6rem;"><button class="btn btn-sm" id="fc-speak" ${tts ? '' : 'disabled'}>🔊 Pronounce</button></div>
        ${!computeCardStatus(progress, item.id) || st === 'new' ? '<div class="small muted" style="margin-top:0.5rem;">New word: read the answer, say the example aloud, then rate.</div>' : ''}
      </div>
      ${card.revealed ? answerBox() + rateButtons(null) : '<div style="text-align:center;"><button class="btn btn-primary" id="btn-reveal">Show meaning and chunks</button></div>'}`;
  } else if (mode === 'recall') {
    body = `
      <div class="small muted">Produce the German ${esc(item.type === 'phrase' ? 'phrase' : item.type === 'noun' ? 'noun (with article)' : item.type === 'verb' ? 'verb (infinitive)' : 'word')}:</div>
      <div style="font-size:1.25rem;font-weight:700;margin-top:0.25rem;">${esc(item.meaning_en)}</div>
      <div class="my-text muted">${esc(item.meaning_my || '')}</div>
      ${typedForm('Type the German…')}
      ${isSpeechRecognitionSupported() && !card.result ? '<div class="small muted" style="margin-top:0.3rem;">The microphone only transcribes. It does not judge pronunciation.</div>' : ''}
      ${card.result ? resultBox() + answerBox() + rateButtons(card.result.result) : ''}`;
  } else if (mode === 'cloze') {
    body = `
      <div class="small muted">Type the missing word or chunk:</div>
      <div style="font-size:1.15rem;font-weight:600;margin:0.5rem 0;">${esc(card.cloze.prompt)}</div>
      <div class="small muted">${esc(item.example_en)}</div><div class="small muted my-text">${esc(item.example_my || '')}</div>
      ${typedForm('Type the missing form…')}
      ${card.result ? resultBox() + answerBox() + rateButtons(card.result.result) : ''}`;
  } else if (mode === 'dictation') {
    const word = card.dictTarget === 'word';
    body = `
      <div class="small muted">Listen and type exactly what you hear.</div>
      <div style="display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;margin:0.7rem 0;">
        <button class="btn btn-primary" id="dict-play">🔊 Play</button>
        <button class="btn" id="dict-slow">🐢 Slow</button>
        <select id="dict-target" aria-label="Dictation target" ${card.result ? 'disabled' : ''}><option value="word" ${word ? 'selected' : ''}>Word / chunk</option><option value="sentence" ${!word ? 'selected' : ''}>Full sentence</option></select>
      </div>
      ${typedForm('Type what you hear…', 'Compare')}
      ${card.result ? resultBox() + answerBox() + rateButtons(card.result.result) : ''}`;
  } else if (mode === 'build') {
    body = `
      <div class="small muted">Put the chunks in the right order:</div>
      <div style="font-weight:600;margin:0.35rem 0;">${esc(item.example_en)}</div><div class="small muted my-text">${esc(item.example_my || '')}</div>
      <div class="chip-target">${card.built.length ? card.built.map((t, i) => `<button class="chip" data-b="${i}" ${card.result ? 'disabled' : ''}>${esc(t.text)}</button>`).join('') : '<span class="small muted">Tap the chunks below…</span>'}</div>
      <div class="chip-bank">${card.bank.map((t, i) => `<button class="chip" data-k="${i}" ${card.result ? 'disabled' : ''}>${esc(t.text)}</button>`).join('')}</div>
      ${card.result ? '' : '<div style="display:flex;gap:0.5rem;"><button class="btn btn-primary" id="btn-check">Check</button><button class="btn" id="btn-reset">Reset</button><button class="btn btn-ghost" id="btn-giveup">I don’t know</button></div>'}
      ${card.result ? resultBox() + answerBox() + rateButtons(card.result.result) : ''}`;
  } else if (mode === 'situation') {
    body = `
      <div class="small muted">${esc(item.topic)} · ${esc(item.register || '')}</div>
      <div style="font-size:1.1rem;font-weight:700;margin:0.4rem 0;">Which expression fits: “${esc(item.function || item.meaning_en)}”?</div>
      <div class="my-text small muted" style="margin-bottom:0.7rem;">${esc(item.meaning_my || '')}</div>
      ${card.options.map((o) => `<button class="choice-btn" data-opt="${esc(o.id)}" ${card.result ? 'disabled' : ''}>${esc(o.de)}</button>`).join('')}
      ${card.result ? resultBox() + answerBox() + rateButtons(card.result.result) : ''}`;
  } else if (mode === 'speak') {
    body = `
      <div class="small muted">Say it aloud, in German:</div>
      <div style="font-size:1.15rem;font-weight:700;margin:0.4rem 0;">${esc(item.function || item.meaning_en)}</div>
      <div class="muted">${esc(item.meaning_en)}</div><div class="my-text muted small">${esc(item.meaning_my || '')}</div>
      ${!card.revealed && isSpeechRecognitionSupported() ? '<div style="margin-top:0.6rem;"><button class="btn btn-sm" id="btn-mic2">🎤 Transcribe me</button> <span class="small muted">Transcript only, no pronunciation score.</span><div id="rec-out" class="small" style="margin-top:0.3rem;"></div></div>' : ''}
      ${card.revealed ? `${answerBox()}${(item.alternatives || []).length ? `<div class="small muted">Also: ${item.alternatives.map(esc).join(' · ')}</div>` : ''}${rateButtons(null)}` : '<div style="margin-top:0.8rem;"><button class="btn btn-primary" id="btn-reveal">Reveal phrase</button></div>'}`;
  }

  container.innerHTML = `<div class="flashcard">${head}${body}</div>`;

  // ----- shared handlers
  const q = (s) => container.querySelector(s);
  q('#tr-end').onclick = () => { T.phase = 'summary'; stopSpeaking(); renderTrain(container, ctx); };
  q('#tr-inspect').onclick = () => openVocabDetail(item.id);
  const ansSpeak = q('#ans-speak'); if (ansSpeak) ansSpeak.onclick = () => speakGerman(item.example_de, rate);
  container.querySelectorAll('[data-rate]').forEach((b) => { b.onclick = () => finish(b.dataset.rate); });
  const first = q('[data-first]'); if (first) first.focus();
  const reveal = q('#btn-reveal'); if (reveal) reveal.onclick = () => { card.revealed = true; rerender(); };
  const fcSpeak = q('#fc-speak'); if (fcSpeak) fcSpeak.onclick = () => speakGerman(hw, rate);

  const inp = q('#inp');
  const setResult = (r) => { card.result = r; card.text = r.typed ?? card.text; rerender(); };
  const hint = q('#btn-hint');
  if (hint) hint.onclick = () => {
    const target = mode === 'cloze' ? card.cloze.answer : mode === 'dictation' && card.dictTarget === 'sentence' ? item.example_de : hw;
    q('#hint-out').textContent = `Starts with “${target.slice(0, 1)}” · ${target.replace(/…/g, '').trim().length} characters`;
  };
  const giveUp = q('#btn-giveup');
  if (giveUp) giveUp.onclick = () => {
    const expected = mode === 'cloze' ? card.cloze.answer : mode === 'dictation' && card.dictTarget === 'sentence' ? item.example_de : mode === 'build' ? item.example_de : hw;
    setResult({ result: 'wrong', expected, note: '', typed: '' });
  };
  if (inp && !card.result) {
    inp.focus();
    inp.oninput = () => { card.text = inp.value; };
    inp.onkeydown = (e) => { if (e.key === 'Enter') q('#btn-check').click(); };
  }
  const mic = q('#btn-mic');
  if (mic) mic.onclick = () => {
    mic.textContent = '…';
    startGermanDictation({
      onResult: (txt) => { inp.value = txt; card.text = txt; },
      onEnd: () => { mic.textContent = '🎤'; },
      onError: (err) => { toast(`Microphone: ${err}`); mic.textContent = '🎤'; }
    });
  };
  const mic2 = q('#btn-mic2');
  if (mic2) mic2.onclick = () => {
    const out = q('#rec-out'); out.textContent = 'Listening…';
    startGermanDictation({
      onResult: (txt) => { out.innerHTML = `Transcript: <em>${esc(txt)}</em>`; },
      onEnd: () => { if (out.textContent === 'Listening…') out.textContent = ''; },
      onError: (err) => { out.textContent = `Could not listen (${err}).`; }
    });
  };

  // ----- per-mode check handlers
  const check = q('#btn-check');
  if (mode === 'recall' && check) check.onclick = () => { const r = gradeHeadword(inp.value, item); if (r.result === 'empty') return toast('Type an answer, or press “I don’t know”.'); setResult({ ...r, typed: inp.value }); };
  if (mode === 'cloze' && check) check.onclick = () => {
    const r = gradeTyped(inp.value, card.cloze.answer);
    if (r.result === 'empty') return toast('Type an answer, or press “I don’t know”.');
    setResult({ ...r, typed: inp.value, extraHtml: `<br><span class="small">${esc(item.example_de)}</span>` });
    if (tts) speakGerman(item.example_de, rate);
  };
  if (mode === 'dictation') {
    const target = () => (card.dictTarget === 'word' ? hw.replace(/…/g, '') : item.example_de);
    q('#dict-play').onclick = () => speakGerman(target(), rate);
    q('#dict-slow').onclick = () => speakGerman(target(), 0.6);
    q('#dict-target').onchange = (e) => { card.dictTarget = e.target.value; card.text = ''; rerender(); };
    if (!card.result && !card.autoplayed) { card.autoplayed = true; setTimeout(() => speakGerman(target(), rate), 200); }
    if (check) check.onclick = () => {
      if (!norm(inp.value)) return toast('Type what you heard, or press “I don’t know”.');
      if (card.dictTarget === 'word') { const r = gradeHeadword(inp.value, item); setResult({ ...r, typed: inp.value }); }
      else {
        const d = gradeDictation(inp.value, item.example_de);
        setResult({ result: d.result, typed: inp.value, expected: item.example_de, note: `${d.pct}% of the words were right.`,
          extraHtml: `<div class="small" style="margin-top:0.4rem;">${d.diff.map((w) => `<span style="padding:1px 4px;border-radius:4px;margin-right:2px;background:${w.ok ? 'var(--ok-soft)' : 'var(--danger-soft)'}">${esc(w.w)}</span>`).join(' ')}</div>` });
      }
    };
  }
  if (mode === 'build') {
    container.querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => { card.built.push(card.bank.splice(+b.dataset.k, 1)[0]); rerender(); }; });
    container.querySelectorAll('[data-b]').forEach((b) => { b.onclick = () => { card.bank.push(card.built.splice(+b.dataset.b, 1)[0]); rerender(); }; });
    const reset = q('#btn-reset'); if (reset) reset.onclick = () => { card.bank = shuffle([...card.bank, ...card.built]); card.built = []; rerender(); };
    if (check) check.onclick = () => {
      const built = card.built.map((t) => t.text).join(' ');
      if (!card.built.length) return toast('Tap the chunks to build the sentence first.');
      const ok = norm(built) === norm(item.example_de);
      setResult({ result: ok ? 'exact' : 'wrong', typed: built, expected: item.example_de, note: ok ? '' : 'Compare with the natural word order.' });
      if (tts) speakGerman(item.example_de, rate);
    };
  }
  if (mode === 'situation') {
    container.querySelectorAll('[data-opt]').forEach((b) => {
      b.onclick = () => {
        const ok = b.dataset.opt === item.id;
        setResult({ result: ok ? 'exact' : 'wrong', expected: item.de, note: ok ? 'This expression fits the situation.' : 'A different expression fits this situation.' });
      };
    });
  }
}

// ---------------------------------------------------------------------------------------------
function renderSummary(container, ctx) {
  const { progress, navigate } = ctx;
  const S = T.s;
  const st = S.stats;
  const acc = st.n ? Math.round((st.good / st.n) * 100) : 0;
  const today = progress.dailyLog[todayKey()] || { newSeen: 0, reviews: 0 };
  const c = dailyCounts({ vocab: ctx.allVocab, progress, newLimit: progress.settings.newPerDay, newDoneToday: today.newSeen || 0 });
  container.innerHTML = `
    <div class="section-head"><div><h2>${S.empty ? 'Nothing to practise here' : 'Session finished'}</h2>${T.ids ? `<p class="muted small" style="margin:0.15rem 0 0;">${esc(T.idsLabel)} · ${T.ids.length} words</p>` : ''}</div></div>
    <div class="card">
      ${S.empty ? `<p>${T.mode !== 'mixed' && S.skipped ? 'No cards in this scope fit the chosen exercise type. Try “Mixed”.' : 'Nothing is due right now and today’s new-word limit is used up.'}</p>` : `
      <div class="stat-row">
        <div><div class="stat-label">Cards answered</div><div class="stat-val">${st.n}</div></div>
        <div><div class="stat-label">Went well</div><div class="stat-val">${acc}%</div></div>
        <div><div class="stat-label">New words started</div><div class="stat-val">${st.fresh}</div></div>
      </div>
      <p class="muted small">${st.prodN} production exercises (${st.prodOk} went well). ${S.skipped ? `${S.skipped} cards were skipped because they do not fit this exercise type. ` : ''}${c.due + c.weak ? `${c.due + c.weak} more are due.` : 'Nothing else is due right now.'}</p>`}
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
        ${T.ids ? '<button class="btn btn-primary" id="s-repeat">Repeat this set</button><button class="btn" id="s-daily">Back to Daily</button>' : ''}
        ${!T.ids && c.due + c.weak + c.newAvailable > 0 ? '<button class="btn btn-primary" id="s-again">Another round</button>' : ''}
        <button class="btn" id="s-menu">Training menu</button>
        <button class="btn" id="s-home">Dashboard</button>
        ${!T.ids && c.newAvailable === 0 && c.fresh > 0 ? '<button class="btn" id="s-extra">5 extra new words</button>' : ''}
      </div>
    </div>`;
  const q = (s) => container.querySelector(s);
  const again = q('#s-again'); if (again) again.onclick = () => { T.singleId = null; T.scope = T.scope === 'extra' ? 'daily' : T.scope; startSession(ctx); renderTrain(container, ctx); };
  const rep = q('#s-repeat'); if (rep) rep.onclick = () => { startSession(ctx); renderTrain(container, ctx); };
  const dly = q('#s-daily'); if (dly) dly.onclick = () => navigate('daily');
  q('#s-menu').onclick = () => { T.phase = 'menu'; T.s = null; T.ids = null; renderTrain(container, ctx); };
  q('#s-home').onclick = () => navigate('dashboard');
  const extra = q('#s-extra'); if (extra) extra.onclick = () => { T.scope = 'extra'; T.singleId = null; startSession(ctx); renderTrain(container, ctx); };
}
