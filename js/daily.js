// Daily 30: pure logic (no DOM) so it can be tested with Node.
//
// data/daily.json holds ordered batches of word ids. progress.daily.days maps a calendar date
// (yyyy-mm-dd) to the batch shown that day. The next batch is handed out only on a day the
// learner presses "Get today's words" on the Daily page, so skipped days (and merely opening the page) never use up batches.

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

/**
 * Make sure today has a batch. Returns {state, index}:
 *  'empty'    no batches defined yet
 *  'new'      a batch was assigned just now (caller should save progress)
 *  'ok'       today already had one
 *  'finished' every batch was used on earlier days
 */
export function ensureToday(progress, batchCount, today) {
  if (!progress.daily || typeof progress.daily !== 'object') progress.daily = { days: {} };
  if (!progress.daily.days || typeof progress.daily.days !== 'object') progress.daily.days = {};
  const days = progress.daily.days;
  if (batchCount === 0) return { state: 'empty', index: null };
  if (today in days) return { state: 'ok', index: days[today] };
  const used = Object.values(days).filter((i) => Number.isInteger(i));
  const next = used.length ? Math.max(...used) + 1 : 0;
  if (next >= batchCount) return { state: 'finished', index: null };
  days[today] = next;
  return { state: 'new', index: next };
}

/**
 * Look at today WITHOUT handing out a batch (opening the page must not use one up).
 *  'empty' | 'ok' (today already has a batch) | 'ready' (a batch is waiting, learner must press the button) | 'finished'
 * ensureToday() is what the button calls to actually hand the batch out.
 */
export function peekToday(progress, batchCount, today) {
  const days = (progress && progress.daily && progress.daily.days) || {};
  if (batchCount === 0) return { state: 'empty', index: null };
  if (today in days) return { state: 'ok', index: days[today] };
  const used = Object.values(days).filter((i) => Number.isInteger(i));
  const next = used.length ? Math.max(...used) + 1 : 0;
  return next >= batchCount ? { state: 'finished', index: null } : { state: 'ready', index: next };
}

/** Batches seen on earlier days, oldest first, one entry per batch: [{date, index}]. */
export function studiedBatches(progress, today) {
  const days = (progress.daily && progress.daily.days) || {};
  const seen = new Set();
  const out = [];
  Object.entries(days)
    .filter(([date, idx]) => date !== today && Number.isInteger(idx))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .forEach(([date, index]) => { if (!seen.has(index)) { seen.add(index); out.push({ date, index }); } });
  return out;
}
