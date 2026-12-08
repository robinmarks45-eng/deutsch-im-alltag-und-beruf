// Der · Die · Das + plural drill: pure logic (no DOM) so it can be tested with Node.
//
// progress.genus = { <vocab id>: { a: [right, wrong], p: [right, wrong], t: lastTimestamp } }
//   a = article answers, p = plural answers. Nothing else in progress is touched.

export const ARTICLES = ['der', 'die', 'das'];
export const NO_PLURAL = 'kein Plural';

/** Nouns that can be drilled: a plain der/die/das article (not "der/die") and a one-word headword. */
export function isDrillable(v) {
  return !!v && v.type === 'noun' && ARTICLES.includes(String(v.article || '').trim()) && !!v.de && !/\s/.test(v.de.trim());
}

/** Has a real plural form to ask for (not "–"). */
export function hasPlural(v) {
  const p = String(v.plural || '').trim();
  return !!p && p !== '–' && p !== '-';
}

/** Ids the learner has already met: practised in Train, or in a Daily batch / level set already handed out. */
export function seenIds(progress, dailyData) {
  const out = new Set(Object.keys((progress && progress.srs) || {}));
  const days = (progress && progress.daily && progress.daily.days) || {};
  const handed = new Set(Object.values(days).flatMap((x) => (Array.isArray(x) ? x : [x])).filter(Number.isInteger));
  ((dailyData && dailyData.batches) || []).forEach((b, i) => {
    if (handed.has(i)) (Array.isArray(b) ? b : (b && b.ids) || []).forEach((id) => out.add(id));
  });
  ((progress && progress.daily && progress.daily.sets) || []).forEach((s) => (s.ids || []).forEach((id) => out.add(id)));
  return out;
}

/**
 * Nouns for a drill. filter: {scope: 'seen'|'all', domain: 'all'|..., level: 'all'|'B1'...}
 * Order: mistakes first (more wrong than right), then never asked (best study_order first),
 * then the rest, least recently asked first.
 */
export function genusPool(allVocab, progress, dailyData, filter = {}) {
  const f = { scope: 'all', domain: 'all', level: 'all', ...filter };
  const seen = f.scope === 'seen' ? seenIds(progress, dailyData) : null;
  const st = (progress && progress.genus) || {};
  const score = (v) => {
    const s = st[v.id];
    if (!s) return [1, v.study_order ?? 99999];
    const wrong = ((s.a && s.a[1]) || 0) + ((s.p && s.p[1]) || 0);
    const right = ((s.a && s.a[0]) || 0) + ((s.p && s.p[0]) || 0);
    return wrong > right ? [0, s.t || 0] : [2, s.t || 0];
  };
  return allVocab
    .filter((v) => isDrillable(v) && (f.domain === 'all' || v.domain === f.domain) && (f.level === 'all' || v.cefr === f.level)
      && (!seen || seen.has(v.id)))
    .map((v) => ({ v, k: score(v) }))
    .sort((x, y) => x.k[0] - y.k[0] || x.k[1] - y.k[1])
    .map((x) => x.v);
}

/** For the Dashboard: {mistakes, fresh}. mistakes = drilled nouns with more wrong than right answers;
 *  fresh = nouns from the learner's Daily words / Train that were never drilled. */
export function genusTodo(allVocab, progress, dailyData) {
  const st = (progress && progress.genus) || {};
  const seen = seenIds(progress, dailyData);
  let mistakes = 0, fresh = 0;
  for (const v of allVocab || []) {
    if (!isDrillable(v)) continue;
    const s = st[v.id];
    if (s) {
      const wrong = ((s.a && s.a[1]) || 0) + ((s.p && s.p[1]) || 0);
      const right = ((s.a && s.a[0]) || 0) + ((s.p && s.p[0]) || 0);
      if (wrong > right) mistakes++;
    } else if (seen.has(v.id)) fresh++;
  }
  return { mistakes, fresh };
}

/** Record one answer. part: 'a' (article) or 'p' (plural). */
export function recordGenus(progress, id, part, correct, now = Date.now()) {
  if (!progress.genus || typeof progress.genus !== 'object') progress.genus = {};
  const s = progress.genus[id] || (progress.genus[id] = { a: [0, 0], p: [0, 0], t: 0 });
  if (!Array.isArray(s[part])) s[part] = [0, 0];
  s[part][correct ? 0 : 1] += 1;
  s.t = now;
  return s;
}

/** Merge two genus maps (backup import): per word, keep the record with more answers. */
export function mergeGenus(a, b) {
  const out = { ...(a || {}) };
  const n = (s) => (s && s.a ? s.a[0] + s.a[1] : 0) + (s && s.p ? s.p[0] + s.p[1] : 0);
  for (const [id, s] of Object.entries(b || {})) if (!out[id] || n(s) > n(out[id])) out[id] = s;
  return out;
}

/** Totals for the summary line: {words, articleRight, articleWrong, pluralRight, pluralWrong}. */
export function genusStats(progress) {
  const st = (progress && progress.genus) || {};
  const r = { words: 0, articleRight: 0, articleWrong: 0, pluralRight: 0, pluralWrong: 0 };
  Object.values(st).forEach((s) => {
    r.words++;
    r.articleRight += (s.a && s.a[0]) || 0; r.articleWrong += (s.a && s.a[1]) || 0;
    r.pluralRight += (s.p && s.p[0]) || 0; r.pluralWrong += (s.p && s.p[1]) || 0;
  });
  return r;
}

const UML = { a: 'ä', o: 'ö', u: 'ü', A: 'Ä', O: 'Ö', U: 'Ü' };
/** Umlaut on the last stem vowel (au → äu), roughly how German plurals do it. */
export function umlaut(word) {
  const m = /(au|Au|a|o|u|A|O|U)([^aeiouäöüAEIOUÄÖÜ]*(e[lnr]?)?)$/.exec(word);
  if (!m) return word;
  const head = m[1] === 'au' ? 'äu' : m[1] === 'Au' ? 'Äu' : UML[m[1]];
  return word.slice(0, m.index) + head + word.slice(m.index + m[1].length);
}

// Words (or last parts of compounds) with more than one accepted plural: these forms are never offered as "wrong".
const VARIANTS = {
  konto: ['konten', 'kontos', 'konti'], risiko: ['risiken', 'risikos'], porto: ['portos', 'porti'],
  klima: ['klimas', 'klimate', 'klimata'], visum: ['visa', 'visen'], skala: ['skalen', 'skalas'],
  pizza: ['pizzas', 'pizzen'], thema: ['themen', 'themata'], komma: ['kommas', 'kommata'], mensa: ['mensen', 'mensas'],
  dekubitus: ['dekubitus', 'dekubiti'], bolus: ['boli', 'bolusse'], fokus: ['fokusse', 'foki'], tubus: ['tuben', 'tubusse'],
  status: ['status'], modus: ['modi'], spektrum: ['spektren', 'spektra'], forum: ['foren', 'fora', 'forums'],
  bau: ['bauten', 'baue'], wagen: ['wagen', 'wägen'], bogen: ['bogen', 'bögen'], kragen: ['kragen', 'krägen'],
  magen: ['magen', 'mägen'], laden: ['läden', 'laden'], kasten: ['kästen', 'kasten'], schal: ['schals', 'schale'],
  park: ['parks', 'parke'], saal: ['säle'], stau: ['staus', 'staue'], lexikon: ['lexika', 'lexiken'], album: ['alben']
};
function acceptedAlternatives(sg) {
  const low = sg.toLowerCase();
  const key = Object.keys(VARIANTS).filter((k) => low.endsWith(k)).sort((x, y) => y.length - x.length)[0];
  if (!key) return [];
  const head = low.slice(0, low.length - key.length);
  return VARIANTS[key].map((t) => head + t);
}

/**
 * Plural choices: the correct one plus up to three plausible wrong ones from common plural patterns,
 * chosen by the word's ending (so no "Kissenen", "Kontoe" or "Prozesss"). Usually four options; a few
 * nouns (Kissen, Zimmer-type words) only have two believable wrong forms, then three are shown.
 * `rand` returns [0,1) so tests can be deterministic.
 */
export function pluralChoices(v, rand = Math.random) {
  const sg = v.de.trim();
  const correct = hasPlural(v) ? String(v.plural).trim() : NO_PLURAL;
  const low = sg.toLowerCase();
  const ends = (...xs) => xs.some((x) => low.endsWith(x));
  const u = /[aiouy]$/.test(low) ? sg : umlaut(sg);          // no umlaut on a final vowel (Konto, not Kontö)
  const cands = [sg, NO_PLURAL];
  const push = (...xs) => cands.push(...xs);
  if (!ends('s', 'ß', 'x', 'z')) push(sg + 's');
  if (ends('en', 'ern', 'eln', 'chen', 'lein')) {
    // Kissen, Wagen, Zeichen: the plural is the same word or gets an umlaut, never -en on top.
    if (u !== sg) push(u);
  } else if (ends('el', 'er')) {
    push(sg + 'n');                                                // Regel → Regeln, Zimmer → Zimmer
    if (u !== sg) push(u, u + 'n');                                // Mantel → Mäntel
  } else if (ends('in')) {
    push(sg + 'nen', sg + 'en');                                   // Ärztin → Ärztinnen
  } else if (ends('nis')) {
    push(sg + 'se', sg + 'sen', sg + 'e');                         // Ergebnis → Ergebnisse
  } else if (ends('e')) {
    push(sg + 'n');                                                // Lampe → Lampen
    if (u !== sg) push(u + 'n');
  } else if (ends('tum') && !ends('datum')) {
    push(sg + 'e', sg + 'er', u + 'e', u);                          // Irrtum → Irrtümer, Reichtum → Reichtümer
  } else if (/[^aeiouäöü]um$/.test(low) || ends('eum', 'ium')) {
    const stem = sg.slice(0, -2);                                  // Kriterium → Kriterien, Antibiotikum → Antibiotika
    push(stem + 'en', stem + 'a');
  } else if (/[^aeiouäöü]us$/.test(low) && low.length > 4 && !ends('haus', 'bus', 'laus')) {
    const stem = sg.slice(0, -2);                                  // Virus → Viren, Thrombus → Thromben
    push(stem + 'en', stem + 'i', sg + 'se');
  } else if (/[aiouy]$/.test(sg)) {
    const stem = sg.slice(0, -1);                                  // Konto → Konten, Firma → Firmen, Hobby → Hobbys
    if (!/[aeiouäöü]$/.test(stem)) push(stem + 'en');
  } else if (ends('s', 'ß', 'x', 'z')) {
    push(sg + 'e', sg + 'en');                                     // Beweis → Beweise
    if (ends('ss')) push(sg + 'en');
    if (u !== sg) push(u + 'e', u + 'er');                         // Anschluss → Anschlüsse
    if (ends('s') && !ends('ss')) push(sg + 'se');                 // Bus → Busse
  } else {
    push(sg + 'e', sg + 'en', sg + 'er');                          // Tag → Tage, Frau → Frauen, Kind → Kinder
    if (u !== sg) push(u, u + 'e', u + 'er');                      // Arzt → Ärzte, Haus → Häuser
  }
  const avoid = new Set([correct, ...acceptedAlternatives(sg)].map((x) => x.toLowerCase()));
  let wrong = [...new Set(cands)].filter((c) => c.length > 1 && !avoid.has(c.toLowerCase()) && !(/(.)\1\1/.test(c) && !/(.)\1\1/.test(sg)));
  for (let i = wrong.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [wrong[i], wrong[j]] = [wrong[j], wrong[i]]; }
  // Keep "kein Plural" and the unchanged word in the mix often: both are common real answers.
  const opts = [correct, ...wrong.slice(0, 3)];
  for (let i = opts.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [opts[i], opts[j]] = [opts[j], opts[i]]; }
  return { correct, options: opts };
}

// Gender rules worth knowing: [ending, article, how reliable]
const RULES = [
  ['ung', 'die', 'always'], ['heit', 'die', 'always'], ['keit', 'die', 'always'], ['schaft', 'die', 'always'],
  ['ion', 'die', 'almost always'], ['tät', 'die', 'always'], ['enz', 'die', 'always'], ['anz', 'die', 'always'],
  ['ik', 'die', 'mostly'], ['ur', 'die', 'mostly'], ['ei', 'die', 'mostly'], ['ie', 'die', 'mostly'],
  ['chen', 'das', 'always'], ['lein', 'das', 'always'], ['ment', 'das', 'mostly'], ['um', 'das', 'mostly'],
  ['ling', 'der', 'always'], ['ismus', 'der', 'always'], ['or', 'der', 'mostly'], ['ig', 'der', 'mostly'],
  ['ich', 'der', 'mostly'], ['ant', 'der', 'mostly (people)'], ['ist', 'der', 'mostly (people)'], ['e', 'die', 'often (about 90 %)']
];

/** A short rule for this noun's ending (the last part of a compound decides), or null. */
export function genderHint(v) {
  const lower = v.de.trim().toLowerCase();
  const rule = RULES.find(([end]) => lower.endsWith(end) && lower.length > end.length + 1);
  if (!rule) return null;
  const [end, art, how] = rule;
  return { ending: '-' + end, article: art, how, fits: art === v.article };
}
