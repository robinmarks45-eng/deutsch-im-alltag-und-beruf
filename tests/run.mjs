// Node test runner (no dependencies):  node tests/run.mjs
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { gradeTyped, gradeHeadword, gradeDictation, norm } from '../js/text.js';
import { makeCloze } from '../js/cloze.js';
import { reviewCard, computeCardStatus, buildSession, pickMixedMode, isProductionMode } from '../js/srs.js';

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

// ---- service worker precache list matches real files ----
const sw = readFileSync(path.join(root, 'sw.js'), 'utf8');
const listed = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter((p) => p && p !== '');
t('sw precache files exist', () => listed.forEach((p) => ok(existsSync(path.join(root, p)), 'missing ' + p)));
t('every js/data file is precached', () => {
  const need = ['js/app.js', 'js/store.js', 'js/text.js', 'js/cloze.js', 'js/srs.js', 'js/speech.js', 'js/ui-dashboard.js', 'js/ui-vocab.js', 'js/ui-train.js', 'js/ui-dialogues.js', 'js/ui-speaking.js', 'js/ui-roleplay.js', 'js/ui-settings.js', ...manifest.vocab_files.map((f) => f.slice(2)), manifest.dialogues_files[0].slice(2), manifest.speaking_file.slice(2), manifest.roleplays_file.slice(2)];
  need.forEach((p) => ok(listed.includes(p), 'not precached: ' + p));
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
