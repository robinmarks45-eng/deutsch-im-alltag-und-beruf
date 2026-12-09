// Practice → Ward German: logic without DOM (tested in tests/run.mjs).
// Vital-sign number listening, number grading, per-item results, due forecast and activity grid.
import { todayKey } from './store.js';

const ri = (rand, a, b) => a + Math.floor(rand() * (b - a + 1));
const de1 = (x) => x.toFixed(1).replace('.', ','); // 38.4 -> "38,4"

/** The kinds of numbers a nurse hears on the ward. Values are realistic, never doses. */
export const VITAL_KINDS = [
  { id: 'rr', label: 'Blood pressure', hint: 'e.g. 135/85', make: (r) => { const s = ri(r, 9, 17) * 10 + ri(r, 0, 1) * 5; const d = ri(r, 10, 20) * 5; return { say: `Blutdruck ${s} zu ${d}.`, expect: [s, d] }; } },
  { id: 'puls', label: 'Pulse', hint: 'e.g. 92', make: (r) => { const p = ri(r, 48, 128); return { say: `Puls ${p}.`, expect: [p] }; } },
  { id: 'spo2', label: 'Saturation', hint: 'e.g. 94', make: (r) => { const p = ri(r, 86, 100); return { say: `Die Sättigung liegt bei ${p} Prozent.`, expect: [p] }; } },
  { id: 'temp', label: 'Temperature', hint: 'e.g. 38,4', make: (r) => { const t = ri(r, 356, 399) / 10; return { say: `Temperatur ${de1(t)} Grad.`, expect: [t] }; } },
  { id: 'bz', label: 'Blood glucose', hint: 'e.g. 145', make: (r) => { const b = ri(r, 55, 320); return { say: `Blutzucker ${b}.`, expect: [b] }; } },
  { id: 'af', label: 'Breathing rate', hint: 'e.g. 18', make: (r) => { const a = ri(r, 10, 32); return { say: `Atemfrequenz ${a} pro Minute.`, expect: [a] }; } },
  { id: 'nrs', label: 'Pain score', hint: 'e.g. 6', make: (r) => { const n = ri(r, 0, 10); return { say: `Die Patientin gibt Schmerzen von ${n} an.`, expect: [n] }; } },
  { id: 'zeit', label: 'Time', hint: 'e.g. 14:30', make: (r) => { const h = ri(r, 6, 22); const m = [0, 10, 15, 20, 30, 40, 45, 50][ri(r, 0, 7)]; return { say: `Um ${h}:${String(m).padStart(2, '0')} Uhr.`, expect: [h, m] }; } },
  { id: 'zimmer', label: 'Room and bed', hint: 'e.g. 17 2', make: (r) => { const z = ri(r, 1, 48); const b = ri(r, 1, 3); return { say: `Zimmer ${z}, Bett ${b}.`, expect: [z, b] }; } },
  { id: 'combo', label: 'Short handover', hint: 'all numbers in order', make: (r) => {
    const z = ri(r, 1, 30); const s = ri(r, 10, 16) * 10; const d = ri(r, 12, 19) * 5; const p = ri(r, 55, 115); const t = ri(r, 362, 392) / 10;
    return { say: `Zimmer ${z}: Blutdruck ${s} zu ${d}, Puls ${p}, Temperatur ${de1(t)} Grad.`, expect: [z, s, d, p, t] };
  } }
];

/** One item: kind id ('mix' = any) -> {kind, label, hint, say, expect}. */
export function makeVital(kindId = 'mix', rand = Math.random) {
  const pool = kindId === 'mix' ? VITAL_KINDS : VITAL_KINDS.filter((k) => k.id === kindId);
  const k = pool[Math.floor(rand() * pool.length)] || VITAL_KINDS[0];
  return { kind: k.id, label: k.label, hint: k.hint, ...k.make(rand) };
}

/** All numbers in a typed answer, in order. "135/85" -> [135, 85]; "38,4" and "38.4" -> [38.4]; "14:30" -> [14, 30]. */
export function numbersIn(text) {
  return (String(text || '').match(/\d+(?:[.,]\d+)?/g) || []).map((x) => parseFloat(x.replace(',', '.')));
}

/** Compare typed numbers with the expected ones. Returns {ok, got, parts:[{want, got, ok}]}. */
export function gradeNumbers(text, expect) {
  const got = numbersIn(text);
  const parts = expect.map((w, i) => ({ want: w, got: got[i], ok: got[i] !== undefined && Math.abs(got[i] - w) < 1e-9 }));
  return { ok: parts.every((p) => p.ok) && got.length === expect.length, got, parts };
}

/** Best result per item (grammar topic, 'nums'): keeps the best score, newest time. */
export function recordWard(progress, id, right, total, now = Date.now()) {
  progress.ward ||= {};
  const prev = progress.ward[id] || {};
  const better = !Array.isArray(prev.best) || right / total >= prev.best[0] / prev.best[1];
  progress.ward[id] = { ...prev, best: better ? [right, total] : prev.best, last: [right, total], t: now };
  return progress.ward[id];
}

/** Abbreviation flashcard: k = known count, m = missed count. Missed ones come first next time. */
export function recordAbbr(progress, id, known, now = Date.now()) {
  progress.ward ||= {};
  const r = progress.ward[id] || { k: 0, m: 0 };
  progress.ward[id] = { ...r, k: (r.k || 0) + (known ? 1 : 0), m: (r.m || 0) + (known ? 0 : 1), t: now };
  return progress.ward[id];
}

/** Order for an abbreviation round: missed more than known first, then never seen, then the rest. */
export function abbrOrder(list, progress, rand = Math.random) {
  const w = progress.ward || {};
  const score = (a) => { const r = w[a.id]; if (!r) return 1; return (r.m || 0) > (r.k || 0) ? 0 : 2; };
  return list.map((a) => [score(a), rand(), a]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map((x) => x[2]);
}

/** Words due per day for the next `days` days (index 0 = today, overdue included). Only learned words count. */
export function dueForecast(progress, days = 7, now = Date.now()) {
  const out = new Array(days).fill(0);
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  for (const rec of Object.values(progress.srs || {})) {
    if (!rec || !rec.dueAt) continue;
    const d = Math.max(0, Math.floor((rec.dueAt - start.getTime()) / 86400000));
    if (d < days) out[d]++;
  }
  return out;
}

/** Reviews per day for the last `weeks` weeks, oldest first, each {date, reviews}; ends today. */
export function activityDays(progress, weeks = 8, now = Date.now()) {
  const n = weeks * 7; const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - i);
    const key = todayKey(d.getTime());
    const rec = (progress.dailyLog || {})[key];
    out.push({ date: key, reviews: (rec && rec.reviews) || 0 });
  }
  return out;
}
