import { esc, recordActivity, saveProgress } from './store.js';
import { computeCardStatus, reviewCard, checkGermanAnswer, normalizeGerman } from './srs.js';
import { speakGerman, isSpeechRecognitionSupported, startGermanDictation } from './speech.js';

const STOPWORDS = new Set([
  'der','die','das','den','dem','des','ein','eine','einen','einem','einer','eines',
  'sich','in','auf','an','zu','zur','zum','für','mit','von','bei','über','unter',
  'es','ich','du','er','sie','wir','ihr','ob','dass','etwas','jemandem','jemanden',
  'nicht','kein','keine','und','oder','aber','ist','sind','hat','haben'
]);

const SEP_PREFIXES = [
  'weiter','zurück','zusammen','gegenüber','nach','aus','ein','vor','klar',
  'um','ab','an','auf','bei','mit','zu','weg','fest','hin','her'
];

const trainState = {
  mode: 'recall',     // 'flashcard' | 'recall' | 'cloze' | 'dictation' | 'build' | 'situation'
  scope: 'due',
  singleId: null,
  queue: [],
  idx: 0,
  revealed: false,
  checked: null,
  speed: 0.9,
  dictTarget: 'sentence', // 'word' | 'sentence'
  builtTokens: [],
  bankTokens: [],
  phraseQuizOptions: null
};

function escReg(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Safari-safe Unicode word-boundary matcher (avoids regex lookbehind)
function matchBounded(sentence, patternBody) {
  const re = new RegExp(`(^|[^A-Za-zÄÖÜäöüß])(${patternBody})(?=$|[^A-Za-zÄÖÜäöüß])`, 'i');
  const m = re.exec(sentence);
  if (!m) return null;
  const lead = m[1];
  const matched = m[2];
  const start = m.index + lead.length;
  const end = start + matched.length;
  return {
    prompt: sentence.slice(0, start) + '________' + sentence.slice(end),
    answer: matched
  };
}

function makeCloze(item) {
  const sentence = item.example_de || '';
  if (item.cloze) {
    const res = matchBounded(sentence, escReg(item.cloze));
    if (res) return res;
  }

  const deClean = String(item.de || '').replace(/[….,!?]/g, '').trim();
  const candidates = [];

  if (deClean.includes(' ')) {
    candidates.push(deClean);
    const words = deClean.split(/\s+/);
    for (let i = 0; i < words.length; i++) {
      for (let j = words.length; j > i + 1; j--) {
        const sub = words.slice(i, j).join(' ');
        if (sub.length >= 5 && !STOPWORDS.has(sub.toLowerCase())) {
          candidates.push(sub);
        }
      }
    }
  }

  for (const field of ['partizip2', 'praeteritum']) {
    const val = item[field];
    if (val) {
      const vc = val.replace(/^sich\s+/i, '').trim();
      if (vc) candidates.push(vc);
    }
  }

  if (item.separable && item.de) {
    const baseV = item.de.replace(/^sich\s+/i, '').trim();
    for (const pref of SEP_PREFIXES) {
      if (baseV.toLowerCase().startsWith(pref) && baseV.length > pref.length + 2) {
        candidates.push(pref + 'zu' + baseV.slice(pref.length));
        break;
      }
    }
  }

  const contentWords = deClean
    .split(/[\s\-]+/)
    .filter(w => w && !STOPWORDS.has(w.toLowerCase()))
    .sort((a, b) => b.length - a.length);
  candidates.push(...contentWords);

  for (const cand of candidates) {
    const res = matchBounded(sentence, `${escReg(cand)}[a-zäöüß]*`);
    if (res) return res;
  }

  // Stem & umlaut fallback for conjugated/separable German verbs
  for (const w of contentWords) {
    const wl = w.toLowerCase();
    let stemBase = wl;
    const stems = [];
    if (item.type === 'verb' && item.separable) {
      for (const pref of SEP_PREFIXES) {
        if (wl.startsWith(pref) && wl.length > pref.length + 3) {
          stemBase = wl.slice(pref.length);
          stems.push(pref + 'zu' + stemBase.slice(0, -1));
          break;
        }
      }
    }
    if (stemBase.endsWith('en') && stemBase.length > 4) stems.push(stemBase.slice(0, -2));
    else if (stemBase.endsWith('n') && stemBase.length > 4) stems.push(stemBase.slice(0, -1));
    stems.push(stemBase.slice(0, Math.max(4, stemBase.length - 2)));

    const umlautStems = [];
    for (const st of stems) {
      if (st.includes('a')) umlautStems.push(st.replace('a', 'ä'));
      if (st.includes('o')) umlautStems.push(st.replace('o', 'ö'));
      if (st.includes('u')) umlautStems.push(st.replace('u', 'ü'));
    }

    for (const st of [...stems, ...umlautStems]) {
      if (st.length < 3) continue;
      const res = matchBounded(sentence, `[A-Za-zÄÖÜäöüß]*${escReg(st)}[a-zäöüß]*`);
      if (res && !STOPWORDS.has(res.answer.toLowerCase())) return res;
    }
  }

  return { prompt: `${sentence} (Target: ${item.meaning_en})`, answer: item.de };
}

function buildQueue(allVocab, progress) {
  if (trainState.singleId) {
    const found = allVocab.find(v => v.id === trainState.singleId);
    return found ? [found] : [];
  }
  const now = Date.now();
  let pool = allVocab.filter(v => {
    if (trainState.mode === 'situation' && v.type !== 'phrase') return false;
    const st = computeCardStatus(progress, v.id, now);
    if (trainState.scope === 'due') return st === 'due' || st === 'weak';
    if (trainState.scope === 'new') return st === 'new';
    if (trainState.scope === 'weak') return st === 'weak';
    if (['everyday', 'work', 'medical'].includes(trainState.scope)) return v.domain === trainState.scope;
    return true;
  });
  if (pool.length === 0 && trainState.mode === 'situation') {
    pool = allVocab.filter(v => v.type === 'phrase');
  } else if (trainState.scope === 'due' && pool.length === 0) {
    pool = allVocab.slice(0, 12);
  }
  return pool.slice().sort(() => Math.random() - 0.5);
}

function initBuildTokens(item) {
  const words = (item.example_de || item.de).split(/\s+/).filter(Boolean);
  const chunks = [];
  for (let i = 0; i < words.length; i += 2) {
    chunks.push(words.slice(i, i + 2).join(' '));
  }
  trainState.builtTokens = [];
  trainState.bankTokens = chunks.map((text, i) => ({ id: i, text })).sort(() => Math.random() - 0.5);
}

function initSituationQuiz(item, allVocab) {
  let pool = allVocab.filter(v => v.id !== item.id && v.type === 'phrase');
  if (pool.length < 3) pool = allVocab.filter(v => v.id !== item.id && v.domain === item.domain);
  const distractors = pool.sort(() => Math.random() - 0.5).slice(0, 3);
  trainState.phraseQuizOptions = [item, ...distractors].sort(() => Math.random() - 0.5);
}

export function setTrainParams(params = {}) {
  if (params.mode) trainState.mode = params.mode;
  if (params.scope) { trainState.scope = params.scope; trainState.singleId = null; }
  if (params.singleId) trainState.singleId = params.singleId;
  trainState.queue = [];
  trainState.idx = 0;
  trainState.revealed = false;
  trainState.checked = null;
}

export function renderTrain(container, ctx) {
  const { allVocab, progress, toast, openVocabDetail } = ctx;

  if (trainState.queue.length === 0) {
    trainState.queue = buildQueue(allVocab, progress);
    trainState.idx = 0;
    trainState.revealed = false;
    trainState.checked = null;
    if (trainState.queue[0]) {
      initBuildTokens(trainState.queue[0]);
      initSituationQuiz(trainState.queue[0], allVocab);
    }
  }

  const item = trainState.queue[trainState.idx];
  const isProdMode = trainState.mode !== 'flashcard';

  const modeLabels = [
    ['flashcard', 'Flashcards (DE→EN)'],
    ['recall', 'Active Recall (EN→DE)'],
    ['cloze', 'Sentence Gap'],
    ['dictation', 'Audio / Dictation'],
    ['build', 'Sentence Build'],
    ['situation', 'Phrase → Situation']
  ];

  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Training</h2>
        <p class="muted small" style="margin:0.15rem 0 0;">
          ${isProdMode
            ? '<strong>Production mode:</strong> Counts toward active mastery (≥3 spaced-day production reviews).'
            : '<strong>Recognition mode:</strong> Builds familiarity; switch to a production mode to reach Mastery.'}
        </p>
      </div>
      <div style="display:flex;gap:0.45rem;align-items:center;flex-wrap:wrap;">
        <select id="tr-scope">
          <option value="due" ${trainState.scope==='due'?'selected':''}>Due &amp; Weak Queue</option>
          <option value="new" ${trainState.scope==='new'?'selected':''}>New Entries</option>
          <option value="weak" ${trainState.scope==='weak'?'selected':''}>Weak Only</option>
          <option value="medical" ${trainState.scope==='medical'?'selected':''}>Surgical Nursing</option>
          <option value="work" ${trainState.scope==='work'?'selected':''}>Workplace</option>
          <option value="everyday" ${trainState.scope==='everyday'?'selected':''}>Everyday</option>
          <option value="all" ${trainState.scope==='all'?'selected':''}>All Entries</option>
        </select>
        ${trainState.singleId ? `<button class="btn btn-sm" id="tr-clear-single">Exit Single-Word Mode</button>` : ''}
      </div>
    </div>

    <div class="tabs">
      ${modeLabels.map(([k, lbl]) => `
        <button class="tab-btn ${trainState.mode===k?'active':''}" data-mode="${k}">${lbl}</button>
      `).join('')}
    </div>

    <div id="train-stage"></div>
  `;

  container.querySelector('#tr-scope').onchange = (e) => {
    trainState.scope = e.target.value;
    trainState.singleId = null;
    trainState.queue = [];
    renderTrain(container, ctx);
  };
  const clrBtn = container.querySelector('#tr-clear-single');
  if (clrBtn) clrBtn.onclick = () => { trainState.singleId = null; trainState.queue = []; renderTrain(container, ctx); };

  container.querySelectorAll('[data-mode]').forEach(btn => {
    btn.onclick = () => {
      const prevMode = trainState.mode;
      trainState.mode = btn.dataset.mode;
      trainState.revealed = false;
      trainState.checked = null;
      if (prevMode === 'situation' || trainState.mode === 'situation') {
        trainState.queue = [];
      } else if (item) {
        initBuildTokens(item);
        initSituationQuiz(item, allVocab);
      }
      renderTrain(container, ctx);
    };
  });

  const stage = container.querySelector('#train-stage');
  if (!item) {
    stage.innerHTML = `
      <div class="card" style="text-align:center;padding:2rem;">
        <h3>Session Complete</h3>
        <p class="muted">No remaining cards in this scope.</p>
        <button class="btn btn-primary" id="tr-restart">Practice All Entries</button>
      </div>
    `;
    stage.querySelector('#tr-restart').onclick = () => {
      trainState.scope = 'all';
      trainState.singleId = null;
      trainState.queue = [];
      renderTrain(container, ctx);
    };
    return;
  }

  const headDe = item.type === 'noun' && item.article ? `${item.article} ${item.de}` : item.de;
  const st = computeCardStatus(progress, item.id);
  const rec = progress.srs[item.id] || { prodReps: 0, reps: 0 };

  const advance = (rating) => {
    reviewCard(progress, item.id, rating, isProdMode);
    recordActivity(progress, 1);
    saveProgress(progress);
    trainState.idx += 1;
    trainState.revealed = false;
    trainState.checked = null;
    if (trainState.idx >= trainState.queue.length) {
      trainState.queue = [];
      toast('Training round finished.');
    } else {
      initBuildTokens(trainState.queue[trainState.idx]);
      initSituationQuiz(trainState.queue[trainState.idx], allVocab);
    }
    renderTrain(container, ctx);
  };

  const renderRateBar = () => `
    <div style="margin-top:1rem;">
      <div class="small muted">Rate how accurately you recalled/produced this:</div>
      <div class="rate-row">
        <button class="rate-btn again" data-rate="again">Again</button>
        <button class="rate-btn hard" data-rate="hard">Hard</button>
        <button class="rate-btn good" data-rate="good">Good</button>
        <button class="rate-btn easy" data-rate="easy">Easy</button>
      </div>
    </div>
  `;

  const renderAnswerReveal = () => `
    <div class="callout" style="margin-top:0.9rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
        <strong style="font-size:1.1rem;">${esc(headDe)}</strong>
        <button class="btn btn-sm" id="ans-speak">🔊 Listen</button>
      </div>
      <div>${esc(item.meaning_en)}</div>
      <div class="my-text muted small">${esc(item.meaning_my || '')}</div>
      <div style="margin-top:0.5rem;"><strong>Example:</strong> ${esc(item.example_de)}</div>
      <div class="small muted">${esc(item.example_en)}</div>
      ${item.collocations?.length ? `<div class="small" style="margin-top:0.45rem;"><strong>Chunks:</strong> ${item.collocations.map(c => esc(c.phrase)).join(' · ')}</div>` : ''}
      ${item.common_mistake ? `<div class="small" style="margin-top:0.35rem;color:var(--warn);"><strong>Watch out:</strong> ${esc(item.common_mistake)}</div>` : ''}
    </div>
    ${renderRateBar()}
  `;

  let bodyHtml = '';
  const headerMeta = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.8rem;">
      <div class="badge-row" style="margin:0;">
        <span class="badge badge-cefr">${esc(item.cefr)}</span>
        <span class="badge">${esc(item.domain)} · ${esc(item.register)}</span>
        <span class="badge">${esc(st)} (prod: ${rec.prodReps || 0}/3)</span>
      </div>
      <span class="small muted">${trainState.idx + 1} / ${trainState.queue.length} · <button class="btn btn-sm btn-ghost" id="tr-inspect">Details</button></span>
    </div>
  `;

  if (trainState.mode === 'flashcard') {
    bodyHtml = `
      ${headerMeta}
      <div style="text-align:center;padding:1.2rem 0;">
        <div style="font-size:1.55rem;font-weight:700;">${esc(headDe)}</div>
        <div style="margin-top:0.6rem;">
          <button class="btn btn-sm" id="fc-speak">🔊 Pronounce</button>
          <button class="btn btn-sm" id="fc-speak-ex">🔊 Example</button>
        </div>
      </div>
      ${!trainState.revealed
        ? `<div style="text-align:center;"><button class="btn btn-primary" id="btn-reveal">Show Meaning &amp; Chunks</button></div>`
        : renderAnswerReveal()
      }
    `;
  } else if (trainState.mode === 'recall') {
    const hintChunk = item.collocations?.[0]?.note ? `Hint: ${item.collocations[0].note}` : `Topic: ${item.topic}`;
    bodyHtml = `
      ${headerMeta}
      <div style="margin-bottom:0.8rem;">
        <div class="small muted">Produce the German word/chunk (${esc(item.type)}, ${esc(item.register)}):</div>
        <div style="font-size:1.25rem;font-weight:700;margin-top:0.25rem;">${esc(item.meaning_en)}</div>
        <div class="my-text muted" style="margin-top:0.2rem;">${esc(item.meaning_my || '')}</div>
        <div class="small muted" style="margin-top:0.35rem;">${esc(hintChunk)}</div>
      </div>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
        <input id="inp-recall" type="text" class="grow" placeholder="Type German (with article for nouns)…" autocomplete="off" />
        ${isSpeechRecognitionSupported() ? `<button class="btn" id="btn-mic" title="Browser speech-to-text (transcription only)">🎤 Speak</button>` : ''}
        <button class="btn btn-primary" id="btn-check-recall">Check</button>
      </div>
      ${isSpeechRecognitionSupported() ? `<div class="small muted" style="margin-top:0.3rem;">Note: Microphone uses browser speech transcription only — it does not assess pronunciation.</div>` : ''}
      ${trainState.checked ? `<div class="callout ${trainState.checked.cls}">${esc(trainState.checked.msg)}</div>` : ''}
      ${trainState.revealed ? renderAnswerReveal() : `<div style="margin-top:0.7rem;"><button class="btn btn-sm btn-ghost" id="btn-reveal">Reveal Answer</button></div>`}
    `;
  } else if (trainState.mode === 'cloze') {
    const cl = makeCloze(item);
    bodyHtml = `
      ${headerMeta}
      <div class="small muted">Fill the missing German word/chunk in context:</div>
      <div style="font-size:1.12rem;font-weight:600;margin:0.5rem 0;">${esc(cl.prompt)}</div>
      <div class="small muted">${esc(item.example_en)}</div>
      <div class="small muted my-text">${esc(item.example_my || '')}</div>
      <div style="display:flex;gap:0.5rem;margin-top:0.8rem;">
        <input id="inp-cloze" type="text" class="grow" placeholder="Type missing German form…" autocomplete="off" />
        <button class="btn btn-primary" id="btn-check-cloze">Check</button>
      </div>
      ${trainState.checked ? `<div class="callout ${trainState.checked.cls}">${esc(trainState.checked.msg)}</div>` : ''}
      ${trainState.revealed ? renderAnswerReveal() : `<div style="margin-top:0.7rem;"><button class="btn btn-sm btn-ghost" id="btn-reveal">Reveal Answer</button></div>`}
    `;
  } else if (trainState.mode === 'dictation') {
    const isWordMode = trainState.dictTarget === 'word';
    bodyHtml = `
      ${headerMeta}
      <div class="small muted">Listen carefully and type the exact German ${isWordMode ? 'word/chunk' : 'sentence'}:</div>
      <div style="display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;margin:0.8rem 0;">
        <button class="btn btn-primary" id="dict-play">🔊 Play ${isWordMode ? 'Word / Chunk' : 'Sentence'}</button>
        <select id="dict-target">
          <option value="sentence" ${!isWordMode?'selected':''}>Full Sentence</option>
          <option value="word" ${isWordMode?'selected':''}>Audio → Word</option>
        </select>
        <label class="small muted">Speed:
          <select id="dict-speed">
            <option value="0.7" ${trainState.speed===0.7?'selected':''}>0.7x</option>
            <option value="0.85" ${trainState.speed===0.85?'selected':''}>0.85x</option>
            <option value="1" ${trainState.speed===1?'selected':''}>1.0x</option>
          </select>
        </label>
      </div>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
        <input id="inp-dict" type="text" class="grow" placeholder="Type what you hear in German…" autocomplete="off" />
        <button class="btn btn-primary" id="btn-check-dict">Compare</button>
      </div>
      ${trainState.checked ? `<div class="callout ${trainState.checked.cls}">${esc(trainState.checked.msg)}</div>` : ''}
      ${trainState.revealed ? renderAnswerReveal() : `<div style="margin-top:0.7rem;"><button class="btn btn-sm btn-ghost" id="btn-reveal">Show Transcript</button></div>`}
    `;
  } else if (trainState.mode === 'build') {
    bodyHtml = `
      ${headerMeta}
      <div class="small muted">Reconstruct the natural German sentence by clicking chunks in order:</div>
      <div style="font-weight:600;margin:0.35rem 0;">${esc(item.example_en)}</div>
      <div class="small muted my-text">${esc(item.example_my || '')}</div>
      <div class="chip-target" id="build-target">
        ${trainState.builtTokens.length === 0 ? '<span class="small muted">Click chunks below to build the sentence…</span>' : ''}
        ${trainState.builtTokens.map((t, i) => `<button class="chip built-chip" data-bidx="${i}">${esc(t.text)}</button>`).join('')}
      </div>
      <div class="chip-bank" id="build-bank">
        ${trainState.bankTokens.map((t, i) => `<button class="chip bank-chip" data-kidx="${i}">${esc(t.text)}</button>`).join('')}
      </div>
      <div style="display:flex;gap:0.5rem;">
        <button class="btn btn-primary" id="btn-check-build">Check Order</button>
        <button class="btn" id="btn-reset-build">Reset</button>
        <button class="btn btn-ghost" id="btn-reveal">Reveal</button>
      </div>
      ${trainState.checked ? `<div class="callout ${trainState.checked.cls}">${esc(trainState.checked.msg)}</div>` : ''}
      ${trainState.revealed ? renderAnswerReveal() : ''}
    `;
  } else if (trainState.mode === 'situation') {
    bodyHtml = `
      ${headerMeta}
      <div class="small muted">Phrase → Situation (${esc(item.register)} · ${esc(item.topic)}):</div>
      <div style="font-size:1.1rem;font-weight:700;margin:0.4rem 0;">Which German expression best fits: "${esc(item.function || item.meaning_en)}"?</div>
      <div class="my-text small muted" style="margin-bottom:0.7rem;">${esc(item.meaning_my || '')}</div>
      ${(trainState.phraseQuizOptions || []).map(opt => `
        <button class="choice-btn pq-opt" data-opt-id="${esc(opt.id)}">${esc(opt.de)}</button>
      `).join('')}
      ${trainState.checked ? `<div class="callout ${trainState.checked.cls}">${esc(trainState.checked.msg)}</div>` : ''}
      ${trainState.revealed ? renderAnswerReveal() : ''}
    `;
  }

  stage.innerHTML = `<div class="flashcard">${bodyHtml}</div>`;

  stage.querySelector('#tr-inspect').onclick = () => openVocabDetail(item.id);
  const revBtn = stage.querySelector('#btn-reveal');
  if (revBtn) revBtn.onclick = () => { trainState.revealed = true; renderTrain(container, ctx); };
  const ansSpeak = stage.querySelector('#ans-speak');
  if (ansSpeak) ansSpeak.onclick = () => speakGerman(item.example_de, trainState.speed);
  stage.querySelectorAll('[data-rate]').forEach(b => b.onclick = () => advance(b.dataset.rate));

  if (trainState.mode === 'flashcard') {
    stage.querySelector('#fc-speak').onclick = () => speakGerman(headDe, progress.settings.ttsRate);
    stage.querySelector('#fc-speak-ex').onclick = () => speakGerman(item.example_de, progress.settings.ttsRate);
  }
  if (trainState.mode === 'recall') {
    const inp = stage.querySelector('#inp-recall');
    const doCheck = () => {
      const res = checkGermanAnswer(inp.value, item.de, item.article || '');
      if (res.match === 'exact') trainState.checked = { cls: 'ok', msg: `Exact match: "${headDe}"` };
      else if (res.match === 'close') trainState.checked = { cls: 'warn', msg: `${res.note} Expected: "${headDe}"` };
      else trainState.checked = { cls: 'danger', msg: `Your answer: "${inp.value || '(empty)'}" — Target: "${headDe}"` };
      trainState.revealed = true;
      renderTrain(container, ctx);
    };
    stage.querySelector('#btn-check-recall').onclick = doCheck;
    inp.onkeydown = (e) => { if (e.key === 'Enter') doCheck(); };
    const mic = stage.querySelector('#btn-mic');
    if (mic) mic.onclick = () => {
      mic.textContent = 'Listening…';
      startGermanDictation({
        onResult: (txt) => { inp.value = txt; },
        onEnd: () => { mic.textContent = '🎤 Speak'; },
        onError: (err) => { toast(`Mic: ${err}`); mic.textContent = '🎤 Speak'; }
      });
    };
  }
  if (trainState.mode === 'cloze') {
    const cl = makeCloze(item);
    const inp = stage.querySelector('#inp-cloze');
    const doCheck = () => {
      const res = checkGermanAnswer(inp.value, cl.answer);
      if (res.match === 'exact') trainState.checked = { cls: 'ok', msg: `Correct: "${cl.answer}"` };
      else if (res.match === 'close') trainState.checked = { cls: 'warn', msg: `${res.note} Expected: "${cl.answer}"` };
      else trainState.checked = { cls: 'danger', msg: `Your answer: "${inp.value || '(empty)'}" — Expected: "${cl.answer}"` };
      trainState.revealed = true;
      speakGerman(item.example_de, progress.settings.ttsRate);
      renderTrain(container, ctx);
    };
    stage.querySelector('#btn-check-cloze').onclick = doCheck;
    inp.onkeydown = (e) => { if (e.key === 'Enter') doCheck(); };
  }
  if (trainState.mode === 'dictation') {
    const targetAudio = trainState.dictTarget === 'word' ? headDe : item.example_de;
    stage.querySelector('#dict-target').onchange = (e) => {
      trainState.dictTarget = e.target.value;
      trainState.checked = null;
      renderTrain(container, ctx);
    };
    stage.querySelector('#dict-speed').onchange = (e) => { trainState.speed = Number(e.target.value); };
    stage.querySelector('#dict-play').onclick = () => speakGerman(targetAudio, trainState.speed);
    const inp = stage.querySelector('#inp-dict');
    const doCompare = () => {
      const res = trainState.dictTarget === 'word'
        ? checkGermanAnswer(inp.value, item.de, item.article || '')
        : { match: normalizeGerman(inp.value) === normalizeGerman(item.example_de) ? 'exact' : 'diff' };
      trainState.checked = res.match === 'exact'
        ? { cls: 'ok', msg: `Exact match: "${targetAudio}"` }
        : res.match === 'close'
          ? { cls: 'warn', msg: `${res.note} Expected: "${targetAudio}"` }
          : { cls: 'warn', msg: `You typed: "${inp.value || '(empty)'}" — Compare carefully with the model below.` };
      trainState.revealed = true;
      renderTrain(container, ctx);
    };
    stage.querySelector('#btn-check-dict').onclick = doCompare;
    inp.onkeydown = (e) => { if (e.key === 'Enter') doCompare(); };
  }
  if (trainState.mode === 'build') {
    stage.querySelectorAll('.bank-chip').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.kidx);
        const [tok] = trainState.bankTokens.splice(idx, 1);
        trainState.builtTokens.push(tok);
        renderTrain(container, ctx);
      };
    });
    stage.querySelectorAll('.built-chip').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.bidx);
        const [tok] = trainState.builtTokens.splice(idx, 1);
        trainState.bankTokens.push(tok);
        renderTrain(container, ctx);
      };
    });
    stage.querySelector('#btn-reset-build').onclick = () => { initBuildTokens(item); trainState.checked = null; renderTrain(container, ctx); };
    stage.querySelector('#btn-check-build').onclick = () => {
      const built = trainState.builtTokens.map(t => t.text).join(' ');
      const ok = normalizeGerman(built) === normalizeGerman(item.example_de);
      trainState.checked = ok
        ? { cls: 'ok', msg: 'Correct German word order!' }
        : { cls: 'warn', msg: `Your sentence: "${built}" — Compare with the natural German word order below.` };
      trainState.revealed = true;
      speakGerman(item.example_de, progress.settings.ttsRate);
      renderTrain(container, ctx);
    };
  }
  if (trainState.mode === 'situation') {
    stage.querySelectorAll('.pq-opt').forEach(btn => {
      btn.onclick = () => {
        const right = btn.dataset.optId === item.id;
        trainState.checked = right
          ? { cls: 'ok', msg: `Spot on! "${item.de}" matches this pragmatic function.` }
          : { cls: 'danger', msg: `Not quite — the target chunk for this situation is "${item.de}".` };
        trainState.revealed = true;
        renderTrain(container, ctx);
      };
    });
  }
}
