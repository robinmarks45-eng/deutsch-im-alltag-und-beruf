// Daily 30: pure logic (no DOM) so it can be tested with Node.
//
// data/daily.json holds ordered batches of word ids. progress.daily.days maps a calendar date
// (yyyy-mm-dd) to the batch(es) handed out that day: a batch index, or a list of indexes when more than
// one was added on the same day (older saves hold a single number; both forms are read).
// A batch is handed out only when the learner presses an "Add" button, so opening the page or skipping
// a day never uses one up, and there is no limit of one batch per day.

export const DEFAULT_BATCH_SIZE = 30;

/** Turn daily.json into [{index, words}], dropping ids that no longer exist. */
export function resolveBatches(data, allVocab) {
  const byId = new Map(allVocab.map((v) => [v.id, v]));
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
