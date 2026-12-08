// Mistake reports: the learner marks an entry whose Burmese (or other) text looks wrong.
// Pure logic (no DOM) so it can be tested with Node.
//
// progress.reports = { <vocab id>: { fields: ['my', ...], fix: 'suggested text', note: 'why', t: timestamp } }

export const REPORT_FIELDS = [
  ['my', 'Burmese meaning', 'မြန်မာ အဓိပ္ပာယ်'],
  ['my_ex', 'Burmese in the example or phrases', 'ဥပမာ / စကားစု မြန်မာပြန်'],
  ['en', 'English meaning', 'English အဓိပ္ပာယ်'],
  ['de', 'German word, article, plural or example', 'ဂျာမန် စကားလုံး / article / plural / ဥပမာ'],
  ['other', 'Something else', 'အခြား']
];
const KNOWN = new Set(REPORT_FIELDS.map((f) => f[0]));

/** Save (or replace) the report for one entry. Returns the stored report, or null if it was empty and removed. */
export function saveReport(progress, id, { fields = [], fix = '', note = '' } = {}, now = Date.now()) {
  if (!progress.reports || typeof progress.reports !== 'object') progress.reports = {};
  const f = [...new Set(fields)].filter((x) => KNOWN.has(x));
  const r = { fields: f, fix: String(fix).trim().slice(0, 500), note: String(note).trim().slice(0, 500), t: now };
  if (!r.fields.length && !r.fix && !r.note) { delete progress.reports[id]; return null; }
  progress.reports[id] = r;
  return r;
}

export function removeReport(progress, id) {
  if (progress.reports) delete progress.reports[id];
}

/** Backup import: per entry keep the newer report. */
export function mergeReports(a, b) {
  const out = { ...(a || {}) };
  for (const [id, r] of Object.entries(b || {})) if (r && (!out[id] || (r.t || 0) > (out[id].t || 0))) out[id] = r;
  return out;
}

/** Reports in the order they were made, joined with their entries (entries that no longer exist are kept with id only). */
export function reportList(progress, allVocab) {
  const byId = new Map((allVocab || []).map((v) => [v.id, v]));
  return Object.entries((progress && progress.reports) || {})
    .map(([id, r]) => ({ id, r, v: byId.get(id) || null }))
    .sort((x, y) => (x.r.t || 0) - (y.r.t || 0));
}

const label = (k) => (REPORT_FIELDS.find((f) => f[0] === k) || [k, k])[1];

/** Plain text to send by message or mail: enough for the app maker to find and fix every entry. */
export function reportsText(progress, allVocab, date = new Date()) {
  const list = reportList(progress, allVocab);
  const lines = [`Deutsch im Alltag und Beruf – ${list.length} reported mistake${list.length === 1 ? '' : 's'} (${date.toISOString().slice(0, 10)})`, ''];
  list.forEach(({ id, r, v }, i) => {
    const head = v ? `${v.type === 'noun' && v.article ? v.article + ' ' : ''}${v.de}` : '(entry not found)';
    lines.push(`${i + 1}. ${head}  [${id}]`);
    if (r.fields.length) lines.push(`   Wrong: ${r.fields.map(label).join(', ')}`);
    if (v && r.fields.includes('my')) lines.push(`   Burmese now: ${v.meaning_my || '–'}`);
    if (v && r.fields.includes('my_ex')) lines.push(`   Example now: ${v.example_my || '–'}`);
    if (v && r.fields.includes('en')) lines.push(`   English now: ${v.meaning_en || '–'}`);
    if (v && r.fields.includes('de')) lines.push(`   German now: ${[v.plural ? 'Pl. ' + v.plural : '', v.example_de || ''].filter(Boolean).join(' · ')}`);
    if (r.fix) lines.push(`   Better: ${r.fix}`);
    if (r.note) lines.push(`   Note: ${r.note}`);
    lines.push('');
  });
  lines.push('JSON: ' + JSON.stringify(Object.fromEntries(list.map(({ id, r }) => [id, r]))));
  return lines.join('\n');
}
