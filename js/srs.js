// SM-2-inspired SRS with strict PRODUCTION mastery rule:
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

export function normalizeGerman(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:„“"'()–—…]/g, '')
    .replace(/\s+/g, ' ');
}

export function checkGermanAnswer(userInput, targetDe, article = '') {
  const u = normalizeGerman(userInput);
  const t = normalizeGerman(targetDe);
  const withArt = article ? normalizeGerman(`${article} ${targetDe}`) : '';
  if (!u) return { match: 'empty' };
  if (u === t || (withArt && u === withArt)) return { match: 'exact' };
  const fold = s => s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  if (fold(u) === fold(t) || (withArt && fold(u) === fold(withArt))) {
    return { match: 'close', note: 'Matches meaning — watch umlauts (ä/ö/ü) or ß spelling.' };
  }
  return { match: 'diff' };
}
