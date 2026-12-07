// Pure text helpers: normalising and grading typed German answers. No DOM access (unit-tested in Node).

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Case-insensitive comparison form: no quotes, punctuation, ellipsis or double spaces. */
export function norm(s) {
  return String(s ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[„“”"'’‘.,!?;:()–—…]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** ae/oe/ue/ss stand-ins for ä/ö/ü/ß, used only to decide "almost right". */
export function fold(s) {
  return norm(s).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
}

export function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/**
 * Grade a typed answer against one or more accepted forms.
 * @returns {{result:'exact'|'near'|'wrong'|'empty', note:string, expected:string}}
 */
export function gradeTyped(answer, accepted) {
  const list = (Array.isArray(accepted) ? accepted : [accepted]).filter(Boolean);
  const a = norm(answer);
  if (!a) return { result: 'empty', note: '', expected: list[0] || '' };
  let best = null;
  for (const exp of list) {
    const e = norm(exp);
    if (a === e) return { result: 'exact', note: '', expected: exp };
    if (fold(a) === fold(e)) best = best || { result: 'near', note: 'Check ä / ö / ü / ß – they matter in writing.', expected: exp };
    else {
      const maxErr = e.length > 25 ? 2 : 1;
      if (e.length >= 5 && levenshtein(fold(a), fold(e)) <= maxErr) best = best || { result: 'near', note: 'Almost – check the spelling.', expected: exp };
    }
  }
  return best || { result: 'wrong', note: '', expected: list[0] || '' };
}

/** Grade the headword of an entry, giving targeted feedback for missing article / "sich". */
export function gradeHeadword(answer, item) {
  const hw = headword(item);
  const base = String(hw).replace(/…/g, '').trim();
  const r = gradeTyped(answer, base);
  if (r.result !== 'wrong') return { ...r, expected: hw };
  if (item.type === 'noun' && item.article && gradeTyped(answer, item.de).result !== 'wrong') {
    return { result: 'near', note: `Nouns need their article: ${hw}`, expected: hw };
  }
  if (item.type === 'verb' && /^sich /.test(item.de) && gradeTyped(answer, item.de.replace(/^sich /, '')).result !== 'wrong') {
    return { result: 'near', note: 'This verb is reflexive – include “sich”.', expected: hw };
  }
  return { ...r, expected: hw };
}

/** What a learner should be able to produce for an entry (article included for nouns). */
export function headword(item) {
  return item.type === 'noun' && item.article ? `${item.article} ${item.de}` : item.de;
}

/** Word-level comparison for dictation: one {w, ok} per expected word. */
export function wordDiff(answer, expected) {
  const a = norm(answer).split(' ').filter(Boolean);
  const e = norm(expected).split(' ').filter(Boolean);
  const dp = Array.from({ length: e.length + 1 }, () => new Array(a.length + 1).fill(0));
  for (let i = e.length - 1; i >= 0; i--)
    for (let j = a.length - 1; j >= 0; j--)
      dp[i][j] = e[i] === a[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < e.length) {
    if (j < a.length && e[i] === a[j]) { out.push({ w: e[i], ok: true }); i++; j++; }
    else if (j < a.length && dp[i][j + 1] >= dp[i + 1][j]) j++;
    else { out.push({ w: e[i], ok: false }); i++; }
  }
  return out;
}

export function gradeDictation(answer, expected) {
  const a = norm(answer);
  if (!a) return { result: 'empty', pct: 0, diff: [] };
  const diff = wordDiff(answer, expected);
  const ok = diff.filter((d) => d.ok).length;
  const pct = diff.length ? Math.round((ok / diff.length) * 100) : 0;
  if (a === norm(expected)) return { result: 'exact', pct: 100, diff };
  if (fold(a) === fold(expected)) return { result: 'near', pct: 100, diff };
  return { result: pct >= 85 ? 'near' : 'wrong', pct, diff };
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
