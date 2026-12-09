// Persistence: one JSON blob in localStorage, plus export / import. The API key is never exported.
import { esc } from './text.js';
import { mergeDays, mergeSets, mergeGot } from './daily.js';
import { mergeGenus } from './genus.js';
import { mergeReports } from './reports.js';
import { mergeTexts } from './texts.js';
export { esc };

export const STORAGE_KEY = 'dab_progress_v1';
export const SCHEMA_VERSION = 1;

export function todayKey(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function defaultProgress() {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      theme: 'auto',          // 'auto' | 'light' | 'dark'
      showBurmese: true,
      dailyTarget: 20,        // reviews per day
      newPerDay: 8,           // new words introduced per day
      ttsRate: 0.9,
      aiConfig: {
        provider: 'openai',   // 'openai' | 'gemini'
        endpoint: 'https://api.openai.com/v1/chat/completions',
        model: 'gpt-4o-mini',
        apiKey: ''
      }
    },
    srs: {},
    favorites: [],
    notes: {},
    reviewedLocal: {},        // id -> true : marked as checked by the learner herself
    customVocab: [],
    dailyLog: {},             // yyyy-mm-dd -> {reviews, newSeen, routine:{}}
    daily: { days: {}, sets: [], got: {}, pending: [] }, // Daily 30 page (layout: which data/daily.json layout the batch numbers refer to; got: words of each handed-out batch): days: yyyy-mm-dd -> batch index (or list of indexes); sets: extra sets picked by level
    dialogues: {},            // id -> {count, last}
    roleplay: {},             // id -> {count, last, best}
    genus: {},                // Der·Die·Das drill: id -> {a:[right,wrong], p:[right,wrong], t}
    texts: {},                // Listening / Reading / Writing: id -> {best:[right,total], draft, t}
    reports: {},              // mistake reports: id -> {fields:[], fix, note, t}
    ward: {},                 // Practice → Ward German: grammar topic / abbreviation / 'nums' -> {best:[right,total] | k,m, t}
    streak: { current: 0, lastActiveDate: null },
    lastExport: 0
  };
}

function mergeWithDefaults(parsed) {
  const def = defaultProgress();
  const p = parsed && typeof parsed === 'object' ? parsed : {};
  return {
    ...def,
    ...p,
    settings: {
      ...def.settings,
      ...(p.settings || {}),
      aiConfig: { ...def.settings.aiConfig, ...((p.settings && p.settings.aiConfig) || {}) }
    },
    srs: p.srs && typeof p.srs === 'object' ? p.srs : {},
    favorites: Array.isArray(p.favorites) ? p.favorites : [],
    notes: p.notes && typeof p.notes === 'object' ? p.notes : {},
    reviewedLocal: p.reviewedLocal && typeof p.reviewedLocal === 'object' ? p.reviewedLocal : {},
    customVocab: Array.isArray(p.customVocab) ? p.customVocab : [],
    dailyLog: p.dailyLog && typeof p.dailyLog === 'object' ? p.dailyLog : {},
    daily: {
      days: p.daily && p.daily.days && typeof p.daily.days === 'object' ? p.daily.days : {},
      sets: p.daily && Array.isArray(p.daily.sets) ? p.daily.sets.filter((x) => x && x.id && Array.isArray(x.ids)) : [],
      got: p.daily && p.daily.got && typeof p.daily.got === 'object' && !Array.isArray(p.daily.got) ? p.daily.got : {},
      pending: p.daily && Array.isArray(p.daily.pending) ? p.daily.pending : [],
      ...(p.daily && Number.isInteger(p.daily.layout) ? { layout: p.daily.layout } : {})
    },
    dialogues: p.dialogues && typeof p.dialogues === 'object' ? p.dialogues : {},
    roleplay: p.roleplay && typeof p.roleplay === 'object' ? p.roleplay : {},
    genus: p.genus && typeof p.genus === 'object' ? p.genus : {},
    reports: p.reports && typeof p.reports === 'object' && !Array.isArray(p.reports) ? p.reports : {},
    texts: p.texts && typeof p.texts === 'object' && !Array.isArray(p.texts) ? p.texts : {},
    ward: p.ward && typeof p.ward === 'object' && !Array.isArray(p.ward) ? p.ward : {},
    streak: p.streak && typeof p.streak === 'object' ? { ...def.streak, ...p.streak } : def.streak
  };
}

export function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultProgress();
    return mergeWithDefaults(JSON.parse(raw));
  } catch (e) {
    console.warn('Could not read saved progress, starting fresh:', e);
    return defaultProgress();
  }
}

let saveFailed = false;
export function saveProgress(prog) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prog));
    saveFailed = false;
    return true;
  } catch (e) {
    // Private mode, blocked storage or full quota. The app keeps working in memory.
    if (!saveFailed) console.warn('Could not save progress:', e);
    saveFailed = true;
    return false;
  }
}
export function lastSaveFailed() { return saveFailed; }

/** Log learning activity for today and update the streak. opts.isNew counts a first-time word. */
export function recordActivity(prog, count = 1, opts = {}) {
  const today = todayKey();
  const log = (prog.dailyLog[today] ||= { reviews: 0, newSeen: 0, routine: {} });
  log.reviews += count;
  if (opts.isNew) log.newSeen = (log.newSeen || 0) + 1;

  if (prog.streak.lastActiveDate !== today) {
    const y = new Date();
    y.setDate(y.getDate() - 1);
    prog.streak.current = prog.streak.lastActiveDate === todayKey(y.getTime()) ? prog.streak.current + 1 : 1;
    prog.streak.lastActiveDate = today;
  }
  saveProgress(prog);
}

/** Current streak, counting a missed "today" as still alive until midnight. */
export function currentStreak(prog) {
  const last = prog.streak.lastActiveDate;
  if (!last) return 0;
  const y = new Date(); y.setDate(y.getDate() - 1);
  return last === todayKey() || last === todayKey(y.getTime()) ? prog.streak.current : 0;
}

export function exportProgressJSON(prog) {
  const safe = JSON.parse(JSON.stringify(prog));
  safe.settings.aiConfig.apiKey = '';
  safe.lastExport = Date.now();
  prog.lastExport = safe.lastExport;
  saveProgress(prog);
  const payload = { app: 'deutsch-im-alltag-und-beruf', exportedAt: new Date().toISOString(), data: safe };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `deutsch-alltag-beruf-backup-${todayKey()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

/**
 * Validate and import a backup. Returns the new progress object (caller assigns it).
 * Accepts both the wrapped format {app, data} and a bare progress object (older backups).
 */
export function validateAndImportProgress(rawText, currentProg, mode = 'merge') {
  let parsed;
  try { parsed = JSON.parse(rawText); } catch { throw new Error('This file is not valid JSON.'); }
  const incomingRaw = parsed && parsed.app === 'deutsch-im-alltag-und-beruf' && parsed.data ? parsed.data : parsed;
  if (!incomingRaw || typeof incomingRaw !== 'object' || typeof incomingRaw.srs !== 'object' || incomingRaw.srs === null) {
    throw new Error('This file is not a progress backup from this app (no review data found).');
  }
  if (typeof incomingRaw.schemaVersion === 'number' && incomingRaw.schemaVersion > SCHEMA_VERSION) {
    throw new Error('This backup comes from a newer version of the app.');
  }
  const incoming = mergeWithDefaults(incomingRaw);
  const keepAi = currentProg.settings.aiConfig;
  if (mode === 'dry') return incoming; // validation only: nothing is saved

  if (mode === 'replace') {
    incoming.settings.aiConfig = keepAi;
    saveProgress(incoming);
    return incoming;
  }

  const out = JSON.parse(JSON.stringify(currentProg));
  for (const [id, rec] of Object.entries(incoming.srs)) {
    if (!out.srs[id] || (rec.lastReviewed || 0) > (out.srs[id].lastReviewed || 0)) out.srs[id] = rec;
  }
  out.favorites = Array.from(new Set([...out.favorites, ...incoming.favorites]));
  Object.assign(out.notes, incoming.notes);
  Object.assign(out.reviewedLocal, incoming.reviewedLocal);
  Object.assign(out.dialogues, incoming.dialogues);
  Object.assign(out.roleplay, incoming.roleplay);
  const have = new Set(out.customVocab.map((x) => x.id));
  incoming.customVocab.forEach((x) => { if (x && x.id && !have.has(x.id)) out.customVocab.push(x); });
  for (const [k, l] of Object.entries(incoming.dailyLog)) {
    const cur = out.dailyLog[k];
    if (!cur || (l.reviews || 0) > (cur.reviews || 0)) out.dailyLog[k] = l;
  }
  // Batch numbers only mean something within one layout of data/daily.json; an older backup waits in
  // daily.pending and is turned into "Batch N (old order)" sets by migrateDaily.
  const layoutOf = (d) => (Number.isInteger(d.layout) ? d.layout : 1);
  if (layoutOf(out.daily) === layoutOf(incoming.daily)) {
    out.daily.days = mergeDays(out.daily.days, incoming.daily.days);
    out.daily.got = mergeGot(out.daily.got, incoming.daily.got);
  } else if (Object.keys(incoming.daily.days).length) {
    out.daily.pending = [...(out.daily.pending || []), { layout: layoutOf(incoming.daily), days: incoming.daily.days, got: incoming.daily.got }];
  }
  (incoming.daily.pending || []).forEach((p) => out.daily.pending.push(p));
  out.daily.sets = mergeSets(out.daily.sets, incoming.daily.sets);
  out.genus = mergeGenus(out.genus, incoming.genus);
  out.reports = mergeReports(out.reports, incoming.reports);
  out.texts = mergeTexts(out.texts, incoming.texts);
  out.ward = mergeTexts(out.ward, incoming.ward); // same rule: the newer record per id wins
  if ((incoming.streak.lastActiveDate || '') > (out.streak.lastActiveDate || '')) out.streak = incoming.streak;
  saveProgress(out);
  return out;
}

export function resetProgress(prog) {
  const fresh = defaultProgress();
  fresh.settings = prog.settings; // keep preferences and the locally stored key
  Object.keys(prog).forEach((k) => delete prog[k]);
  Object.assign(prog, fresh);
  saveProgress(prog);
}
