// Practice → Listening, Reading, Writing (data/texts.json + the dialogues for listening).
import { esc, saveProgress, recordActivity } from './store.js';
import { speakGerman, speakSequence, speechSynthesisAvailable, stopSpeaking } from './speech.js';
import { buildLookup, lookupWord, splitSentences, wordCount, chunkHits, recordQuiz, saveDraft } from './texts.js';
import { callByokAI } from './ui-roleplay.js';

const S = { aiFor: null, aiText: '', aiBusy: false, listenId: null, readId: null, writeId: null, rate: 0.9, showText: false, cur: -1, stop: null, answers: {}, lookup: null, lookupFor: null };

export function cleanupTexts() {
  if (S.stop) { S.stop(); S.stop = null; }
  stopSpeaking();
}

function lookupMap(allVocab) {
  if (S.lookupFor !== allVocab.length) { S.lookup = buildLookup(allVocab); S.lookupFor = allVocab.length; }
  return S.lookup;
}

const reading = (ctx) => (ctx.texts && ctx.texts.reading) || [];
const writing = (ctx) => (ctx.texts && ctx.texts.writing) || [];
const doneMark = (progress, id) => {
  const r = progress.texts && progress.texts[id];
  return r && Array.isArray(r.best) ? ` ✓ ${r.best[0]}/${r.best[1]}` : '';
};

/** Tappable words: a word in the list opens its card. */
function tappable(text) {
  return esc(text).replace(/([A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß-]*)/g, '<span class="tw" data-w="$1">$1</span>');
}
function wireTappable(root, ctx) {
  const map = lookupMap(ctx.allVocab);
  root.querySelectorAll('.tw').forEach((s) => {
    if (lookupWord(map, s.dataset.w)) s.classList.add('tw-known');
    s.onclick = () => {
      const id = lookupWord(map, s.dataset.w);
      if (id) ctx.openVocabDetail(id);
      else ctx.toast(`"${s.dataset.w}" is not in the word list. You can add it under All Words → + Own word.`);
    };
  });
}

function quizHtml(t, progress) {
  const a = S.answers[t.id] || {};
  return `<h4 style="margin:1rem 0 0.4rem;">Questions</h4>
    ${t.questions.map((q, qi) => `
      <div class="card" style="padding:0.7rem;margin-bottom:0.5rem;">
        <div style="margin-bottom:0.4rem;"><strong>${qi + 1}.</strong> ${esc(q.q)}</div>
        <div style="display:flex;flex-direction:column;gap:0.3rem;">
          ${q.options.map((o, oi) => {
            const chosen = a[qi] === oi; const answered = a[qi] !== undefined;
            const cls = answered && oi === q.answer ? 'btn-primary' : chosen ? 'btn-danger' : '';
            return `<button class="btn btn-sm ${cls} tq" data-q="${qi}" data-o="${oi}" ${answered ? 'disabled' : ''} style="text-align:left;">${esc(o)}</button>`;
          }).join('')}
        </div>
        ${a[qi] !== undefined ? `<div class="small my-text" style="margin-top:0.35rem;">${a[qi] === q.answer ? '✓' : '✗'} ${esc(q.explain_my)}</div>` : ''}
      </div>`).join('')}
    ${Object.keys(a).length === t.questions.length ? `<div class="callout">Result: ${t.questions.filter((q, i) => a[i] === q.answer).length} / ${t.questions.length}${doneMark(progress, t.id) ? ` · best so far${doneMark(progress, t.id)}` : ''} <button class="btn btn-sm btn-ghost" id="tq-again">Try again</button></div>` : ''}`;
}
function wireQuiz(root, t, ctx, rerender) {
  root.querySelectorAll('.tq').forEach((b) => {
    b.onclick = () => {
      const a = (S.answers[t.id] ||= {});
      a[Number(b.dataset.q)] = Number(b.dataset.o);
      if (Object.keys(a).length === t.questions.length) {
        const right = t.questions.filter((q, i) => a[i] === q.answer).length;
        recordQuiz(ctx.progress, t.id, right, t.questions.length);
        recordActivity(ctx.progress, 1);
        saveProgress(ctx.progress);
      }
      rerender();
    };
  });
  const again = root.querySelector('#tq-again');
  if (again) again.onclick = () => { delete S.answers[t.id]; rerender(); };
}

// ---- Listening ----
// Folded list of real-voice resources outside the app (data/texts.json "outside").
function outsideHtml(ctx) {
  const list = (ctx.texts && ctx.texts.outside) || [];
  if (!list.length) return '';
  return `<details class="callout" style="margin:0.5rem 0;"><summary><strong>Outside practice: real voices</strong> <span class="small muted">(${list.length})</span></summary>
    <ul style="padding-left:1.1rem;margin:0.4rem 0 0;">${list.map((o) => `<li style="margin:0.35rem 0;">
      <strong>${o.url ? `<a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(o.name)}</a>` : esc(o.name)}</strong>
      <span class="small muted">· ${esc(o.kind)} · ${esc(o.level)}</span>
      <div class="small my-text">${esc(o.what_my)}</div>
      <div class="small muted">Where: ${esc(o.where)}</div></li>`).join('')}</ul>
    ${ctx.texts.note_outside ? `<p class="small muted" style="margin:0.3rem 0 0;">${esc(ctx.texts.note_outside)}</p>` : ''}</details>`;
}

export function renderListening(container, ctx) {
  const items = [
    ...reading(ctx).map((t) => ({ id: t.id, kind: 'text', label: `[${t.cefr}] ${t.title}`, t, lines: t.paragraphs.flatMap(splitSentences).map((s) => ({ de: s })) })),
    ...(ctx.dialogues || []).map((d) => ({ id: d.id, kind: 'dlg', label: `[${d.cefr}] Dialogue: ${d.title}`, d, lines: d.lines.map((l) => ({ de: l.de, who: l.speaker, my: l.my })) }))
  ];
  if (!items.length) { container.innerHTML = '<p class="muted">No texts loaded.</p>'; return; }
  const it = items.find((x) => x.id === S.listenId) || items[0];
  S.listenId = it.id;
  const tts = speechSynthesisAvailable();
  const rerender = () => renderListening(container, ctx);
  container.innerHTML = `
    <div class="section-head"><div><h2>Listening</h2>
      <p class="muted small" style="margin:0.15rem 0 0;">Listen first without the text. Then answer the questions or open the text sentence by sentence. Uses the phone's German voice (robot voice, not a native speaker).</p></div></div>
    ${outsideHtml(ctx)}
    <div class="filters-bar">
      <select id="ls-sel" class="grow" aria-label="Choose a text">${items.map((x) => `<option value="${esc(x.id)}" ${x.id === it.id ? 'selected' : ''}>${esc(x.label)}${doneMark(ctx.progress, x.id)}</option>`).join('')}</select>
      <select id="ls-rate" aria-label="Speed">${[[0.75, 'Slow'], [0.9, 'Normal'], [1.05, 'Fast']].map(([r, l]) => `<option value="${r}" ${S.rate === r ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div>
    <div class="card">
      ${tts ? '' : '<div class="callout warn">This browser has no speech output, so listening is not possible here.</div>'}
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;margin-bottom:0.6rem;">
        <button class="btn btn-primary" id="ls-play" ${tts ? '' : 'disabled'}>▶ Play all</button>
        <button class="btn" id="ls-step" ${tts ? '' : 'disabled'}>▶ Next sentence</button>
        <button class="btn" id="ls-repeat" ${tts && S.cur >= 0 ? '' : 'disabled'}>↺ Repeat</button>
        <button class="btn" id="ls-stopbtn">■ Stop</button>
        <button class="btn btn-ghost" id="ls-show">${S.showText ? 'Hide text' : 'Show text'}</button>
        <span class="small muted" id="ls-pos">${S.cur >= 0 ? `Sentence ${S.cur + 1} / ${it.lines.length}` : `${it.lines.length} sentences`}</span>
      </div>
      <ol id="ls-lines" style="padding-left:1.2rem;margin:0;">
        ${it.lines.map((l, i) => `<li class="ls-line ${i === S.cur ? 'ls-now' : ''}" data-i="${i}" style="margin:0.25rem 0;">
          ${S.showText ? `${l.who ? `<strong>${esc(l.who)}:</strong> ` : ''}<span lang="de">${tappable(l.de)}</span>${l.my ? `<div class="small muted my-text">${esc(l.my)}</div>` : ''}`
            : `<button class="btn btn-sm btn-ghost ls-reveal" data-i="${i}">Show sentence ${i + 1}</button>`}
        </li>`).join('')}
      </ol>
      ${it.kind === 'text' ? quizHtml(it.t, ctx.progress) : '<p class="small muted" style="margin-top:0.8rem;">Dialogues have no questions: say aloud what each person wants, then check with "Show text".</p>'}
    </div>`;
  const $ = (q) => container.querySelector(q);
  $('#ls-sel').onchange = (e) => { cleanupTexts(); S.listenId = e.target.value; S.cur = -1; S.showText = false; rerender(); };
  $('#ls-rate').onchange = (e) => { S.rate = Number(e.target.value); };
  const mark = (i) => {
    S.cur = i;
    container.querySelectorAll('.ls-line').forEach((li) => li.classList.toggle('ls-now', Number(li.dataset.i) === i));
    const pos = $('#ls-pos'); if (pos) pos.textContent = `Sentence ${i + 1} / ${it.lines.length}`;
    const rep = $('#ls-repeat'); if (rep) rep.disabled = false;
  };
  $('#ls-play').onclick = () => { cleanupTexts(); S.stop = speakSequence(it.lines.map((l) => l.de), S.rate, { onLine: mark, onDone: () => { S.stop = null; } }); };
  $('#ls-step').onclick = () => { cleanupTexts(); const i = Math.min(S.cur + 1, it.lines.length - 1); mark(i); speakGerman(it.lines[i].de, S.rate); };
  $('#ls-repeat').onclick = () => { if (S.cur >= 0) { cleanupTexts(); speakGerman(it.lines[S.cur].de, S.rate); } };
  $('#ls-stopbtn').onclick = () => cleanupTexts();
  $('#ls-show').onclick = () => { S.showText = !S.showText; rerender(); };
  container.querySelectorAll('.ls-reveal').forEach((b) => {
    b.onclick = () => {
      const l = it.lines[Number(b.dataset.i)];
      const li = b.parentElement;
      li.innerHTML = `${l.who ? `<strong>${esc(l.who)}:</strong> ` : ''}<span lang="de">${tappable(l.de)}</span>${l.my ? `<div class="small muted my-text">${esc(l.my)}</div>` : ''}`;
      wireTappable(li, ctx);
    };
  });
  wireTappable(container, ctx);
  if (it.kind === 'text') wireQuiz(container, it.t, ctx, rerender);
}

// ---- Reading ----
export function renderReading(container, ctx) {
  const list = reading(ctx);
  if (!list.length) { container.innerHTML = '<p class="muted">No texts loaded.</p>'; return; }
  const t = list.find((x) => x.id === S.readId) || list[0];
  S.readId = t.id;
  const rerender = () => renderReading(container, ctx);
  container.innerHTML = `
    <div class="section-head"><div><h2>Reading</h2>
      <p class="muted small" style="margin:0.15rem 0 0;">Read once for the gist, then answer. Tap any word: words from the list (dotted underline) open their card.</p></div></div>
    <div class="filters-bar">
      <select id="rd-sel" class="grow" aria-label="Choose a text">${list.map((x) => `<option value="${esc(x.id)}" ${x.id === t.id ? 'selected' : ''}>[${x.cefr} · ${esc(x.domain)}] ${esc(x.title)}${doneMark(ctx.progress, x.id)}</option>`).join('')}</select>
    </div>
    <div class="card">
      <h3 style="margin:0 0 0.2rem;">${esc(t.title)}</h3>
      <div class="small muted my-text" style="margin-bottom:0.6rem;">${esc(t.title_my)}</div>
      <div lang="de" class="reading-text">${t.paragraphs.map((p, i) => `<p style="white-space:pre-line;">${tappable(p)} <button class="btn btn-sm btn-ghost rd-say" data-i="${i}" aria-label="Listen">🔊</button></p>`).join('')}</div>
      <details class="callout"><summary><strong>Words to know</strong></summary>
        <ul style="margin:0.4rem 0 0;padding-left:1.1rem;">${t.glossary.map((g) => `<li><strong lang="de">${esc(g.de)}</strong> – ${esc(g.en)} <span class="my-text muted">· ${esc(g.my)}</span></li>`).join('')}</ul></details>
      ${quizHtml(t, ctx.progress)}
      <details class="callout" style="margin-top:0.6rem;"><summary><strong>Burmese summary</strong> <span class="small muted">(open after answering)</span></summary>
        <p class="my-text" style="margin:0.4rem 0 0;">${esc(t.summary_my)}</p></details>
      <p class="small muted" style="margin:0.6rem 0 0;">Practice text written by AI (fictional), not checked by a native speaker.</p>
    </div>`;
  container.querySelector('#rd-sel').onchange = (e) => { cleanupTexts(); S.readId = e.target.value; rerender(); };
  container.querySelectorAll('.rd-say').forEach((b) => { b.onclick = () => speakGerman(t.paragraphs[Number(b.dataset.i)], S.rate); });
  wireTappable(container, ctx);
  wireQuiz(container, t, ctx, rerender);
}

// ---- Writing ----
// Self-check before opening the model text. The common points first, then the ones for the kind of text.
const CHECK_COMMON = [
  'Verb in position 2 in every main clause (Heute <u>habe</u> ich …).',
  'After weil, dass, ob, wenn: the verb at the end.',
  'Every noun with the right article; case after the preposition (mit dem, für den, wegen des).',
  'Capital letters on all nouns.'
];
const CHECK_KIND = {
  letter: ['Greeting and closing match: Sehr geehrte … / Mit freundlichen Grüßen, or Liebe … / Viele Grüße.', 'Sie / Ihnen / Ihr with capital letters, and the same form all through.', 'Your request is a clear sentence: Könnten Sie bitte … / Ich bitte um …'],
  doc: ['Time, place and what was observed, in order.', 'Measured values instead of impressions (RR 85/50, not "Blutdruck niedrig").', 'What you did and whom you informed (Arzt informiert).', 'No feelings, no guessing, no "komisch": observation, not interpretation.'],
  chat: ['du or Sie as the team uses it, the same form all through.', 'Short sentences; one point per sentence.', 'A clear question or next step at the end.']
};
const WRITING_AI_PROMPT = (task, kind) => `You are a German teacher for a Burmese nurse (B2) working in a German hospital. Task she was given: "${task}". Text type: ${kind === 'doc' ? 'nursing documentation / report (objective, concise, factual)' : kind === 'letter' ? 'formal e-mail or letter' : 'message to colleagues'}.
Check her German text. List at most 8 corrections, most important first, each as:
❌ her words → ✅ corrected words — reason in simple English (one short line).
Then one line on register / tone, and one improved version of her text. Do not invent facts. Ignore tiny style preferences.`;

export function renderWriting(container, ctx) {
  const list = writing(ctx);
  if (!list.length) { container.innerHTML = '<p class="muted">No tasks loaded.</p>'; return; }
  const w = list.find((x) => x.id === S.writeId) || list[0];
  S.writeId = w.id;
  const rec = (ctx.progress.texts && ctx.progress.texts[w.id]) || {};
  container.innerHTML = `
    <div class="section-head"><div><h2>Writing</h2>
      <p class="muted small" style="margin:0.15rem 0 0;">Write it yourself first. The draft is saved on this phone. The checker only counts words and target phrases; it cannot correct grammar. Use the self-check list, and AI feedback if you have saved your own key.</p></div></div>
    <div class="filters-bar">
      <select id="wr-sel" class="grow" aria-label="Choose a task">${list.map((x) => `<option value="${esc(x.id)}" ${x.id === w.id ? 'selected' : ''}>[${x.cefr} · ${esc(x.domain)}] ${esc(x.title)}${ctx.progress.texts && ctx.progress.texts[x.id] && ctx.progress.texts[x.id].draft ? ' ✎' : ''}</option>`).join('')}</select>
    </div>
    <div class="card">
      <h3 style="margin:0 0 0.2rem;">${esc(w.title)}</h3>
      <div class="small muted my-text" style="margin-bottom:0.5rem;">${esc(w.title_my)}</div>
      <p>${esc(w.task)} <span class="badge">${w.words[0]}–${w.words[1]} words</span></p>
      <div class="callout"><strong>Use these phrases:</strong> <div class="badge-row" id="wr-chunks"></div></div>
      <textarea id="wr-text" rows="9" lang="de" spellcheck="true" style="width:100%;" placeholder="Schreiben Sie hier …">${esc(rec.draft || '')}</textarea>
      <div class="small muted" id="wr-count" style="margin:0.3rem 0 0.6rem;"></div>
      <details class="callout"><summary><strong>Model text</strong> <span class="small muted">(open after you have written yours)</span></summary>
        <p lang="de" style="white-space:pre-line;margin:0.4rem 0;">${tappable(w.model)}</p>
        <button class="btn btn-sm btn-ghost" id="wr-say">🔊 Listen</button>
        <p class="small muted" style="margin:0.3rem 0 0;">One possible answer, AI-drafted, not checked by a native speaker. Compare: structure, register (Sie/du), set phrases.</p></details>
      <details class="callout"><summary><strong>Check it yourself</strong> <span class="small muted">(before the model text)</span></summary>
        <ul style="margin:0.4rem 0 0 1.1rem;padding:0;">${[...CHECK_COMMON, ...(CHECK_KIND[w.kind] || [])].map((c) => `<li class="small">${c}</li>`).join('')}</ul></details>
      ${ctx.progress.settings.aiConfig && ctx.progress.settings.aiConfig.apiKey
        ? `<div style="margin-top:0.5rem;"><button class="btn" id="wr-ai" ${S.aiBusy ? 'disabled' : ''}>${S.aiBusy ? 'Asking …' : '✨ AI feedback (online, your key)'}</button>
          <span class="small muted">Sends only this text and the task to your provider. The feedback can contain mistakes.</span></div>
          ${S.aiFor === w.id && S.aiText ? `<div class="callout" style="white-space:pre-line;margin-top:0.5rem;">${esc(S.aiText)}</div>` : ''}`
        : '<p class="small muted">Want real correction? Ask a teacher or a colleague. With your own AI key (Practice → Roleplay → Optional AI mode) a feedback button appears here.</p>'}
    </div>`;
  const ta = container.querySelector('#wr-text');
  const update = () => {
    const n = wordCount(ta.value);
    const hits = chunkHits(ta.value, w.chunks);
    container.querySelector('#wr-count').textContent = `${n} words${n < w.words[0] ? ` · aim for at least ${w.words[0]}` : n > w.words[1] ? ' · a bit long' : ' · good length'} · ${hits.filter((h) => h.hit).length}/${hits.length} phrases used`;
    container.querySelector('#wr-chunks').innerHTML = hits.map((h) => `<span class="badge ${h.hit ? 'badge-ok' : 'badge-cefr'}">${h.hit ? '✓ ' : ''}${esc(h.chunk)}</span>`).join('');
  };
  let timer = null;
  ta.oninput = () => {
    update();
    clearTimeout(timer);
    timer = setTimeout(() => { saveDraft(ctx.progress, w.id, ta.value); saveProgress(ctx.progress); }, 600);
  };
  update();
  container.querySelector('#wr-sel').onchange = (e) => {
    saveDraft(ctx.progress, w.id, ta.value); saveProgress(ctx.progress);
    S.writeId = e.target.value; renderWriting(container, ctx);
  };
  container.querySelector('#wr-say').onclick = () => speakGerman(w.model, S.rate);
  const aiBtn = container.querySelector('#wr-ai');
  if (aiBtn) aiBtn.onclick = async () => {
    if (wordCount(ta.value) < 15) { ctx.toast('Write at least a few sentences first.'); return; }
    if (!navigator.onLine) { ctx.toast('AI feedback needs an internet connection.'); return; }
    saveDraft(ctx.progress, w.id, ta.value); saveProgress(ctx.progress);
    S.aiBusy = true; S.aiFor = w.id; S.aiText = ''; renderWriting(container, ctx);
    try { S.aiText = await callByokAI(ctx.progress.settings.aiConfig, WRITING_AI_PROMPT(w.task, w.kind), [{ role: 'user', content: ta.value }]); }
    catch (e) { S.aiText = `Could not get feedback (${e.message}). Check the key and model under Practice → Roleplay → Optional AI mode.`; }
    S.aiBusy = false;
    if (S.writeId === w.id && document.body.contains(container)) renderWriting(container, ctx);
  };
  wireTappable(container, ctx);
}
