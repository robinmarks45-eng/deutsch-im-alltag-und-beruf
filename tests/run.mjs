// Node test runner (no dependencies):  node tests/run.mjs
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// store.js saves to localStorage; a tiny in-memory stand-in keeps the import tests quiet.
if (!globalThis.localStorage) { const m = new Map(); globalThis.localStorage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; }
import { gradeTyped, gradeHeadword, gradeDictation, norm, essentialForms, articleClass } from '../js/text.js';
import { makeCloze } from '../js/cloze.js';
import { isDrillable, hasPlural, genusPool, recordGenus, mergeGenus, pluralChoices, genderHint, umlaut, seenIds, genusTodo, NO_PLURAL } from '../js/genus.js';
import { saveReport, removeReport, mergeReports, reportList, reportsText } from '../js/reports.js';
import { resolveBatches, addBatch, removeLastBatch, peekNext, todayBatches, studiedBatches, mergeDays, levelPool, levelCounts, addLevelSet, removeSet, setsOn, studiedSets, mergeSets, pickWords, setLabel, migrateDaily, needsDailyMigration, legacyLayoutsNeeded, layoutOf, handedIds, inArea, SET_DOMAINS } from '../js/daily.js';
import { validateAndImportProgress, defaultProgress } from '../js/store.js';
import { buildLookup, lookupWord, splitSentences, wordCount, chunkHits, recordQuiz, saveDraft, mergeTexts } from '../js/texts.js';
import { reviewCard, computeCardStatus, buildSession, pickMixedMode, isProductionMode } from '../js/srs.js';
import { VITAL_KINDS, makeVital, numbersIn, gradeNumbers, recordWard, recordAbbr, abbrOrder, dueForecast, activityDays } from '../js/ward.js';
import { makeQuery, rankEntry, textMatches } from '../js/search.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const J = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '\n   ', e.message); } }
function eq(a, b, m = '') { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }

// ---- text grading ----
t('exact', () => eq(gradeTyped('Die Übergabe', 'die Übergabe').result, 'exact'));
t('umlaut near', () => eq(gradeTyped('Uebergabe', 'Übergabe').result, 'near'));
t('typo near', () => eq(gradeTyped('Verbandswechsl', 'Verbandswechsel').result, 'near'));
t('wrong', () => eq(gradeTyped('Haus', 'Übergabe').result, 'wrong'));
t('empty', () => eq(gradeTyped('  ', 'x').result, 'empty'));
t('missing article', () => eq(gradeHeadword('Übergabe', { type: 'noun', article: 'die', de: 'Übergabe' }).result, 'near'));
t('dictation exact', () => eq(gradeDictation('Ich komme gleich.', 'Ich komme gleich').result, 'exact'));

// ---- SRS ----
const prog = () => ({ srs: {}, favorites: [], dailyLog: {} });
t('production reps needed for mastery', () => {
  const p = prog(); const day = 86400000; let now = Date.UTC(2026, 0, 1);
  reviewCard(p, 'a', 'good', false, now);
  ok(computeCardStatus(p, 'a', now) !== 'mastered', 'recognition must not master');
  for (let i = 0; i < 6; i++) { now += 10 * day; reviewCard(p, 'a', 'good', false, now); }
  ok(computeCardStatus(p, 'a', now) !== 'mastered', 'recognition-only must never reach mastered');
  for (let i = 0; i < 5; i++) { now += 12 * day; reviewCard(p, 'b', 'good', true, now); }
  eq(computeCardStatus(p, 'b', now), 'mastered');
});
t('again => weak', () => { const p = prog(); const now = Date.now(); reviewCard(p, 'a', 'again', true, now); eq(computeCardStatus(p, 'a', now + 7 * 3600e3), 'weak'); });
t('mixed ladder: new word starts with flashcard, later production', () => {
  eq(pickMixedMode(null, { type: 'noun' }), 'flashcard');
  ok(isProductionMode(pickMixedMode({ reps: 1, lapses: 0 }, { type: 'noun' })));
});
t('daily session respects new limit', () => {
  const vocab = Array.from({ length: 30 }, (_, i) => ({ id: 'x' + i, de: 'w' + i, type: 'noun', domain: 'work' }));
  eq(buildSession({ vocab, progress: prog(), scope: 'daily', newLimit: 8, newDoneToday: 3 }).length, 5);
});

// ---- data validation ----
const manifest = J('data/manifest.json');
const vocab = manifest.vocab_files.flatMap((f) => J(f));
const ids = new Set();
t('vocab ids unique', () => vocab.forEach((v) => { ok(!ids.has(v.id), 'duplicate id ' + v.id); ids.add(v.id); }));
t('vocab required fields', () => vocab.forEach((v) => {
  for (const k of ['id', 'type', 'de', 'cefr', 'domain', 'topic', 'meaning_en', 'example_de', 'register', 'collocations', 'reviewed', 'source_note'])
    ok(v[k] !== undefined && v[k] !== '', `${v.id} missing ${k}`);
  ok(['B1', 'B2', 'C1'].includes(v.cefr), v.id + ' cefr');
  ok(['everyday', 'work', 'medical'].includes(v.domain), v.id + ' domain');
  ok(['noun', 'verb', 'adj', 'phrase'].includes(v.type), v.id + ' type ' + v.type);
  if (v.type === 'noun') ok(v.article, v.id + ' noun without article');
}));
t('no entry claims reviewed:true without a human', () => vocab.forEach((v) => ok(v.reviewed === false, v.id + ' reviewed')));
t('no fabricated dictionary citations', () => vocab.forEach((v) => ok(!/duden|dwds/i.test(v.source_note || ''), v.id + ' cites Duden/DWDS')));
t('cloze works for every entry', () => vocab.forEach((v) => {
  const c = makeCloze(v);
  ok(c && c.prompt && c.prompt.includes('___') && c.answer, v.id + ' no cloze');
}));

t('vocab: ids unique across all files and new fields well-formed', () => {
  const seen = new Set();
  vocab.forEach((v) => {
    ok(!seen.has(v.id), v.id + ' duplicate id'); seen.add(v.id);
    if (v.tier !== undefined) ok(['core', 'common', 'specialist'].includes(v.tier), v.id + ' tier');
    if (v.study_order !== undefined) ok(Number.isFinite(v.study_order), v.id + ' study_order');
    if (v.freq_rank !== undefined) ok(Number.isInteger(v.freq_rank) && v.freq_rank > 0, v.id + ' freq_rank');
    (v.more_examples || []).forEach((x) => ok(x.de && x.en && x.my, v.id + ' more_examples shape'));
    ok((v.collocations || []).length >= 1, v.id + ' collocations');
  });
});
t('vocab: no duplicate headwords (same type, case-insensitive)', () => {
  const seen = new Map();
  vocab.forEach((v) => {
    const k = v.type + ':' + v.de.toLowerCase();
    ok(!seen.has(k), v.id + ' duplicates ' + seen.get(k) + ' (' + v.de + ')');
    seen.set(k, v.id);
  });
});

t('vocab: study_order is a unique whole number for every entry', () => {
  const seen = new Set();
  vocab.forEach((v) => {
    ok(Number.isInteger(v.study_order), v.id + ' study_order missing');
    ok(!seen.has(v.study_order), v.id + ' study_order duplicate ' + v.study_order);
    seen.add(v.study_order);
  });
});
t('vocab: every entry has a tier', () => vocab.forEach((v) => ok(['core', 'common', 'specialist'].includes(v.tier), v.id + ' tier')));
t('vocab: tier basis is honest (frequency only with a rank that gives that tier)', () => vocab.forEach((v) => {
  ok(['frequency', 'ai_estimate'].includes(v.tier_basis), v.id + ' tier_basis');
  if (v.tier_basis === 'frequency') {
    const ft = v.freq_rank <= 5000 ? 'core' : v.freq_rank <= 15000 ? 'common' : 'specialist';
    ok(Number.isInteger(v.freq_rank) && ft === v.tier, v.id + ' frequency tier mismatch');
  }
  if (v.domain === 'everyday' && v.freq_rank) ok(v.tier_basis === 'frequency', v.id + ' everyday entry with rank must use it');
}));
t('vocab: note language tags are de/en only', () => vocab.forEach((v) => {
  ['notes_lang', 'common_mistake_lang'].forEach((k) => { if (v[k] !== undefined) ok(['de', 'en'].includes(v[k]), v.id + ' ' + k); });
  if (v.clinical_note !== undefined) ok(v.clinical_note === true, v.id + ' clinical_note');
}));
t('vocab: same headword in two entries only for known homographs (different word class)', () => {
  const ALLOWED = new Set(['vertrauen', 'schaden', 'nutzen', 'misstrauen', 'verfahren', 'mittel', 'tropfen', 'zittern']);
  const seen = new Map();
  vocab.forEach((v) => {
    const k = v.de.toLowerCase();
    if (seen.has(k)) ok(ALLOWED.has(k), v.id + ' repeats headword ' + v.de + ' (also ' + seen.get(k) + ')');
    seen.set(k, v.id);
  });
});
t('vocab: nouns have a plural written as a full word, or – for none', () => vocab.filter((v) => v.type === 'noun').forEach((v) => {
  ok(v.plural && (v.plural === '–' || !/^(die |-|¨|kein |nur )|[()]/.test(v.plural)), v.id + ' plural format: ' + v.plural);
}));
t('vocab: one field name per idea (no legacy variants)', () => vocab.forEach((v) => {
  ['perfect', 'perfekt', 'participle2', 'prateritum', 'preterite', 'past_3sg', 'present_3sg', 'praesens_er', 'case_government', 'conjugation', 'usage_context', 'antonym'].forEach((k) => ok(!(k in v), v.id + ' legacy field ' + k));
  if (v.partizip2) ok(!/^(hat|ist)\s/.test(v.partizip2), v.id + ' partizip2 contains auxiliary');
}));
t('vocab: no medication doses, infusion volumes or device settings in the example sentences (language-only rule)', () => vocab.forEach((v) => {
  const bad = /\b\d+([.,]\d+)?\s?(mg|µg|mcg|IE|I\.E\.)(?!\/(dl|l)\b)|\b\d+\s?(ml|mmHg)\s?(pro (Stunde|Minute)|\/h)|auf \d+ mmHg|\bmit \d+ mmHg (anlegen|aufpumpen)/i;
  [v.example_de, ...(v.more_examples || []).map((x) => x.de)].forEach((x) => ok(!bad.test(x), v.id + ' dose/setting in example: ' + x));
}));

const dlg = J(manifest.dialogues_files[0]);
t('dialogues: key phrases appear in lines', () => dlg.forEach((d) => {
  const body = d.lines.map((l) => norm(l.de)).join(' | ');
  d.key_phrases.forEach((k) => {
    const parts = k.split('…').map((s) => norm(s)).filter(Boolean);
    ok(parts.every((p) => body.includes(p)), `${d.id}: key phrase not in dialogue: ${k}`);
  });
}));
t('dialogues: learner role speaks', () => dlg.forEach((d) => ok(d.lines.some((l) => l.speaker === d.learner_role), d.id)));
const rps = J(manifest.roleplays_file);
t('roleplays: no dead links, every path ends, all reachable', () => rps.forEach((r) => {
  ok(r.nodes[r.start], r.id + ' start');
  const seen = new Set();
  const walk = (id) => {
    if (seen.has(id)) return; seen.add(id);
    const n = r.nodes[id]; ok(n, `${r.id}: dead link ${id}`);
    if (n.end) { ok(n.debrief, `${r.id}/${id} end without debrief`); return; }
    ok(n.choices && n.choices.length >= 2, `${r.id}/${id} needs 2+ choices`);
    ok(n.choices.some((c) => c.quality === 'strong'), `${r.id}/${id} no strong choice`);
    n.choices.forEach((c) => { ok(c.feedback, `${r.id}/${id} no feedback`); walk(c.next); });
  };
  walk(r.start);
  eq([...seen].sort(), Object.keys(r.nodes).sort(), r.id + ' unreachable nodes');
}));

// ---- Daily 30 ----
const dailyData = J(manifest.daily_file);
t('daily.json: batches are lists of existing, unique ids (30 each unless batch_size says otherwise; the last may be shorter)', () => {
  const size = dailyData.batch_size || 30;
  const seenIds = new Set();
  const all = dailyData.batches || [];
  all.forEach((b, i) => {
    const list = Array.isArray(b) ? b : b.ids;
    if (i < all.length - 1) eq(list.length, size, 'batch ' + (i + 1) + ' size');
    else ok(list.length >= 1 && list.length <= size, 'last batch size ' + list.length);
    list.forEach((id) => { ok(ids.has(id), 'batch ' + (i + 1) + ' unknown id ' + id); ok(!seenIds.has(id), 'id used twice in daily batches: ' + id); seenIds.add(id); });
  });
});
t('daily.json: every vocab entry without a noted doubt is in a batch (nothing left out by accident)', () => {
  const inBatch = new Set((dailyData.batches || []).flatMap((b) => (Array.isArray(b) ? b : b.ids)));
  vocab.filter((v) => !v.check).forEach((v) => ok(inBatch.has(v.id), v.id + ' not in any batch'));
});
t('vocab: every entry has a cloze that is found in its example sentence', () => vocab.filter((v) => v.cloze).forEach((v) => {
  ok(v.example_de.toLowerCase().includes(v.cloze.toLowerCase()), v.id + ' cloze not in example: ' + v.cloze);
}));
const fakeVocab = Array.from({ length: 6 }, (_, i) => ({ id: 'w' + i, de: 'x' + i }));
const fakeDaily = { batches: [{ ids: ['w0', 'w1'] }, { ids: ['w2', 'w3', 'missing'] }, ['w4', 'w5']] };
t('daily: words already taken in a level set are not shown again; later batches are filled up', () => {
  const p = { daily: { days: {}, sets: [{ id: 's1', date: '2026-12-08', level: 'B1', ids: ['w3'] }] } };
  eq(resolveBatches(fakeDaily, fakeVocab, p)[1].words.map((w) => w.id), ['w2', 'w4']);
  eq(resolveBatches(fakeDaily, fakeVocab, p)[2].words.map((w) => w.id), ['w5']);
  eq(resolveBatches(fakeDaily, fakeVocab, {})[1].words.map((w) => w.id), ['w2', 'w3']);
});
t('daily: resolveBatches skips unknown ids and accepts both batch shapes', () => {
  const b = resolveBatches(fakeDaily, fakeVocab);
  eq(b.map((x) => x.words.map((w) => w.id)), [['w0', 'w1'], ['w2', 'w3'], ['w4', 'w5']]);
});
t('daily: no batches -> empty state, nothing assigned', () => {
  const p = {}; eq(addBatch(p, 0, '2026-12-08').state, 'empty'); eq(p.daily.days, {});
  eq(peekNext(p, 0).state, 'empty');
});
t('daily: several batches can be added on the same day; skipped days do not use batches', () => {
  const p = {};
  eq(addBatch(p, 4, '2026-12-08'), { state: 'new', index: 0 });
  eq(addBatch(p, 4, '2026-12-08'), { state: 'new', index: 1 });      // second batch, same day
  eq(todayBatches(p, '2026-12-08'), [0, 1]);
  eq(addBatch(p, 4, '2026-12-12'), { state: 'new', index: 2 });      // days in between were skipped
  eq(studiedBatches(p, '2026-12-12'), [{ date: '2026-12-08', index: 0 }, { date: '2026-12-08', index: 1 }]);
  eq(addBatch(p, 4, '2026-12-12'), { state: 'new', index: 3 });
  eq(addBatch(p, 4, '2026-12-12'), { state: 'finished', index: null });
  eq(studiedBatches(p, '2026-12-14').map((x) => x.index), [0, 1, 2, 3]);
});
t('daily: old saves (one number per day) still work and a second batch extends them', () => {
  const p = { daily: { days: { '2026-12-07': 0, '2026-12-08': 1 } } };
  eq(todayBatches(p, '2026-12-08'), [1]);
  eq(peekNext(p, 5), { state: 'ready', index: 2 });
  addBatch(p, 5, '2026-12-08');
  eq(todayBatches(p, '2026-12-08'), [1, 2]);
  eq(studiedBatches(p, '2026-12-08'), [{ date: '2026-12-07', index: 0 }]);
});
t('daily: appending batches later continues after the last one used', () => {
  const p = {}; addBatch(p, 1, '2026-12-08');
  eq(addBatch(p, 1, '2026-12-09').state, 'finished');
  eq(addBatch(p, 2, '2026-12-09'), { state: 'new', index: 1 });
});
t('daily: peekNext never hands out a batch; only addBatch (the button) does', () => {
  const p = {};
  eq(peekNext(p, 3), { state: 'ready', index: 0 });
  eq(peekNext(p, 3), { state: 'ready', index: 0 });   // opening the page again changes nothing
  eq(p.daily, undefined);
  addBatch(p, 3, '2026-12-08');
  eq(peekNext(p, 3), { state: 'ready', index: 1 });
  addBatch(p, 3, '2026-12-08'); addBatch(p, 3, '2026-12-08');
  eq(peekNext(p, 3).state, 'finished');
});
t('daily: undo removes only the newest batch of today and the batch is offered again', () => {
  const p = {}; addBatch(p, 5, '2026-12-08'); addBatch(p, 5, '2026-12-08'); addBatch(p, 5, '2026-12-08');
  eq(removeLastBatch(p, '2026-12-08'), 2); eq(todayBatches(p, '2026-12-08'), [0, 1]);
  eq(peekNext(p, 5), { state: 'ready', index: 2 });
  removeLastBatch(p, '2026-12-08'); removeLastBatch(p, '2026-12-08');
  eq(p.daily.days, {}); eq(removeLastBatch(p, '2026-12-08'), null);
  eq(addBatch(p, 5, '2026-12-09'), { state: 'new', index: 0 });
});
t('level sets: only words not had yet (handed-out batches and earlier sets excluded), best first, never touching the batches', () => {
  const V = [1, 2, 3, 4, 5, 6].map((i) => ({ id: 'v' + i, cefr: i % 2 ? 'B1' : 'B2', study_order: 10 - i }));
  V.push({ id: 'chk', cefr: 'B1', study_order: 0, check: 'doubt' }, { id: 'custom-1', cefr: 'B1', study_order: 0 });
  const data = { batches: [{ ids: ['v1'] }] };
  const p = { daily: { days: { '2026-12-08': 0 } } };
  eq(levelPool(V, data, p, 'B1').map((v) => v.id), ['v5', 'v3']);          // v1 is in a handed-out batch; check/custom left out; best study_order first
  const r = addLevelSet(p, V, data, 'B1', 1, '2026-12-08', 1);
  eq(r.set.ids, ['v5']); eq(p.daily.days, { '2026-12-08': 0 });             // batches untouched
  eq(levelPool(V, data, p, 'B1').map((v) => v.id), ['v3']);                 // not offered twice
  eq(addLevelSet(p, V, data, 'B1', 5, '2026-12-08', 2).set.ids, ['v3']);    // smaller than requested when the pool runs out
  eq(addLevelSet(p, V, data, 'B1', 5, '2026-12-08', 3).state, 'empty');
  eq(levelCounts(V, data, p), { B1: 0, B2: 3, C1: 0 });
  eq(setsOn(p, '2026-12-08').length, 2); eq(studiedSets(p, '2026-12-08'), []); eq(studiedSets(p, '2026-12-09').length, 2);
  ok(removeSet(p, r.set.id)); eq(levelPool(V, data, p, 'B1').map((v) => v.id), ['v5']);   // removing gives the words back
  eq(mergeSets([{ id: 'a', ids: ['x'] }], [{ id: 'a', ids: ['x'] }, { id: 'b', ids: ['y'] }]).map((x) => x.id), ['a', 'b']);
});
t('level sets: filter by word type and topic area, and a mixed set keeps phrases to ~40 %', () => {
  const V = [];
  for (let i = 0; i < 20; i++) V.push({ id: 'p' + i, cefr: 'B1', type: 'phrase', domain: 'medical', study_order: i });
  for (let i = 0; i < 20; i++) V.push({ id: 'n' + i, cefr: 'B1', type: i % 2 ? 'noun' : 'verb', domain: i < 10 ? 'work' : 'everyday', study_order: 100 + i });
  const none = { batches: [] };
  eq(levelPool(V, none, {}, { level: 'B1', type: 'verb' }).every((v) => v.type === 'verb'), true);
  eq(levelPool(V, none, {}, { level: 'B1', domain: 'work' }).every((v) => v.domain === 'work'), true);
  const mixed = pickWords(levelPool(V, none, {}, 'B1'), 10, 'all');
  eq(mixed.length, 10); eq(mixed.filter((v) => v.type === 'phrase').length, 4);          // phrases come first by order, capped at 40 %
  eq(pickWords(levelPool(V, none, {}, { level: 'B1', type: 'phrase' }), 10, 'phrase').length, 10);
  const few = [{ id: 'a', type: 'phrase', study_order: 1 }, { id: 'b', type: 'phrase', study_order: 2 }];
  eq(pickWords(few, 2, 'all').length, 2);                                                   // fills up with phrases when nothing else is left
  const p = {}; const r = addLevelSet(p, V, none, { level: 'B1', type: 'verb', domain: 'work' }, 30, '2026-12-08', 1);
  eq(r.set.ids.length, 5); eq(setLabel(r.set), 'B1 workplace verbs');
  eq(setLabel({ level: 'all', type: 'all', domain: 'all' }), 'Mixed set'); eq(setLabel({ level: 'B2', type: 'all' }), 'B2 set'); eq(setLabel({ level: 'C1' }), 'C1 set');
});
t('level sets: words from batches still to come can be picked, then that batch leaves them out', () => {
  const V = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, cefr: 'B1', study_order: i }));
  const data = { batches: [{ ids: ['a', 'b'] }, { ids: ['c', 'd'] }] };
  const p = { daily: { days: { '2026-12-08': 0 } } };                         // batch 1 handed out, batch 2 waiting
  eq(levelPool(V, data, p, 'B1').map((v) => v.id), ['c', 'd']);
  const r = addLevelSet(p, V, data, 'B1', 1, '2026-12-08', 1);
  eq(r.set.ids, ['c']);
  eq(resolveBatches(data, V, p)[1].words.map((w) => w.id), ['d']);           // not shown twice
  eq(resolveBatches(data, V, p)[0].words.map((w) => w.id), ['a', 'b']);      // handed-out batch untouched
});
t('level sets: counts work on the real data (nothing handed out yet, so every level has words)', () => {
  const c = levelCounts(vocab, dailyData, {});
  ok(['B1', 'B2', 'C1'].every((l) => Number.isInteger(c[l]) && c[l] > 100), JSON.stringify(c));
});
t('daily: backup merge keeps batches from both devices', () => {
  eq(mergeDays({ a: 0, b: [1, 2] }, { a: [0, 3], c: 4 }), { a: [0, 3], b: [1, 2], c: 4 });
  eq(mergeDays({ a: 0 }, { a: 0 }), { a: 0 });
});


// ---- word forms shown next to the headword ----
t('essential forms: nouns, verbs, adjectives', () => {
  eq(essentialForms({ type: 'noun', article: 'die', de: 'Wunde', plural: 'Wunden' }).map((f) => f.text), ['die Wunden']);
  eq(essentialForms({ type: 'noun', article: 'der', de: 'allergische Schock', plural: 'allergische Schocks' })[0].text, 'allergische Schocks');
  eq(essentialForms({ type: 'noun', article: 'das', de: 'Verständnis', plural: '–' })[0].text, 'no plural');
  eq(essentialForms({ type: 'noun', article: 'die', de: 'Nebenkosten', plural: 'Nebenkosten', plural_note: 'plural only' })[0].text, 'plural only');
  eq(essentialForms({ type: 'verb', praeteritum: 'fiel aus', partizip2: 'ausgefallen', auxiliary: 'sein' }).map((f) => f.text), ['fiel aus', 'ist ausgefallen']);
  eq(essentialForms({ type: 'verb', reflexive: true, praeteritum: 'entschied sich', partizip2: 'entschieden', auxiliary: 'haben' })[1].text, 'hat sich entschieden');
  eq(essentialForms({ type: 'verb', reflexive: true, praeteritum: 'beschwerte sich', partizip2: 'sich beschwert', auxiliary: 'haben' })[1].text, 'hat sich beschwert');
  eq(essentialForms({ type: 'adj', comparative: '— (usually ungraded)', superlative: '—' }), []);
  eq(essentialForms({ type: 'phrase' }), []);
  eq(articleClass('der'), 'art-der'); eq(articleClass('der/die'), '');
});
t('every reflexive verb gets one "sich" in its Perfekt', () => {
  vocab.filter((v) => v.type === 'verb' && v.reflexive).forEach((v) => {
    const perf = essentialForms(v).find((f) => f.label === 'Perf.');
    if (perf) ok((perf.text.match(/\bsich\b/g) || []).length === 1, v.id + ': ' + perf.text);
  });
});


// ---- Der · Die · Das drill ----
t('genus: only plain der/die/das single-word nouns are drilled', () => {
  ok(isDrillable({ type: 'noun', article: 'die', de: 'Wunde' }));
  ok(!isDrillable({ type: 'noun', article: 'der/die', de: 'Angestellte' }));
  ok(!isDrillable({ type: 'noun', article: 'die', de: 'Grüne Soße' }));
  ok(!isDrillable({ type: 'verb', de: 'gehen' }));
  ok(hasPlural({ plural: 'Wunden' })); ok(!hasPlural({ plural: '–' }));
});
t('genus: plural choices hold the right answer once, four different options', () => {
  let x = 0; const rand = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  for (const v of [{ de: 'Wunde', plural: 'Wunden' }, { de: 'Arzt', plural: 'Ärzte' }, { de: 'Bargeld', plural: '–' }, { de: 'Zimmer', plural: 'Zimmer' }]) {
    const c = pluralChoices(v, rand);
    eq(c.options.length, 4); eq(new Set(c.options).size, 4);
    eq(c.options.filter((o) => o === c.correct).length, 1);
  }
  eq(pluralChoices({ de: 'Bargeld', plural: '–' }).correct, NO_PLURAL);
  eq(umlaut('Arzt'), 'Ärzt'); eq(umlaut('Haus'), 'Häus'); eq(umlaut('Mutter'), 'Mütter');
});
t('genus: ending rules, with exceptions flagged', () => {
  eq(genderHint({ de: 'Zeitung', article: 'die' }).fits, true);
  eq(genderHint({ de: 'Mädchen', article: 'das' }).article, 'das');
  eq(genderHint({ de: 'Kollege', article: 'der' }).fits, false);   // -e is usually die: exception shown
  eq(genderHint({ de: 'Tisch', article: 'der' }), null);
});
t('genus: pool puts mistakes first, then new words by study order; answers are stored and merged', () => {
  const V = [
    { id: 'n1', type: 'noun', article: 'die', de: 'Wunde', study_order: 3 },
    { id: 'n2', type: 'noun', article: 'der', de: 'Arzt', study_order: 1 },
    { id: 'n3', type: 'noun', article: 'das', de: 'Bett', study_order: 2 },
    { id: 'v1', type: 'verb', de: 'gehen', study_order: 0 }];
  const p = {};
  recordGenus(p, 'n1', 'a', false, 10); recordGenus(p, 'n3', 'a', true, 5);
  eq(genusPool(V, p, null).map((v) => v.id), ['n1', 'n2', 'n3']);
  eq(p.genus.n1.a, [0, 1]);
  eq(mergeGenus({ n1: { a: [1, 0], p: [0, 0] } }, { n1: { a: [2, 1], p: [1, 0] }, n2: { a: [1, 0] } }).n1.a, [2, 1]);
  const prog = { srs: { n2: {} }, daily: { days: { '2026-12-08': 0 }, sets: [{ ids: ['n3'] }] } };
  eq([...seenIds(prog, { batches: [{ ids: ['n1'] }, { ids: ['x'] }] })].sort(), ['n1', 'n2', 'n3']);
  eq(genusPool(V, prog, { batches: [{ ids: ['n1'] }] }, { scope: 'seen' }).length, 3);
});
t('genus: every drillable noun in the data has a plural that is a word or –', () => vocab.filter(isDrillable).forEach((v) => {
  ok(v.plural === '–' || /^[A-ZÄÖÜ]|^[a-zA-Z]+-[A-ZÄÖÜ]/.test(v.plural), v.id + ' plural: ' + v.plural);
}));

t('genus: plural distractors follow the ending (no Kissenen, Kontoe, Prozesss, Kriteriume)', () => {
  const opts = (de, plural) => pluralChoices({ de, plural }).options;
  for (let k = 0; k < 20; k++) {
    ok(!opts('Kissen', 'Kissen').some((o) => /enen$|ene$|nn$/.test(o)), 'Kissen');
    ok(!opts('Wagen', 'Wagen').includes('Wägen'), 'Wägen is also correct');
    ok(!opts('Konto', 'Konten').some((o) => /Kontoe|Kontö|^Kontos$|^Konti$/.test(o)), 'Konto');
    ok(!opts('Prozess', 'Prozesse').some((o) => /sss/.test(o)), 'Prozess');
    ok(!opts('Kriterium', 'Kriterien').some((o) => /iume/.test(o)), 'Kriterium');
    ok(opts('Fitnessstudio', 'Fitnessstudios').length >= 3, 'triple letters in the word itself are fine');
  }
  const all = new Set(); for (let k = 0; k < 30; k++) opts('Kriterium', 'Kriterien').forEach((o) => all.add(o));
  ok(all.has('Kriteria') || all.has('Kriteriums'), 'Latin -um distractors');
});
t('genus: every drillable noun gets at least 2 options and no doubled endings', () => vocab.filter(isDrillable).forEach((v) => {
  const sg = v.de.trim();
  const c = pluralChoices(v);
  ok(c.options.length >= 2 && new Set(c.options).size === c.options.length, v.id + ' options');
  c.options.filter((o) => o !== c.correct).forEach((o) => {
    ok(!(/enen$/.test(o) && !/in$/.test(sg) && o !== sg + 'n') && !(/nn$/.test(o) && !/nn$/.test(sg)) && !(/ene$/.test(o) && /en$/.test(sg)), `${v.id} ${sg}: ${o}`);
  });
}));
t('genus: dashboard counts mistakes and undrilled own nouns', () => {
  const V = [{ id: 'n1', type: 'noun', article: 'die', de: 'Wunde' }, { id: 'n2', type: 'noun', article: 'der', de: 'Arzt' }, { id: 'n3', type: 'noun', article: 'das', de: 'Bett' }];
  const p = { srs: { n2: {}, n3: {} }, genus: {} };
  recordGenus(p, 'n1', 'a', false); recordGenus(p, 'n3', 'a', true);
  eq(genusTodo(V, p, null), { mistakes: 1, fresh: 1 });
});
t('reports: save, empty removes, merge keeps newer, text lists current Burmese', () => {
  const p = {};
  saveReport(p, 'w1', { fields: ['my', 'bogus'], fix: ' ပြင်ချက် ', note: '' }, 5);
  eq(p.reports.w1, { fields: ['my'], fix: 'ပြင်ချက်', note: '', t: 5 });
  eq(saveReport(p, 'w2', {}), null); ok(!p.reports.w2);
  eq(mergeReports({ w1: { t: 5, fields: ['my'] } }, { w1: { t: 9, fields: ['en'] }, w3: { t: 1, fields: [] } }).w1.fields, ['en']);
  const V = [{ id: 'w1', type: 'noun', article: 'die', de: 'Wunde', meaning_my: 'အနာ', meaning_en: 'wound' }];
  eq(reportList(p, V)[0].v.de, 'Wunde');
  const txt = reportsText(p, V, new Date('2026-12-08'));
  ok(txt.includes('die Wunde  [w1]') && txt.includes('Burmese now: အနာ') && txt.includes('Better: ပြင်ချက်') && txt.includes('"w1"'), txt);
  removeReport(p, 'w1'); eq(p.reports, {});
});

// ---- service worker precache list matches real files ----
const sw = readFileSync(path.join(root, 'sw.js'), 'utf8');
const listed = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter((p) => p && p !== '');
t('sw precache files exist', () => listed.forEach((p) => ok(existsSync(path.join(root, p)), 'missing ' + p)));
t('every js/data file is precached', () => {
  const need = ['js/app.js', 'js/store.js', 'js/text.js', 'js/search.js', 'js/cloze.js', 'js/srs.js', 'js/speech.js', 'js/daily.js', 'js/ui-daily.js', 'js/ui-practice.js', 'js/ui-dashboard.js', 'js/ui-vocab.js', 'js/ui-train.js', 'js/ui-dialogues.js', 'js/ui-speaking.js', 'js/ui-roleplay.js', 'js/ui-settings.js', 'js/genus.js', 'js/ui-genus.js', 'js/reports.js', 'js/texts.js', 'js/ui-texts.js', ...manifest.vocab_files.map((f) => f.slice(2)), manifest.dialogues_files[0].slice(2), manifest.speaking_file.slice(2), manifest.roleplays_file.slice(2), manifest.daily_file.slice(2), manifest.texts_file.slice(2)];
  need.forEach((p) => ok(listed.includes(p), 'not precached: ' + p));
});

// ---- December 2026: frequency re-order (layout 2), progress migration, plural-only nouns, C1 content ----
{
  const fv = Array.from({ length: 8 }, (_, i) => ({ id: 'v' + i, de: 'x' + i }));
  const legacy = { layout: 1, batches: [{ ids: ['v0', 'v1'] }, { ids: ['v2', 'v3'] }, { ids: ['v4', 'v5'] }, { ids: ['v6', 'v7'] }] };
  const fresh = { layout: 2, batch_size: 2, batches: [{ ids: ['v7', 'v2'] }, { ids: ['v0', 'v5'] }, { ids: ['v3', 'v6'] }, { ids: ['v1', 'v4'] }] };
  t('layout: missing layout is 1; old progress needs migration only when the file has a new layout', () => {
    eq(layoutOf({}), 1); eq(layoutOf(fresh), 2);
    ok(needsDailyMigration({ daily: { days: { '2026-12-01': 0 } } }, fresh));
    ok(!needsDailyMigration({ daily: { days: { '2026-12-01': 0 } } }, legacy));
    eq(legacyLayoutsNeeded({ daily: { days: { '2026-12-01': 0 } } }, fresh), [1]);
  });
  t('layout: batches handed out in the old order become "Batch N (old order)" sets; nothing is lost or repeated', () => {
    const p = { daily: { days: { '2026-12-01': [0, 1], '2026-12-03': 2 }, sets: [] }, srs: { v0: { reps: 2 } } };
    eq(migrateDaily(p, fresh, { 1: legacy }), 3);
    eq(p.daily.layout, 2); eq(p.daily.days, {});
    eq(p.daily.sets.map((s) => [s.label, s.date, s.ids]), [['Batch 1 (old order)', '2026-12-01', ['v0', 'v1']], ['Batch 2 (old order)', '2026-12-01', ['v2', 'v3']], ['Batch 3 (old order)', '2026-12-03', ['v4', 'v5']]]);
    eq(setLabel(p.daily.sets[0]), 'Batch 1 (old order)');
    eq(p.srs, { v0: { reps: 2 } }, 'srs untouched');
    const b = resolveBatches(fresh, fv, p);
    eq(b.map((x) => x.words.map((w) => w.id)), [['v7', 'v6']], 'only the 2 words not had yet remain, packed into one full batch');
    eq(migrateDaily(p, fresh, { 1: legacy }), 0, 'running twice changes nothing');
    ok(!needsDailyMigration(p, fresh));
  });
  t('layout: a fresh learner just gets the new layout', () => {
    const p = { daily: { days: {}, sets: [] } };
    eq(migrateDaily(p, fresh, {}), 0); eq(p.daily.layout, 2);
    eq(resolveBatches(fresh, fv, p).map((x) => x.words.map((w) => w.id)), [['v7', 'v2'], ['v0', 'v5'], ['v3', 'v6'], ['v1', 'v4']]);
  });
  t('batches: a handed-out batch keeps its exact words even if the file changes later', () => {
    const p = { daily: { days: {}, sets: [], layout: 2 } };
    const got = addBatch(p, resolveBatches(fresh, fv, p), '2026-12-08');
    eq(got, { state: 'new', index: 0 }); eq(p.daily.got[0], ['v7', 'v2']);
    const changed = { ...fresh, batches: [{ ids: ['v0', 'v1'] }, ...fresh.batches.slice(1)] };
    eq(resolveBatches(changed, fv, p)[0].words.map((w) => w.id), ['v7', 'v2']);
    ok(handedIds(p, changed).has('v7'));
    eq(removeLastBatch(p, '2026-12-08'), 0); ok(!(0 in p.daily.got), 'snapshot removed with the batch');
  });
  t('import: merging a backup from the old order waits as pending and is migrated, not mixed into new batch numbers', () => {
    const cur = defaultProgress(); cur.daily.layout = 2; cur.daily.days = { '2026-12-08': 0 }; cur.daily.got = { 0: ['v7', 'v2'] };
    const old = defaultProgress(); old.daily.days = { '2026-11-20': 0 };
    const out = validateAndImportProgress(JSON.stringify(old), cur, 'merge');
    eq(out.daily.days, { '2026-12-08': 0 }); eq(out.daily.pending.length, 1);
    ok(needsDailyMigration(out, fresh)); eq(legacyLayoutsNeeded(out, fresh), [1]);
    migrateDaily(out, fresh, { 1: legacy });
    eq(out.daily.days, { '2026-12-08': 0 }, 'current batches kept');
    eq(out.daily.sets.map((s) => s.ids), [['v0', 'v1']]); eq(out.daily.pending, []);
  });
}
t('genus: plural-only headwords (die Leukozyten, die Eltern) are not drilled as if "die" were their gender', () => {
  ok(!isDrillable({ type: 'noun', article: 'die', de: 'Leukozyten', plural: 'Leukozyten', plural_note: 'plural only' }));
  eq(essentialForms({ type: 'noun', article: 'die', de: 'Leukozyten', plural: 'Leukozyten', plural_note: 'plural only', singular: 'der Leukozyt' }).map((f) => f.text), ['plural only', 'der Leukozyt']);
  vocab.filter((v) => v.type === 'noun' && v.article === 'die' && v.plural === v.de && !/\s/.test(v.de)).forEach((v) => ok(v.plural_note === 'plural only', v.id + ' headword equals plural but not marked plural only'));
});
t('data: daily.json is layout 3 (ward words first, then frequency), a fresh start', () => {
  eq(dailyData.layout, 3); eq(dailyData.fresh_start, true);
  const first = new Set(dailyData.batches.slice(0, 20).flatMap((b) => b.ids));
  const gp = vocab.filter((v) => String(v.topic).startsWith('Grundpflege'));
  ok(gp.filter((v) => first.has(v.id)).length >= 40, 'Grundpflege words in the first 20 batches');
});
t('layout: fresh_start drops old batches and "old order" sets, keeps level sets and word progress', () => {
  const fs = { layout: 3, fresh_start: true, batch_size: 2, batches: [{ ids: ['v0', 'v1'] }, { ids: ['v2', 'v3'] }] };
  const p = { daily: { layout: 2, days: { '2026-12-08': 0 }, got: { 0: ['v5', 'v6'] }, sets: [{ id: 'old1-0', ids: ['v4'] }, { id: 'sx1', ids: ['v7'] }] }, srs: { v5: { reps: 1 } } };
  ok(needsDailyMigration(p, fs)); eq(legacyLayoutsNeeded(p, fs), []);
  eq(migrateDaily(p, fs, {}), -1);
  eq(p.daily.layout, 3); eq(p.daily.days, {}); eq(p.daily.sets.map((s) => s.id), ['sx1']); eq(p.srs, { v5: { reps: 1 } });
  ok(!needsDailyMigration(p, fs));
});
t('data: study_order follows the daily order', () => {
  const order = (dailyData.batches || []).flatMap((b) => b.ids);
  const so = new Map(vocab.map((v) => [v.id, v.study_order]));
  for (let i = 1; i < order.length; i++) ok(so.get(order[i - 1]) < so.get(order[i]), 'study_order not increasing at ' + order[i]);
});
t('data: every entry has a frequency score', () => vocab.forEach((v) => ok(typeof v.zipf === 'number' && v.zipf >= 0 && v.zipf < 8, v.id + ' zipf')));
t('speaking: every phrase has Burmese and an example; prompts have chunks', () => {
  const sp = J(manifest.speaking_file);
  const idsSp = new Set();
  sp.discourse.forEach((d) => { ok(d.de && d.en && d.my && d.example_de && d.category, d.id); ok(!idsSp.has(d.id), 'dup ' + d.id); idsSp.add(d.id); });
  sp.repair.forEach((r) => { ok(r.strategy && r.strategy_my && r.chunks.length, r.id); ok(!idsSp.has(r.id)); idsSp.add(r.id); });
  sp.prompts.forEach((p) => { ok(p.title && p.instruction && p.seconds > 0 && p.target_chunks.length, p.id); ok(!idsSp.has(p.id)); idsSp.add(p.id); });
});
t('dialogues: ids unique, every line has Burmese', () => {
  const s = new Set();
  dlg.forEach((d) => { ok(!s.has(d.id), d.id); s.add(d.id); d.lines.forEach((l) => ok(l.de && l.en && l.my, d.id + ' line')); });
});

// ---- Listening / Reading / Writing ----
t('texts: lookup finds inflected forms in the word list', () => {
  const map = buildLookup(vocab);
  ok(lookupWord(map, 'Patienten'), 'Patienten');
  ok(lookupWord(map, 'Vitalzeichen'), 'Vitalzeichen');
  ok(lookupWord(map, 'beschlossen'), 'Partizip II beschlossen');
  eq(lookupWord(map, 'Xyzzyq'), null);
});
t('texts: sentences, word count, phrase check', () => {
  eq(splitSentences('Guten Tag. Wie geht es Ihnen? Gut!'), ['Guten Tag.', 'Wie geht es Ihnen?', 'Gut!']);
  eq(wordCount('Ich habe den Dienst getauscht.'), 5);
  eq(chunkHits('Meines Erachtens ist das gut, zwar teuer, aber gut.', ['Meines Erachtens', 'zwar … aber', 'Ich schlage vor']).map((h) => h.hit), [true, true, false]);
});
t('texts: quiz keeps the best score, drafts and merge keep the newer record', () => {
  const p = {};
  recordQuiz(p, 'rt-01', 2, 3, 10); recordQuiz(p, 'rt-01', 1, 3, 20);
  eq(p.texts['rt-01'].best, [2, 3]);
  saveDraft(p, 'wt-01', 'Hallo', 30);
  eq(mergeTexts({ a: { t: 5, draft: 'alt' } }, { a: { t: 9, draft: 'neu' } }).a.draft, 'neu');
});
t('data: reading texts and writing tasks are complete', () => {
  const tx = J(manifest.texts_file);
  ok(tx.reading.length >= 40 && tx.writing.length >= 16, 'counts');
  ok(new Set(tx.reading.map((r) => r.domain)).size === 3, 'all three domains');
  ok(tx.reading.every((r) => r.questions.length >= 3 && r.glossary.length >= 4), 'each text: >= 3 questions, >= 4 glossary words');
  const seen = new Set();
  tx.reading.forEach((r) => {
    ok(!seen.has(r.id), r.id); seen.add(r.id);
    ok(r.title && r.title_my && r.paragraphs.length && r.summary_my && r.glossary.length, r.id + ' fields');
    r.questions.forEach((q) => ok(q.q && q.options.length >= 2 && q.answer >= 0 && q.answer < q.options.length && q.explain_my, r.id + ' question'));
    r.glossary.forEach((g) => ok(g.de && g.en && g.my, r.id + ' glossary'));
  });
  tx.writing.forEach((w) => {
    ok(!seen.has(w.id), w.id); seen.add(w.id);
    ok(w.task && w.model && w.chunks.length && w.words[0] < w.words[1], w.id + ' fields');
    ok(chunkHits(w.model, w.chunks).every((h) => h.hit), w.id + ': model text must use every target phrase');
    const n = wordCount(w.model); ok(n >= w.words[0] * 0.8 && n <= w.words[1] * 1.3, w.id + ' model length ' + n);
  });
});

t('data: outside-practice list and OR dialogues', () => {
  const tx = J(manifest.texts_file);
  ok(Array.isArray(tx.outside) && tx.outside.length >= 6, 'outside list');
  tx.outside.forEach((o) => { ok(o.name && o.kind && o.level && o.what_my && o.where, 'outside fields ' + o.name); ok(!o.url || /^https:\/\//.test(o.url), 'https only ' + o.name); });
  ok(dlg.length >= 24, 'dialogue count');
  ['dlg-015', 'dlg-016', 'dlg-017', 'dlg-018', 'dlg-019', 'dlg-020', 'dlg-021', 'dlg-022', 'dlg-023'].forEach((id) => ok(dlg.some((d) => d.id === id && d.domain === 'medical'), id));
});

t('vocab: textbook tags well-formed, textbook additions present', () => {
  vocab.forEach((v) => { if (v.textbooks !== undefined) ok(Array.isArray(v.textbooks) && v.textbooks.length && v.textbooks.every((b) => ['fokus', 'mib', 'linie1', 'fwt', 'kik', 'b1b2', 'mibpf', 'mibmed', 'tel', 'alten', 'dik', 'train'].includes(b)), v.id + ' textbooks'); });
  ok(vocab.filter((v) => (v.textbooks || []).length).length >= 900, 'textbook-tagged entries');
  ok(manifest.vocab_files.includes('./data/vocab/medical-20.json'), 'medical-20 in manifest');
});

t('level sets: Grundpflege and Care home areas pick the right medical topics', () => {
  const g = { domain: 'medical', topic: 'Grundpflege: Eating & Drinking' }, c = { domain: 'medical', topic: 'Care Home: Dementia Care' }, w = { domain: 'work', topic: 'Grundpflege' };
  ok(inArea(g, 'grundpflege') && !inArea(c, 'grundpflege') && !inArea(w, 'grundpflege'), 'grundpflege');
  ok(inArea(c, 'carehome') && !inArea(g, 'carehome'), 'carehome');
  ok(inArea(g, 'medical') && inArea(c, 'all') && inArea(w, undefined), 'medical/all');
  ok(SET_DOMAINS.some(([k]) => k === 'carehome'), 'Care home offered as a set area');
  const n = vocab.filter((v) => inArea(v, 'carehome')).length;
  ok(n >= 60, 'at least 60 care-home words in the data, got ' + n);
  ok(vocab.filter((v) => inArea(v, 'grundpflege')).length >= 300, 'Grundpflege words');
});
t('level sets: label names the area', () => { eq(setLabel({ level: 'B1', domain: 'carehome', type: 'noun' }), 'B1 care-home nouns'); eq(setLabel({ level: 'all', domain: 'grundpflege', type: 'all' }), 'Grundpflege set'); });

// ---- Ward German (data/ward.json, js/ward.js) ----
const ward = J('data/ward.json');
t('ward: ids unique, fields filled', () => {
  const seen = new Set();
  [...ward.abbreviations, ...ward.grammar, ...ward.registers].forEach((x) => { ok(x.id && !seen.has(x.id), 'dup/missing id ' + x.id); seen.add(x.id); });
  ward.abbreviations.forEach((a) => ['abbr', 'de', 'en', 'my', 'group'].forEach((k) => ok(String(a[k] || '').trim(), a.id + ' missing ' + k)));
  ward.registers.forEach((r) => ['situation', 'situation_my', 'patient', 'team', 'doku'].forEach((k) => ok(String(r[k] || '').trim(), r.id + ' missing ' + k)));
  ok(ward.abbreviations.length >= 80 && ward.grammar.length >= 8 && ward.registers.length >= 12, 'enough ward content');
});
t('ward: abbreviations not listed twice', () => { const s = new Set(); ward.abbreviations.forEach((a) => { ok(!s.has(a.abbr), 'twice: ' + a.abbr); s.add(a.abbr); }); });
t('ward: grammar drills are answerable', () => ward.grammar.forEach((g) => {
  ok(g.rule.length && g.examples.length >= 3 && g.drill.length >= 5, g.id + ' too short');
  g.drill.forEach((d, i) => {
    ok(d.options.length >= 2 && d.answer >= 0 && d.answer < d.options.length, `${g.id} #${i} answer out of range`);
    ok(new Set(d.options).size === d.options.length, `${g.id} #${i} duplicate option`);
    ok(d.explain_my && /[က-႟]/.test(d.explain_my), `${g.id} #${i} needs a Burmese explanation`);
  });
}));
t('ward: Burmese fields contain Burmese', () => [...ward.abbreviations.map((a) => a.my), ...ward.registers.map((r) => r.situation_my), ...ward.grammar.map((g) => g.rule_my)].forEach((m) => ok(/[က-႟]/.test(m), 'no Burmese: ' + m)));
t('numbers: parsing', () => { eq(numbersIn('135/85'), [135, 85]); eq(numbersIn('38,4'), [38.4]); eq(numbersIn('um 14:30'), [14, 30]); eq(numbersIn(''), []); });
t('numbers: grading', () => {
  ok(gradeNumbers('135 / 85', [135, 85]).ok); ok(!gradeNumbers('135', [135, 85]).ok); ok(!gradeNumbers('135 85 7', [135, 85]).ok);
  ok(gradeNumbers('38.4', [38.4]).ok); ok(!gradeNumbers('38,5', [38.4]).ok);
});
t('numbers: every kind says what it expects', () => {
  let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  VITAL_KINDS.forEach((k) => { for (let i = 0; i < 30; i++) { const it = makeVital(k.id, rand); ok(gradeNumbers(it.say, it.expect).ok, `${k.id}: "${it.say}" vs ${it.expect}`); } });
});
t('ward: results and abbreviation order', () => {
  const p = {};
  recordWard(p, 'gr-x', 4, 6, 1); recordWard(p, 'gr-x', 3, 6, 2); eq(p.ward['gr-x'].best, [4, 6]); eq(p.ward['gr-x'].last, [3, 6]);
  recordAbbr(p, 'ab-1', false, 3); recordAbbr(p, 'ab-2', true, 3);
  eq(abbrOrder([{ id: 'ab-2' }, { id: 'ab-3' }, { id: 'ab-1' }], p, () => 0.5).map((a) => a.id), ['ab-1', 'ab-3', 'ab-2']);
});
t('ward progress survives a backup merge', () => {
  const cur = defaultProgress(); cur.ward = { 'gr-a': { best: [6, 6], t: 5 } };
  const inc = defaultProgress(); inc.ward = { 'gr-a': { best: [2, 6], t: 1 }, 'ab-001': { k: 1, m: 0, t: 9 } };
  const out = validateAndImportProgress(JSON.stringify(inc), cur, 'merge');
  eq(out.ward['gr-a'].best, [6, 6]); eq(out.ward['ab-001'].k, 1);
});
t('due forecast and activity grid', () => {
  const now = new Date(2026, 11, 9, 15).getTime(); const day = 86400000;
  const p = { srs: { a: { dueAt: now - 3 * day }, b: { dueAt: now + day }, c: { dueAt: now + 30 * day }, d: { dueAt: 0 } }, dailyLog: { '2026-12-08': { reviews: 12 } } };
  eq(dueForecast(p, 7, now), [1, 1, 0, 0, 0, 0, 0]);
  const g = activityDays(p, 2, now); eq(g.length, 14); eq(g[13].date, '2026-12-09'); eq(g[12].reviews, 12);
});

// ---- search ----
{
  const all = J('data/manifest.json').vocab_files.flatMap((f) => J(f.slice(2)));
  const search = (q) => { const qq = makeQuery(q); return all.map((v) => [v, rankEntry(v, qq)]).filter(([, r]) => r >= 0).sort((a, b) => (a[1] - b[1]) || ((a[0].study_order ?? 99999) - (b[0].study_order ?? 99999))).map(([v]) => v); };
  const first = all.find((v) => v.type === 'noun' && /ü/.test(v.de) && v.article);
  t('search umlaut-free typing finds ü words', () => { const plain = first.de.replace(/ü/g, 'u'), ue = first.de.replace(/ü/g, 'ue'); ok(search(plain).includes(first), plain); ok(search(ue).includes(first), ue); ok(search(first.de.toUpperCase()).includes(first), 'upper'); });
  t('search article + noun is exact headword', () => eq(rankEntry(first, makeQuery(first.article + ' ' + first.de)), 0));
  t('search ß as ss', () => { const v = all.find((x) => /ß/.test(x.de)); ok(search(v.de.replace(/ß/g, 'ss')).includes(v)); });
  t('search headword ranks above examples', () => { const r = search('Bett'); ok(/bett/i.test(r[0].de), r[0].de); const exOnly = r.findIndex((v) => rankEntry(v, makeQuery('Bett')) === 9); const lastHead = r.map((v) => /bett/i.test(v.de)).lastIndexOf(true); ok(exOnly < 0 || exOnly > lastHead, 'example match before headword match'); });
  t('search spans every domain', () => { const doms = new Set(search('Patient').map((v) => v.domain)); ok(doms.size >= 2, [...doms].join()); });
  t('search Burmese and English meanings', () => { const v = all.find((x) => x.meaning_my && x.meaning_my.length > 3); ok(search(v.meaning_my).includes(v), 'my'); ok(search('nevertheless').some((x) => x.de === 'nichtsdestotrotz'), 'en'); });
  t('search no match / empty', () => { eq(search('zzqqxx').length, 0); eq(makeQuery('  '), null); });
  t('search abbreviation helper', () => { ok(textMatches('i.v.', ['i.v.', 'intravenös'])); ok(textMatches('intravenos', ['i.v.', 'intravenös'])); ok(!textMatches('xyz', ['i.v.'])); });
  t('search is fast', () => { const t0 = Date.now(); for (const q of ['b', 'be', 'bet', 'bett', 'kran', 'schmerz']) search(q); ok(Date.now() - t0 < 1500, String(Date.now() - t0)); });
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
