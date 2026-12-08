// Daily 30: pure logic (no DOM) so it can be tested with Node.
//
// data/daily.json holds ordered batches of word ids. progress.daily.days maps a calendar date
// (yyyy-mm-dd) to the batch(es) handed out that day: a batch index, or a list of indexes when more than
// one was added on the same day (older saves hold a single number; both forms are read).
// A batch is handed out only when the learner presses an "Add" button, so opening the page or skipping
// a day never uses one up, and there is no limit of one batch per day.

export const DEFAULT_BATCH_SIZE = 30;

/**
 * Turn daily.json into [{index, words}], dropping ids that no longer exist.
 * With `progress`, words the learner already got in a level set are dropped too: a level set only takes words
 * that were in no batch at that time, so such a word can only sit in a batch appended later; it is not shown twice.
 */
export function resolveBatches(data, allVocab, progress) {
  const inSets = new Set(((progress && progress.daily && progress.daily.sets) || []).flatMap((s) => (s && s.ids) || []));
  const byId = new Map(allVocab.filter((v) => !inSets.has(v.id)).map((v) => [v.id, v]));
  const raw = data && Array.isArray(data.batches) ? data.batches : [];
  return raw.map((b, index) => {
    const ids = Array.isArray(b) ? b : b && Array.isArray(b.ids) ? b.ids : [];
    return { index, words: ids.map((id) => byId.get(id)).filter(Boolean) };
  });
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
export function addBatch(progress, batchCount, today) {
  const days = daysOf(progress);
  if (batchCount === 0) return { state: 'empty', index: null };
  const next = nextIndex(days);
  if (next >= batchCount) return { state: 'finished', index: null };
  days[today] = [...indexesOf(days[today]), next];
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
export const SET_DOMAINS = [['all', 'Any'], ['everyday', 'Everyday'], ['work', 'Workplace'], ['medical', 'Nursing']];
const TYPE_WORD = { noun: 'nouns', verb: 'verbs', adj: 'adjectives', phrase: 'phrases' };
const DOMAIN_WORD = { everyday: 'everyday', work: 'workplace', medical: 'nursing' };

/** A filter may be a level string ('B1') or {level, type, domain}; 'all' or missing means no restriction. */
function norm(filter) {
  const f = typeof filter === 'string' ? { level: filter } : (filter || {});
  return { level: f.level || 'all', type: f.type || 'all', domain: f.domain || 'all' };
}

/** Short name of a set, e.g. "B1 verbs", "B2 nursing nouns", "Mixed set". */
export function setLabel(set) {
  const f = norm(set);
  const parts = [f.level !== 'all' ? f.level : '', DOMAIN_WORD[f.domain] || '', TYPE_WORD[f.type] || ''].filter(Boolean);
  if (!parts.length) return 'Mixed set';
  return parts.join(' ') + (f.type === 'all' ? ' set' : '');
}

/** Words that a level set may still draw from, best first. */
export function levelPool(allVocab, dailyData, progress, filter) {
  const f = norm(filter);
  const taken = new Set();
  const handed = new Set(Object.values((progress.daily && progress.daily.days) || {}).flatMap(indexesOf));
  ((dailyData && dailyData.batches) || []).forEach((b, i) => {
    if (handed.has(i)) (Array.isArray(b) ? b : (b && b.ids) || []).forEach((id) => taken.add(id));
  });
  ((progress.daily && progress.daily.sets) || []).forEach((s) => (s.ids || []).forEach((id) => taken.add(id)));
  return allVocab
    .filter((v) => (f.level === 'all' || v.cefr === f.level) && (f.type === 'all' || v.type === f.type) && (f.domain === 'all' || v.domain === f.domain)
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
