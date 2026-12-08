// Practice → "Der · Die · Das": article + plural drill for nouns.
// Step 1: tap der / die / das. Step 2: pick the plural from four choices. Then a short ending rule.
import { esc, saveProgress, recordActivity, todayKey } from './store.js';
import { speakGerman } from './speech.js';
import { articleClass } from './text.js';
import { ARTICLES, NO_PLURAL, genusPool, recordGenus, pluralChoices, genderHint, hasPlural, genusStats } from './genus.js';

const G = { scope: 'seen', domain: 'all', level: 'all', size: 20, run: null, auto: false };

/** Dashboard button: the next time the drill opens, start a round right away (own words first, else all nouns). */
export function queueGenusRound() { G.run = null; G.auto = true; }

const DOMAINS = [['all', 'Any'], ['everyday', 'Everyday'], ['work', 'Workplace'], ['medical', 'Nursing']];
const LEVELS = [['all', 'Any'], ['B1', 'B1'], ['B2', 'B2'], ['C1', 'C1']];
const SCOPES = [['seen', 'Words I have had'], ['all', 'All nouns']];
const SIZES = [[10, '10'], [20, '20'], [30, '30']];

const askPlural = (v) => hasPlural(v) || !/plural/i.test(v.meaning_en || '');

export function renderGenus(container, ctx) {
  if (G.run) return renderCard(container, ctx);
  const { allVocab, progress, daily } = ctx;
  if (G.auto) {
    G.auto = false;
    let quick = genusPool(allVocab, progress, daily, { scope: 'seen' });
    if (!quick.length) quick = genusPool(allVocab, progress, daily, { scope: 'all' });
    if (quick.length) {
      G.run = { items: quick.slice(0, G.size), i: 0, step: 'a', chosen: null, wrong: [], right: 0, plural: null };
      return renderCard(container, ctx);
    }
  }
  const pool = genusPool(allVocab, progress, daily, G);
  const s = genusStats(progress);
  const chips = (key, opts) => `<div class="opt-group"><div class="opt-title">${{ scope: 'Words', domain: 'Topic area', level: 'Level', size: 'How many' }[key]}</div>
    <div class="opt-chips">${opts.map(([v, l]) => `<button type="button" class="seg-chip ${String(G[key]) === String(v) ? 'active' : ''}" data-k="${key}" data-v="${esc(String(v))}">${esc(l)}</button>`).join('')}</div></div>`;
  container.innerHTML = `
    <div class="section-head"><div>
      <h2>Der · Die · Das</h2>
      <p class="muted small" style="margin:0.15rem 0 0;">Article and plural drill for nouns. Mistakes come back first. <span class="my-text">နာမ်တွေရဲ့ article နဲ့ အများကိန်းကို လေ့ကျင့်ခန်း။</span></p>
    </div></div>
    <div class="card">
      ${chips('scope', SCOPES)}${chips('domain', DOMAINS)}${chips('level', LEVELS)}${chips('size', SIZES)}
      <p class="small" style="margin:0.5rem 0 0.8rem;">${pool.length ? `<strong>${pool.length}</strong> nouns match.` : '<span style="color:var(--warn)">No nouns yet for this choice. Choose “All nouns”, or add a Daily set first.</span>'}</p>
      <button class="btn btn-primary" id="gn-start" ${pool.length ? '' : 'disabled'}>Start ${Math.min(G.size, pool.length) || ''}</button>
    </div>
    ${s.words ? `<p class="small muted">So far: ${s.words} nouns · article ${s.articleRight}/${s.articleRight + s.articleWrong} right · plural ${s.pluralRight}/${s.pluralRight + s.pluralWrong} right</p>` : ''}
    <div class="callout small"><strong>Tip:</strong> in compounds the <em>last</em> part decides: <span class="art art-die">die</span> Wunde → <span class="art art-die">die</span> Operationswunde. Endings such as -ung, -heit, -keit, -schaft, -ion are always <span class="art art-die">die</span>; -chen, -lein always <span class="art art-das">das</span>; -ling, -ismus always <span class="art art-der">der</span>.</div>`;
  container.querySelectorAll('[data-k]').forEach((b) => {
    b.onclick = () => { G[b.dataset.k] = b.dataset.k === 'size' ? Number(b.dataset.v) : b.dataset.v; renderGenus(container, ctx); };
  });
  const st = container.querySelector('#gn-start');
  if (st) st.onclick = () => {
    G.run = { items: pool.slice(0, G.size), i: 0, step: 'a', chosen: null, wrong: [], right: 0, plural: null };
    renderGenus(container, ctx);
  };
}

function renderCard(container, ctx) {
  const R = G.run;
  const { progress } = ctx;
  if (R.i >= R.items.length) return renderSummary(container, ctx);
  const v = R.items[R.i];
  const cls = articleClass(v.article);
  const head = `<div class="small muted">${R.i + 1} / ${R.items.length}</div>`;
  const meaning = `<div class="small">${esc(v.meaning_en)}</div><div class="small muted my-text">${esc(v.meaning_my || '')}</div>`;
  let body = '';
  if (R.step === 'a') {
    body = `<div style="font-size:1.6rem;font-weight:700;margin:0.6rem 0;">___ ${esc(v.de)}</div>${meaning}
      <div class="dialog-actions" style="margin-top:1rem;justify-content:center;">
        ${ARTICLES.map((a) => `<button class="btn gn-art" data-a="${a}" style="min-width:5rem;font-weight:700;"><span class="${articleClass(a)}">${a}</span></button>`).join('')}
      </div>`;
  } else {
    const ok = R.chosen === v.article;
    const hint = genderHint(v);
    const hintHtml = hint ? `<div class="small" style="margin-top:0.4rem;">${hint.fits
      ? `Rule: <strong>${esc(hint.ending)}</strong> → <span class="art ${articleClass(hint.article)}">${hint.article}</span> (${esc(hint.how)}).`
      : `Exception: words on <strong>${esc(hint.ending)}</strong> are ${esc(hint.how)} <span class="art ${articleClass(hint.article)}">${hint.article}</span>, but this one is <span class="art ${cls}">${esc(v.article)}</span>.`}</div>` : '';
    const artLine = `<div class="callout ${ok ? 'ok' : 'danger'}" style="margin:0.6rem 0;">${ok ? '✓' : '✗ Not ' + esc(R.chosen) + ' –'} <span class="art ${cls}">${esc(v.article)}</span> ${esc(v.de)}${hintHtml}</div>`;
    if (R.step === 'p') {
      body = `<div style="font-size:1.4rem;font-weight:700;margin:0.4rem 0;"><span class="art ${cls}">${esc(v.article)}</span> ${esc(v.de)}</div>${meaning}${artLine}
        <div class="small" style="margin-bottom:0.4rem;"><strong>Plural:</strong> die …?</div>
        <div class="grid-2">${R.plural.options.map((o) => `<button class="btn gn-pl" data-p="${esc(o)}">${o === NO_PLURAL ? esc(o) : 'die ' + esc(o)}</button>`).join('')}</div>`;
    } else {
      const pOk = R.pChosen === undefined ? null : R.pChosen === R.plural?.correct;
      const plText = hasPlural(v) ? `die ${esc(v.plural)}` : 'no plural';
      const pLine = R.plural ? `<div class="callout ${pOk ? 'ok' : 'danger'}" style="margin:0.6rem 0;">${pOk ? '✓' : '✗ Not ' + esc(R.pChosen) + ' –'} Plural: ${plText}</div>` : '';
      body = `<div style="font-size:1.4rem;font-weight:700;margin:0.4rem 0;"><span class="art ${cls}">${esc(v.article)}</span> ${esc(v.de)} <button class="btn btn-sm btn-ghost" id="gn-say" aria-label="Listen">🔊</button></div>
        ${meaning}${artLine}${pLine}
        <div class="small muted" style="margin-top:0.4rem;">${esc(v.example_de || '')}</div>
        <div class="dialog-actions" style="margin-top:1rem;"><button class="btn btn-primary" id="gn-next">${R.i + 1 < R.items.length ? 'Next' : 'Finish'}</button></div>`;
    }
  }
  container.innerHTML = `<div class="section-head"><div><h2>Der · Die · Das</h2></div>
      <button class="btn btn-sm btn-ghost" id="gn-stop">End</button></div>
    <div class="card" style="text-align:center;">${head}${body}</div>`;
  container.querySelector('#gn-stop').onclick = () => { G.run = null; renderGenus(container, ctx); };
  container.querySelectorAll('.gn-art').forEach((b) => {
    b.onclick = () => {
      R.chosen = b.dataset.a;
      const ok = R.chosen === v.article;
      recordGenus(progress, v.id, 'a', ok);
      if (!ok) R.wrong.push(v);
      R.okA = ok;
      if (askPlural(v)) { R.plural = pluralChoices(v); R.step = 'p'; } else { R.plural = null; R.pChosen = undefined; R.step = 'done'; }
      saveProgress(progress);
      renderCard(container, ctx);
    };
  });
  container.querySelectorAll('.gn-pl').forEach((b) => {
    b.onclick = () => {
      R.pChosen = b.dataset.p;
      const ok = R.pChosen === R.plural.correct;
      recordGenus(progress, v.id, 'p', ok);
      if (!ok && R.okA) R.wrong.push(v);
      if (ok && R.okA) R.right++;
      R.step = 'done';
      saveProgress(progress);
      renderCard(container, ctx);
    };
  });
  const say = container.querySelector('#gn-say');
  if (say) say.onclick = () => speakGerman(`${v.article} ${v.de}${hasPlural(v) ? ', die ' + v.plural : ''}`, progress.settings.ttsRate);
  const nx = container.querySelector('#gn-next');
  if (nx) nx.onclick = () => {
    if (!R.plural && R.okA) R.right++;
    R.i++; R.step = 'a'; R.chosen = null; R.plural = null; R.pChosen = undefined;
    renderCard(container, ctx);
  };
}

function renderSummary(container, ctx) {
  const R = G.run;
  if (!R.logged) {
    R.logged = true;
    recordActivity(ctx.progress, R.items.length);
    // Daily routine on the Dashboard: one finished round ticks the "Der · Die · Das" step.
    const rec = (ctx.progress.dailyLog[todayKey()] ||= { reviews: 0, newSeen: 0, routine: {} });
    rec.routine = rec.routine || {};
    rec.routine.r5 = true;
    rec.genus = (rec.genus || 0) + R.items.length;
    saveProgress(ctx.progress);
  }
  const wrong = [...new Map(R.wrong.map((v) => [v.id, v])).values()];
  container.innerHTML = `<div class="section-head"><div><h2>Der · Die · Das</h2></div></div>
    <div class="card">
      <h3 style="margin-top:0;">${R.right} / ${R.items.length} fully right</h3>
      ${wrong.length ? `<p class="small">To look at again:</p><ul class="small">${wrong.map((v) => `<li><span class="art ${articleClass(v.article)}">${esc(v.article)}</span> ${esc(v.de)}${hasPlural(v) ? ' – die ' + esc(v.plural) : ''}</li>`).join('')}</ul>` : '<p>All article and plural answers were right.</p>'}
      <div class="dialog-actions">
        ${wrong.length ? '<button class="btn btn-primary" id="gn-again">Practise these again</button>' : ''}
        <button class="btn" id="gn-new">New round</button>
      </div>
    </div>`;
  const again = container.querySelector('#gn-again');
  if (again) again.onclick = () => { G.run = { items: wrong, i: 0, step: 'a', chosen: null, wrong: [], right: 0, plural: null }; renderGenus(container, ctx); };
  container.querySelector('#gn-new').onclick = () => { G.run = null; renderGenus(container, ctx); };
}

export function cleanupGenus() { G.run = null; }
