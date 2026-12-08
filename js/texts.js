// Listening / Reading / Writing: pure logic (no DOM) so it can be tested with Node.
//
// data/texts.json = {reading: [{id, domain, cefr, title, title_my, paragraphs[], summary_my, glossary[], questions[]}],
//                    writing: [{id, domain, cefr, title, title_my, task, words:[min,max], chunks[], model}]}
// progress.texts = { <text id>: { best: [right, total], t, draft } }  (merged in backups, newer wins)

const ENDINGS = ['', 'e', 'en', 'n', 'er', 'es', 's', 'em', 'nen', 'ern'];

function keyOf(s) {
  return String(s || '').toLowerCase().replace(/^(der|die|das|sich)\s+/, '').replace(/[.,;:!?…"„“()]/g, '').trim();
}

/** Index of single-word forms → vocab id: headword, plural, Präteritum, Partizip II (multi-word headwords are skipped). */
export function buildLookup(allVocab) {
  const map = new Map();
  const put = (form, id) => { const k = keyOf(form); if (k && !/\s/.test(k) && !map.has(k)) map.set(k, id); };
  (allVocab || []).forEach((v) => {
    put(v.de, v.id);
    if (v.type === 'noun' && v.plural && v.plural !== '–') put(v.plural, v.id);
    if (v.type === 'verb') {
      put(String(v.partizip2 || '').split('/')[0], v.id);
      put(String(v.praeteritum || '').split('/')[0].trim().split(/\s+/)[0], v.id);
    }
  });
  return map;
}

/** Find the vocab id for a word as it appears in a text ("Patienten" → Patient). null when not in the list. */
export function lookupWord(map, token) {
  const w = keyOf(token);
  if (!w) return null;
  if (map.has(w)) return map.get(w);
  for (const end of ENDINGS.slice(1)) {
    if (w.length > end.length + 2 && w.endsWith(end) && map.has(w.slice(0, -end.length))) return map.get(w.slice(0, -end.length));
  }
  for (const end of ENDINGS.slice(1)) if (map.has(w + end)) return map.get(w + end);
  return null;
}

/** Split a paragraph into sentences for line-by-line listening. */
export function splitSentences(text) {
  return String(text || '')
    .split(/\n+/)
    .flatMap((p) => p.match(/[^.!?…]+(?:[.!?…]+["“”]?|$)/g) || [])
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

export function wordCount(text) {
  return (String(text || '').match(/[A-Za-zÄÖÜäöüß0-9-]+/g) || []).length;
}

const normC = (s) => String(s || '').toLowerCase().replace(/[.,;:!?"„“()]/g, ' ').replace(/\s+/g, ' ').trim();
/** Which target chunks occur in a text ("…" splits a chunk into parts that must all occur). */
export function chunkHits(text, chunks) {
  const t = normC(text);
  return (chunks || []).map((c) => ({ chunk: c, hit: c.split('…').map(normC).filter(Boolean).every((p) => t.includes(p)) }));
}

/** Store a quiz result; keeps the best score. Returns the record. */
export function recordQuiz(progress, id, right, total, now = Date.now()) {
  if (!progress.texts || typeof progress.texts !== 'object') progress.texts = {};
  const r = progress.texts[id] || (progress.texts[id] = {});
  if (!Array.isArray(r.best) || right > r.best[0]) r.best = [right, total];
  r.t = now;
  return r;
}

export function saveDraft(progress, id, draft, now = Date.now()) {
  if (!progress.texts || typeof progress.texts !== 'object') progress.texts = {};
  const r = progress.texts[id] || (progress.texts[id] = {});
  r.draft = String(draft || '').slice(0, 5000);
  r.t = now;
  return r;
}

/** Backup import: per text keep the newer record. */
export function mergeTexts(a, b) {
  const out = { ...(a || {}) };
  for (const [id, r] of Object.entries(b || {})) if (r && (!out[id] || (r.t || 0) > (out[id].t || 0))) out[id] = r;
  return out;
}
