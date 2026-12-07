// SM-2-inspired spaced repetition with a strict PRODUCTION mastery rule. Pure logic, no DOM (unit-tested in Node).
// States: 'new' | 'learning' | 'due' | 'weak' | 'mastered'
// A word becomes 'mastered' ONLY after >= 3 successful PRODUCTION reviews across separate spaced days (interval >= 7 days).
// Recognition-only reviews can move 'new' -> 'learning', never to 'mastered'.

const DAY_MS = 24 * 60 * 60 * 1000;

function dayStamp(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getCardRecord(prog, id) {
  return prog.srs[id] || {
    state: 'new',
    ease: 2.5,
    intervalDays: 0,
    reps: 0,
    prodReps: 0,
    lapses: 0,
    dueAt: 0,
    lastReviewed: 0,
    lastProdDay: null
  };
}

export function computeCardStatus(prog, id, now = Date.now()) {
  const rec = prog.srs[id];
  if (!rec || (rec.reps === 0 && rec.lapses === 0)) return 'new';
  if (rec.state === 'weak') return 'weak';
  if (rec.prodReps >= 3 && rec.intervalDays >= 7 && rec.dueAt > now) {
    return 'mastered';
  }
  if (rec.dueAt > 0 && rec.dueAt <= now) {
    return 'due';
  }
  return 'learning';
}

// rating: 'again' | 'hard' | 'good' | 'easy'
// isProduction: true for Meaning->DE, Cloze, Dictation, Sentence-building, Phrase->Situation; false for DE->Meaning recognition
export function reviewCard(prog, id, rating, isProduction, now = Date.now()) {
  const rec = { ...getCardRecord(prog, id) };
  const today = dayStamp(now);
  const prevWasDue = rec.dueAt === 0 || now >= rec.dueAt;
  const sameDayCram = rec.lastReviewed > 0 && dayStamp(rec.lastReviewed) === today && !prevWasDue && rec.state !== 'weak';

  rec.lastReviewed = now;

  if (rating === 'again') {
    rec.lapses += 1;
    rec.reps = 0;
    rec.prodReps = Math.max(0, rec.prodReps - 1);
    rec.ease = Math.max(1.3, +(rec.ease - 0.25).toFixed(2));
    rec.intervalDays = 0.25; // review again in ~6 hours
    rec.state = 'weak';
    rec.dueAt = now + rec.intervalDays * DAY_MS;
  } else {
    // Allow clearing 'weak' or advancing normally, but prevent same-day cramming from inflating spaced interval/prodReps
    if (sameDayCram) {
      if (isProduction && rec.lastProdDay !== today) {
        rec.prodReps += 1;
        rec.lastProdDay = today;
      }
      prog.srs[id] = rec;
      return rec;
    }

    rec.reps += 1;
    if (isProduction && rec.lastProdDay !== today) {
      rec.prodReps += 1;
      rec.lastProdDay = today;
    }

    if (rating === 'hard') {
      rec.ease = Math.max(1.3, +(rec.ease - 0.1).toFixed(2));
      rec.intervalDays = rec.intervalDays < 1 ? 1 : Math.max(1, Math.round(rec.intervalDays * 1.2));
    } else if (rating === 'good') {
      // Gentle ease recovery so a previously weak word can eventually graduate cleanly
      if (rec.ease < 2.2) rec.ease = Math.min(2.2, +(rec.ease + 0.08).toFixed(2));
      if (rec.intervalDays < 1) rec.intervalDays = 1;
      else if (rec.intervalDays < 3) rec.intervalDays = 3;
      else rec.intervalDays = Math.round(rec.intervalDays * rec.ease);
    } else if (rating === 'easy') {
      rec.ease = Math.min(2.9, +(rec.ease + 0.15).toFixed(2));
      rec.intervalDays = rec.intervalDays < 1 ? 3 : Math.round(rec.intervalDays * rec.ease * 1.25);
    }

    // Recognition alone caps interval at 4 days so learner must still produce to master
    if (!isProduction && rec.prodReps < 3) {
      rec.intervalDays = Math.min(rec.intervalDays, 4);
    }

    rec.dueAt = now + rec.intervalDays * DAY_MS;

    if (rec.prodReps >= 3 && rec.intervalDays >= 7) {
      rec.state = 'mastered';
    } else if (rec.state === 'weak' && rec.reps < 2) {
      // Require 2 successful recalls after a lapse before leaving 'weak'
      rec.state = 'weak';
    } else {
      rec.state = 'learning';
    }
  }

  prog.srs[id] = rec;
  return rec;
}

export function summarizeVocabStates(vocabList, prog) {
  const counts = { new: 0, learning: 0, due: 0, weak: 0, mastered: 0 };
  const weakItems = [];
  const dueItems = [];
  const now = Date.now();

  for (const item of vocabList) {
    const st = computeCardStatus(prog, item.id, now);
    counts[st] += 1;
    if (st === 'weak') weakItems.push(item);
    if (st === 'due' || st === 'weak') dueItems.push(item);
  }
  return { counts, weakItems, dueItems };
}

// ---------------------------------------------------------------------------------------------
// Exercise types. Only exercises where the learner has to PRODUCE the German form count towards
// mastery. Recognition (flip card, multiple choice, re-ordering ready-made chunks) never does.
export const PRODUCTION_MODES = new Set(['recall', 'cloze', 'dictation', 'speak']);
export function isProductionMode(mode) { return PRODUCTION_MODES.has(mode); }

const LADDER_WORD = ['recall', 'cloze', 'dictation', 'recall', 'cloze'];
const LADDER_PHRASE = ['speak', 'cloze', 'dictation', 'speak', 'cloze'];

/** Exercise chosen automatically ("Mixed" mode): new words are introduced by a flip card, then production only. */
export function pickMixedMode(rec, item, { tts = true } = {}) {
  if (!rec || (rec.reps === 0 && rec.lapses === 0)) return 'flashcard';
  const ladder = item.type === 'phrase' ? LADDER_PHRASE : LADDER_WORD;
  const mode = ladder[(rec.reps + rec.lapses) % ladder.length];
  if (mode === 'dictation' && !tts) return 'cloze';
  return mode;
}

/** Which rating buttons make sense after an auto-graded answer. First entry is the suggested one. */
export function ratingChoices(result) {
  if (result === 'exact') return [['good', 'Good'], ['easy', 'Easy'], ['hard', 'Hard']];
  if (result === 'near') return [['hard', 'Hard'], ['good', 'Good (typo only)'], ['again', 'Again']];
  if (result === 'wrong') return [['again', 'Again'], ['hard', 'Hard (typo only)']];
  return [['again', 'Again'], ['hard', 'Hard'], ['good', 'Good'], ['easy', 'Easy']]; // self-rated
}

/**
 * Build a session queue (array of entry ids).
 * scope: 'daily' (due + weak, then new up to the daily limit) | 'weak' | 'new' | 'extra' (5 more new words)
 *        | 'all' | 'everyday' | 'work' | 'medical' (random practice from that pool)
 */
export function buildSession({ vocab, progress, scope = 'daily', now = Date.now(), newLimit = 8, newDoneToday = 0, size = 20, rand = Math.random }) {
  const status = (v) => computeCardStatus(progress, v.id, now);
  const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
  const isNew = (v) => status(v) === 'new';
  // New words are introduced in 'study order' (most useful first); entries without one keep their file order.
  const byOrder = (list) => list.map((v, i) => [v, i]).sort((a, b) => ((a[0].study_order ?? 99999) - (b[0].study_order ?? 99999)) || (a[1] - b[1])).map((x) => x[0]);
  const dueFirst = (list) => list.slice().sort((a, b) => ((progress.srs[a.id]?.dueAt) || 0) - ((progress.srs[b.id]?.dueAt) || 0));

  if (scope === 'daily') {
    const due = dueFirst(vocab.filter((v) => { const s = status(v); return s === 'due' || s === 'weak'; }));
    const room = Math.max(0, size - due.length);
    const fresh = byOrder(vocab.filter(isNew)).slice(0, Math.min(Math.max(0, newLimit - newDoneToday), room));
    return [...due.slice(0, size), ...fresh].map((v) => v.id);
  }
  if (scope === 'weak') return shuffle(vocab.filter((v) => status(v) === 'weak')).map((v) => v.id);
  if (scope === 'new') return byOrder(vocab.filter(isNew)).slice(0, Math.max(0, newLimit - newDoneToday)).map((v) => v.id);
  if (scope === 'extra') return byOrder(vocab.filter(isNew)).slice(0, 5).map((v) => v.id);
  const pool = ['everyday', 'work', 'medical'].includes(scope) ? vocab.filter((v) => v.domain === scope) : vocab;
  return shuffle(pool).slice(0, size).map((v) => v.id);
}

/** Numbers behind the dashboard buttons. */
export function dailyCounts({ vocab, progress, now = Date.now(), newLimit = 8, newDoneToday = 0 }) {
  let due = 0, weak = 0, fresh = 0;
  for (const v of vocab) {
    const s = computeCardStatus(progress, v.id, now);
    if (s === 'due') due++; else if (s === 'weak') weak++; else if (s === 'new') fresh++;
  }
  return { due, weak, newAvailable: Math.min(fresh, Math.max(0, newLimit - newDoneToday)), fresh };
}
