// Gap-fill (cloze) generation for a vocabulary entry. Uses item.cloze when present, else heuristics.
const STOPWORDS = new Set([
  'der','die','das','den','dem','des','ein','eine','einen','einem','einer','eines',
  'sich','in','auf','an','zu','zur','zum','für','mit','von','bei','über','unter',
  'es','ich','du','er','sie','wir','ihr','ob','dass','etwas','jemandem','jemanden',
  'nicht','kein','keine','und','oder','aber','ist','sind','hat','haben'
]);

const SEP_PREFIXES = [
  'weiter','zurück','zusammen','gegenüber','nach','aus','ein','vor','klar',
  'um','ab','an','auf','bei','mit','zu','weg','fest','hin','her'
];

function escReg(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Safari-safe Unicode word-boundary matcher (avoids regex lookbehind)
function matchBounded(sentence, patternBody) {
  const re = new RegExp(`(^|[^A-Za-zÄÖÜäöüß])(${patternBody})(?=$|[^A-Za-zÄÖÜäöüß])`, 'i');
  const m = re.exec(sentence);
  if (!m) return null;
  const lead = m[1];
  const matched = m[2];
  const start = m.index + lead.length;
  const end = start + matched.length;
  return {
    prompt: sentence.slice(0, start) + '________' + sentence.slice(end),
    answer: matched
  };
}

export function makeCloze(item) {
  const sentence = item.example_de || '';
  if (item.cloze) {
    const res = matchBounded(sentence, escReg(item.cloze));
    if (res) return res;
  }

  const deClean = String(item.de || '').replace(/[….,!?]/g, '').trim();
  const candidates = [];

  if (deClean.includes(' ')) {
    candidates.push(deClean);
    const words = deClean.split(/\s+/);
    for (let i = 0; i < words.length; i++) {
      for (let j = words.length; j > i + 1; j--) {
        const sub = words.slice(i, j).join(' ');
        if (sub.length >= 5 && !STOPWORDS.has(sub.toLowerCase())) {
          candidates.push(sub);
        }
      }
    }
  }

  for (const field of ['partizip2', 'praeteritum']) {
    const val = item[field];
    if (val) {
      const vc = val.replace(/^sich\s+/i, '').trim();
      if (vc) candidates.push(vc);
    }
  }

  if (item.separable && item.de) {
    const baseV = item.de.replace(/^sich\s+/i, '').trim();
    for (const pref of SEP_PREFIXES) {
      if (baseV.toLowerCase().startsWith(pref) && baseV.length > pref.length + 2) {
        candidates.push(pref + 'zu' + baseV.slice(pref.length));
        break;
      }
    }
  }

  const contentWords = deClean
    .split(/[\s\-]+/)
    .filter(w => w && !STOPWORDS.has(w.toLowerCase()))
    .sort((a, b) => b.length - a.length);
  candidates.push(...contentWords);

  for (const cand of candidates) {
    const res = matchBounded(sentence, `${escReg(cand)}[a-zäöüß]*`);
    if (res) return res;
  }

  // Stem & umlaut fallback for conjugated/separable German verbs
  for (const w of contentWords) {
    const wl = w.toLowerCase();
    let stemBase = wl;
    const stems = [];
    if (item.type === 'verb' && item.separable) {
      for (const pref of SEP_PREFIXES) {
        if (wl.startsWith(pref) && wl.length > pref.length + 3) {
          stemBase = wl.slice(pref.length);
          stems.push(pref + 'zu' + stemBase.slice(0, -1));
          break;
        }
      }
    }
    if (stemBase.endsWith('en') && stemBase.length > 4) stems.push(stemBase.slice(0, -2));
    else if (stemBase.endsWith('n') && stemBase.length > 4) stems.push(stemBase.slice(0, -1));
    stems.push(stemBase.slice(0, Math.max(4, stemBase.length - 2)));

    const umlautStems = [];
    for (const st of stems) {
      if (st.includes('a')) umlautStems.push(st.replace('a', 'ä'));
      if (st.includes('o')) umlautStems.push(st.replace('o', 'ö'));
      if (st.includes('u')) umlautStems.push(st.replace('u', 'ü'));
    }

    for (const st of [...stems, ...umlautStems]) {
      if (st.length < 3) continue;
      const res = matchBounded(sentence, `[A-Za-zÄÖÜäöüß]*${escReg(st)}[a-zäöüß]*`);
      if (res && !STOPWORDS.has(res.answer.toLowerCase())) return res;
    }
  }

  return { prompt: `${sentence} (Target: ${item.meaning_en})`, answer: item.de };
}
