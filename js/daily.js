// Daily 30: pure logic (no DOM) so it can be tested with Node.
//
// data/daily.json holds ordered batches of word ids. progress.daily.days maps a calendar date
// (yyyy-mm-dd) to the batch(es) handed out that day: a batch index, or a list of indexes when more than
// one was added on the same day (older saves hold a single number; both forms are read).
// A batch is handed out only when the learner presses an "Add" button, so opening the page or skipping
// a day never uses one up, and there is no limit of one batch per day.

export const DEFAULT_BATCH_SIZE = 30;

function idsOfBatch(b) {
  return Array.isArray(b) ? b : b && Array.isArray(b.ids) ? b.ids : [];
}
/** Layout number of a daily.json (files without one are layout 1, the original priority order). */
export function layoutOf(data) {
  return data && Number.isInteger(data.layout) ? data.layout : 1;
}

/**
 * Turn daily.json into [{index, words}].
 * Batches already handed out keep exactly the words they had (`progress.daily.got[index]`, saved when the batch
 * was added; older saves without it fall back to the file's batch). Every other word that is not in a level set
 * is packed, in file order, into the following batches, so a batch that is still to come is always full
 * (words a level set took earlier no longer leave holes) and ids that no longer exist are dropped.
 */
export function resolveBatches(data, allVocab, progress) {
  const d = (progress && progress.daily) || {};
  const inSets = new Set((d.sets || []).flatMap((s) => (s && s.ids) || []));
  const byId = new Map(allVocab.map((v) => [v.id, v]));
  const raw = data && Array.isArray(data.batches) ? data.batches : [];
  const size = (data && data.batch_size) || DEFAULT_BATCH_SIZE;
  const got = d.got || {};
  const handed = new Set(Object.values(d.days || {}).flatMap(indexesOf));
  const next = handed.size ? Math.max(...handed) + 1 : 0;
  const out = [];
  const used = new Set();
  for (let i = 0; i < next; i++) {
    const ids = Array.isArray(got[i]) ? got[i] : idsOfBatch(raw[i]).filter((id) => !inSets.has(id));
    ids.forEach((id) => used.add(id));
    out.push({ index: i, words: ids.map((id) => byId.get(id)).filter(Boolean) });
  }
  const pool = raw.flatMap(idsOfBatch).filter((id) => !used.has(id) && !inSets.has(id) && byId.has(id));
  // Each later batch keeps the size it has in the file (so nothing moves when no word was taken early).
  let k = 0;
  for (let j = next; k < pool.length; j++) {
    const n = j < raw.length ? idsOfBatch(raw[j]).filter((id) => byId.has(id)).length || size : size;
    out.push({ index: out.length, words: pool.slice(k, k + n).map((id) => byId.get(id)) });
    k += n;
  }
  return out;
}

/** Ids of every batch already handed out (for level sets and the Der · Die · Das drill). */
export function handedIds(progress, data) {
  const d = (progress && progress.daily) || {};
  const got = d.got || {};
  const raw = data && Array.isArray(data.batches) ? data.batches : [];
  const inSets = new Set((d.sets || []).flatMap((s) => (s && s.ids) || []));
  const out = new Set();
  new Set(Object.values(d.days || {}).flatMap(indexesOf)).forEach((i) => {
    (Array.isArray(got[i]) ? got[i] : idsOfBatch(raw[i]).filter((id) => !inSets.has(id))).forEach((id) => out.add(id));
  });
  return out;
}

// ---- Layout changes (batches re-ordered, e.g. by frequency) ----
// progress.daily.days holds batch POSITIONS, which only mean something for the layout they were made with.
// When data/daily.json has a new `layout`, every batch handed out under the old layout becomes a set
// "Batch N (old order)" with exactly its words (from progress.daily.got, or data/daily-legacy-<layout>.json),
// dated the day it was added. Then days start again for the new layout. SRS, notes, genus and reports are
// stored per word id and are not touched. Backups from an older layout that are merged in later wait in
// progress.daily.pending and are converted the same way.
// If daily.json says `fresh_start: true`, the old batches are not kept as sets: all words go back into the new
// order (word progress per id is kept). migrateDaily then returns minus the number of old-order sets removed.

function jobsOf(progress, data) {
  const d = (progress && progress.daily) || {};
  const jobs = [];
  const cur = Number.isInteger(d.layout) ? d.layout : 1;
  if (cur !== layoutOf(data)) jobs.push({ layout: cur, days: d.days || {}, got: d.got || {} });
  (Array.isArray(d.pending) ? d.pending : []).forEach((p) => p && jobs.push({ layout: p.layout || 1, days: p.days || {}, got: p.got || {} }));
  return jobs;
}

export function needsDailyMigration(progress, data) {
  return jobsOf(progress, data).length > 0;
}

/** Old layouts whose batch list is needed to migrate (handed-out batches without a saved word list). */
export function legacyLayoutsNeeded(progress, data) {
  const out = new Set();
  if (data && data.fresh_start) return [];
  jobsOf(progress, data).forEach((j) => {
    if (Object.values(j.days).flatMap(indexesOf).some((i) => !Array.isArray(j.got[i]))) out.add(j.layout);
  });
  return [...out];
}

/**
 * Convert batches handed out under older layouts into sets. legacyByLayout: {1: <daily-legacy-1.json>}.
 * Returns the number of batches moved. Safe to run twice (set ids are fixed).
 */
export function migrateDaily(progress, data, legacyByLayout = {}) {
  const jobs = jobsOf(progress, data);
  if (!progress.daily || typeof progress.daily !== 'object') progress.daily = { days: {}, sets: [] };
  const d = progress.daily;
  const target = layoutOf(data);
  if ((Number.isInteger(d.layout) ? d.layout : 1) !== target) { d.days = {}; d.got = {}; }
  d.pending = [];
  d.layout = target;
  let sets = setsOf(progress);
  if (data && data.fresh_start && jobs.length) {
    // A full re-sort: the batches of every older order are dropped (also the "Batch N (old order)" sets made by an
    // earlier re-sort); the words go back into the queue. Level sets the learner picked stay. Progress per word stays.
    const before = sets.length;
    sets = sets.filter((s) => !/^old\d+-/.test(String(s.id)));
    d.sets = sets;
    return -(before - sets.length) || 0;
  }
  const inSets = new Set(sets.flatMap((s) => s.ids || []));
  const haveSet = new Set(sets.map((s) => s.id));
  let moved = 0;
  for (const job of jobs) {
    const legacy = legacyByLayout[job.layout];
    const firstDate = new Map();
    Object.entries(job.days).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .forEach(([date, v]) => indexesOf(v).forEach((i) => { if (!firstDate.has(i)) firstDate.set(i, date); }));
    [...firstDate.entries()].sort((a, b) => a[0] - b[0]).forEach(([i, date]) => {
      const sid = `old${job.layout}-${i}`;
      if (haveSet.has(sid)) return;
      const src = Array.isArray(job.got[i]) ? job.got[i] : legacy && Array.isArray(legacy.batches) ? idsOfBatch(legacy.batches[i]) : [];
      const ids = src.filter((id) => !inSets.has(id));
      if (!ids.length) return;
      ids.forEach((id) => inSets.add(id));
      sets.push({ id: sid, date, level: 'all', type: 'all', domain: 'all', ids, label: `Batch ${i + 1} (old order)` });
      haveSet.add(sid);
      moved++;
    });
  }
  return moved;
}

/** The batch indexes stored for one day, as a list (accepts a number or a list). */
export function indexesOf(value) {
  if (Array.isArray(value)) return value.filter((i) => Number.isInteger(i));
  return Number.isInteger(value) ? [value] : [];
}

function daysOf(progress) {
  if (!progress.daily || typeof progress.daily !== 'object') progress.daily = { days: {} };
  if (!progress.daily.days || typeof progress.daily.days !== 'object') progress.daily.days = {};
  return progress.daily.days;
}

function nextIndex(days) {
  const used = Object.values(days).flatMap(indexesOf);
  return used.length ? Math.max(...used) + 1 : 0;
}

/** Batches handed out on `today`, oldest first: [index, ...]. */
export function todayBatches(progress, today) {
  const days = (progress && progress.daily && progress.daily.days) || {};
  return indexesOf(days[today]);
}

/**
 * Look at what the Add button would hand out, WITHOUT handing it out.
 *  'empty' no batches defined | 'ready' {index} the next batch | 'finished' every batch was used
 */
export function peekNext(progress, batchCount) {
  if (batchCount === 0) return { state: 'empty', index: null };
  const next = nextIndex((progress && progress.daily && progress.daily.days) || {});
  return next >= batchCount ? { state: 'finished', index: null } : { state: 'ready', index: next };
}

/**
 * Hand out the next batch for `today`. Can be called any number of times a day.
 * Returns {state:'new', index} (caller should save progress), or {state:'finished'|'empty', index:null}.
 */
export function addBatch(progress, batches, today) {
  const days = daysOf(progress);
  const batchCount = Array.isArray(batches) ? batches.length : batches;
  if (batchCount === 0) return { state: 'empty', index: null };
  const next = nextIndex(days);
  if (next >= batchCount) return { state: 'finished', index: null };
  days[today] = [...indexesOf(days[today]), next];
  // Pass the resolved batches to keep the exact words of this batch, whatever happens to the file later.
  if (Array.isArray(batches) && batches[next]) {
    if (!progress.daily.got || typeof progress.daily.got !== 'object') progress.daily.got = {};
    progress.daily.got[next] = batches[next].words.map((v) => v.id);
  }
  return { state: 'new', index: next };
}

/**
 * Take back the newest batch added today (a mis-tap). Only the last one can be removed, so the order of
 * batches never gets holes. Returns the removed index, or null when nothing was added today.
 */
export function removeLastBatch(progress, today) {
  const days = daysOf(progress);
  const list = indexesOf(days[today]);
  if (!list.length) return null;
  const removed = list.pop();
  if (progress.daily.got) delete progress.daily.got[removed];
  if (list.length === 0) delete days[today];
  else days[today] = list.length === 1 ? list[0] : list;
  return removed;
}

/** Batches seen on earlier days, oldest first, one entry per batch: [{date, index}]. */
export function studiedBatches(progress, today) {
  const days = (progress.daily && progress.daily.days) || {};
  const seen = new Set();
  const out = [];
  Object.entries(days)
    .filter(([date]) => date !== today)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .forEach(([date, value]) => indexesOf(value).forEach((index) => { if (!seen.has(index)) { seen.add(index); out.push({ date, index }); } }));
  return out;
}

/** Merge two date → batch(es) maps (backup import): keeps every batch from both, no duplicates. */
/** Merge two saved word lists of handed-out batches (same layout): keeps the existing list for an index. */
export function mergeGot(a, b) {
  const out = { ...(a || {}) };
  for (const [i, ids] of Object.entries(b || {})) if (!Array.isArray(out[i]) && Array.isArray(ids)) out[i] = ids;
  return out;
}

export function mergeDays(a, b) {
  const out = { ...a };
  for (const [date, value] of Object.entries(b || {})) {
    const merged = [...new Set([...indexesOf(out[date]), ...indexesOf(value)])].sort((x, y) => x - y);
    if (merged.length) out[date] = merged.length === 1 ? merged[0] : merged;
  }
  return out;
}

// ---- Level sets: extra sets of 30 picked by CEFR level, kept apart from the numbered batches ----
//
// progress.daily.sets = [{id, date, level, ids}]. They never touch data/daily.json or progress.daily.days.
// Words come from every entry the learner has not had yet: not in a batch that was already handed out and
// not in an earlier level set, most useful first (study_order: tier, then level, then frequency).
// A word taken from a batch that is still waiting is left out of that batch later (resolveBatches), so it
// never turns up twice; that batch is then simply a little shorter.
// Entries with a noted doubt (`check`) and the learner's own entries are left out, as for the batches.

function setsOf(progress) {
  if (!progress.daily || typeof progress.daily !== 'object') progress.daily = { days: {} };
  if (!Array.isArray(progress.daily.sets)) progress.daily.sets = [];
  return progress.daily.sets;
}

export const SET_TYPES = [['all', 'Any'], ['noun', 'Nouns'], ['verb', 'Verbs'], ['adj', 'Adjectives'], ['phrase', 'Phrases']];
export const SET_DOMAINS = [['all', 'Any'], ['everyday', 'Everyday'], ['work', 'Workplace'], ['medical', 'Nursing'], ['grundpflege', 'Grundpflege'], ['carehome', 'Care home']];
const TYPE_WORD = { noun: 'nouns', verb: 'verbs', adj: 'adjectives', phrase: 'phrases' };
const DOMAIN_WORD = { everyday: 'everyday', work: 'workplace', medical: 'nursing', grundpflege: 'Grundpflege', carehome: 'care-home' };

/** Topic areas: the three domains, plus two narrower groups inside nursing (by topic name). */
export function inArea(v, domain) {
  if (!domain || domain === 'all') return true;
  if (domain === 'grundpflege') return v.domain === 'medical' && String(v.topic || '').startsWith('Grundpflege');
  if (domain === 'carehome') return v.domain === 'medical' && String(v.topic || '').startsWith('Care Home');
  return v.domain === domain;
}

/** A filter may be a level string ('B1') or {level, type, domain}; 'all' or missing means no restriction. */
function norm(filter) {
  const f = typeof filter === 'string' ? { level: filter } : (filter || {});
  return { level: f.level || 'all', type: f.type || 'all', domain: f.domain || 'all' };
}

/** Short name of a set, e.g. "B1 verbs", "B2 nursing nouns", "Mixed set". */
export function setLabel(set) {
  if (set && set.label) return set.label;
  const f = norm(set);
  const parts = [f.level !== 'all' ? f.level : '', DOMAIN_WORD[f.domain] || '', TYPE_WORD[f.type] || ''].filter(Boolean);
  if (!parts.length) return 'Mixed set';
  return parts.join(' ') + (f.type === 'all' ? ' set' : '');
}

/** Words that a level set may still draw from, best first. */
export function levelPool(allVocab, dailyData, progress, filter) {
  const f = norm(filter);
  const taken = handedIds(progress, dailyData);
  ((progress.daily && progress.daily.sets) || []).forEach((s) => (s.ids || []).forEach((id) => taken.add(id)));
  return allVocab
    .filter((v) => (f.level === 'all' || v.cefr === f.level) && (f.type === 'all' || v.type === f.type) && inArea(v, f.domain)
      && !taken.has(v.id) && !v.check && !String(v.id).startsWith('custom-'))
    .sort((a, b) => (a.study_order ?? 99999) - (b.study_order ?? 99999));
}

/** How many words are left per level: {B1: n, B2: n, C1: n}, optionally within a type / domain. */
export function levelCounts(allVocab, dailyData, progress, levels = ['B1', 'B2', 'C1'], rest = {}) {
  const out = {};
  levels.forEach((l) => { out[l] = levelPool(allVocab, dailyData, progress, { ...rest, level: l }).length; });
  return out;
}

/**
 * Take `size` words from a pool (best first). With no type chosen the set is mixed like the numbered batches:
 * phrases make up at most ~40 %, filled up with more phrases only if there are not enough other words.
 */
export function pickWords(pool, size, type = 'all') {
  if (type !== 'all') return pool.slice(0, size);
  const maxPhrases = Math.floor(size * 0.4);
  const out = []; const skipped = [];
  let ph = 0;
  for (const v of pool) {
    if (out.length >= size) break;
    if (v.type === 'phrase') { if (ph < maxPhrases) { out.push(v); ph++; } else skipped.push(v); } else out.push(v);
  }
  for (const v of skipped) { if (out.length >= size) break; out.push(v); }
  return out;
}

/** Create a set from the next `size` words that match the filter. Returns {state:'new', set} or {state:'empty'}. */
export function addLevelSet(progress, allVocab, dailyData, filter, size, today, now = Date.now()) {
  const f = norm(filter);
  const picked = pickWords(levelPool(allVocab, dailyData, progress, f), size, f.type);
  if (!picked.length) return { state: 'empty', set: null };
  const set = { id: 's' + now.toString(36) + setsOf(progress).length, date: today, level: f.level, type: f.type, domain: f.domain, ids: picked.map((v) => v.id) };
  setsOf(progress).push(set);
  return { state: 'new', set };
}

export function removeSet(progress, id) {
  const sets = setsOf(progress);
  const i = sets.findIndex((s) => s.id === id);
  if (i < 0) return false;
  sets.splice(i, 1);
  return true;
}

export function setsOn(progress, today) {
  return ((progress.daily && progress.daily.sets) || []).filter((s) => s && s.date === today);
}

/** Level sets from earlier days, oldest first. */
export function studiedSets(progress, today) {
  return ((progress.daily && progress.daily.sets) || []).filter((s) => s && s.date !== today);
}

/** Resolve a set's ids to vocab entries (ids that no longer exist are dropped). */
export function setWords(set, allVocab) {
  const byId = new Map(allVocab.map((v) => [v.id, v]));
  return (set.ids || []).map((id) => byId.get(id)).filter(Boolean);
}

/** Union of two set lists by id (backup import). */
export function mergeSets(a, b) {
  const out = Array.isArray(a) ? a.slice() : [];
  const have = new Set(out.map((s) => s.id));
  (Array.isArray(b) ? b : []).forEach((s) => { if (s && s.id && Array.isArray(s.ids) && !have.has(s.id)) { out.push(s); have.add(s.id); } });
  return out;
}
