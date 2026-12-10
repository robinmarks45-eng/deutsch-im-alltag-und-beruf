// Vocabulary search: folding (case, ä/ae/a, ß/ss), relevance tiers and a per-entry key cache.
// Pure module, no DOM (unit-tested in Node).

const SEP = /[^\p{L}\p{M}\p{N}]+/gu;

/** Lower-case, NFC, punctuation → single spaces. */
function base(s) {
  return ' ' + String(s ?? '').normalize('NFC').toLowerCase().replace(SEP, ' ').trim() + ' ';
}
/** Two folded forms: plain vowels (ü→u) and the typed stand-ins (ü→ue). Both turn ß into ss. */
function forms(s) {
  const b = base(s);
  return [
    b.replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss'),
    b.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss'),
  ];
}

/** Query object, or null for an empty query. */
export function makeQuery(q) {
  const [a, b] = forms(q);
  const ta = a.trim();
  if (!ta) return null;
  return { a: ta, b: b.trim() };
}

// How well one field matches: 0 whole field, 1 starts the field, 2 starts a word, 3 inside a word, -1 none.
function fieldLevel(f, q) {
  let best = -1;
  for (let k = 0; k < 2; k++) {
    const s = f[k], t = k ? q.b : q.a;
    const i = s.indexOf(t);
    if (i < 0) continue;
    let lv;
    if (s === ' ' + t + ' ') lv = 0;
    else if (i === 1) lv = 1;
    else if (s.includes(' ' + t)) lv = 2;
    else lv = 3;
    if (best < 0 || lv < best) best = lv;
  }
  return best;
}
function bestLevel(fields, q) {
  let best = -1;
  for (const f of fields) {
    const lv = fieldLevel(f, q);
    if (lv >= 0 && (best < 0 || lv < best)) best = lv;
    if (best === 0) break;
  }
  return best;
}

// "to wash (sb); to bathe" → "wash", "bathe": so a one-word query can equal a whole meaning.
// Brackets go first: "(artery, pain, swelling)" is context, not a meaning.
function meaningParts(s) {
  return String(s || '').replace(/\([^)]*\)/g, ' ').split(/[၊။,;/]/)
    .map((p) => p.replace(/^\s*(to|sich)\s+/i, '').trim()).filter(Boolean);
}

const cache = new WeakMap();
function keysOf(v) {
  const sig = [v.de, v.article, v.meaning_en, v.meaning_my, v.example_de].join('\u0001');
  let k = cache.get(v);
  if (k && k.sig === sig) return k;
  const head = [v.de];
  if (v.article) head.push(v.article + ' ' + v.de);
  k = {
    sig,
    head: head.map(forms),
    forms: [v.plural, v.praeteritum, v.partizip2, v.comparative, v.superlative, v.singular, ...(v.alternatives || [])]
      .filter((x) => x && x !== '–' && x !== '-').map(forms),
    mean: [v.meaning_en, v.meaning_my, ...meaningParts(v.meaning_en), ...meaningParts(v.meaning_my)].filter(Boolean).map(forms),
    misc: [v.topic, ...(v.collocations || []).map((c) => c && c.phrase)].filter(Boolean).map(forms),
    ex: [v.example_de, v.example_en, v.example_my].filter(Boolean).map(forms),
  };
  cache.set(v, k);
  return k;
}

/**
 * Relevance rank of entry v for query q (lower is better), or -1 when it does not match.
 * 0 headword exact · 1 headword prefix · 2 word in headword · 3 word form (plural, Partizip …)
 * 4 a whole meaning · 5 meaning word start · 6 inside a headword (compounds) · 7 inside a meaning
 * 8 topic or collocation · 9 example sentence only.
 */
export function rankEntry(v, q) {
  if (!q) return 0;
  const k = keysOf(v);
  const h = bestLevel(k.head, q);
  if (h >= 0 && h <= 2) return h;
  const f = bestLevel(k.forms, q);
  if (f >= 0 && f <= 2) return 3;
  const m = bestLevel(k.mean, q);
  if (m === 0) return 4;
  if (m === 1 || m === 2) return 5;
  if (h === 3 || f === 3) return 6;
  if (m === 3) return 7;
  if (bestLevel(k.misc, q) >= 0) return 8;
  if (bestLevel(k.ex, q) >= 0) return 9;
  return -1;
}

/** Whether any of the strings contains the query (folded). For small lists such as abbreviations. */
export function textMatches(q, strings) {
  const qq = typeof q === 'string' ? makeQuery(q) : q;
  if (!qq) return true;
  return strings.some((s) => s && fieldLevel(forms(s), qq) >= 0);
}

/** Build the search keys ahead of time (idle moments), so the first keystroke is not the slow one. */
export function warmSearch(list, chunk = 800) {
  let i = 0;
  const idle = globalThis.requestIdleCallback || ((fn) => setTimeout(fn, 30));
  const step = () => {
    const end = Math.min(list.length, i + chunk);
    for (; i < end; i++) keysOf(list[i]);
    if (i < list.length) idle(step);
  };
  idle(step);
}
