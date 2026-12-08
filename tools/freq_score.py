"""Frequency score (Zipf, 0-8) for every vocab entry, from the `wordfreq` package (pip install wordfreq).

wordfreq mixes several German corpora (Wikipedia, subtitles, news, books, web, social media), so it is
less tilted to film speech than the old OpenSubtitles-only list. It still counts word FORMS, so:
  nouns  = singular + plural form
  verbs  = infinitive + Partizip II (+ Präteritum for non-separable verbs)
  adj    = base + inflected forms (-e, -en, -er, -es)
  phrase = wordfreq's estimate for the whole phrase (dominated by its rarest word)
Unseen forms score 0. Known limit: wordfreq lower-cases, so nouns that look like verbs or
function words (Macht/macht, Weg/weg) are over-counted. Run: python3 tools/freq_score.py  (prints a summary; used by build_daily.py)
"""
import re
from wordfreq import word_frequency, zipf_frequency
import math

def _f(w):
    w = w.strip()
    return word_frequency(w, 'de') if w else 0.0

def _zipf(freq):
    return round(math.log10(freq * 1e9), 2) if freq > 0 else 0.0

def compound_zipf(word):
    """Rough guess for an unseen compound (Narkoseeinleitung): its two parts are looked up and the rarer one,
    minus 1.0, is used. Returns 0.0 when no split into two known parts is found. A guess, not a count."""
    parts = [p for p in re.split(r'[-\s]', word) if p]
    if len(parts) > 1:
        zs = [zipf_frequency(p, 'de') for p in parts]
        return round(max(0.0, min(zs) - 1.0), 2) if min(zs) > 0 else 0.0
    best = 0.0
    w = word
    for i in range(3, len(w) - 2):
        a, b = w[:i], w[i:]
        for link in ('', 's', 'es', 'n', 'en', 'e'):
            if link and not a.endswith(link):
                continue
            a2 = a[:len(a) - len(link)] if link else a
            za, zb = zipf_frequency(a2, 'de'), zipf_frequency(b.capitalize(), 'de') or zipf_frequency(b, 'de')
            if za > 1.5 and zb > 1.5 and len(a2) >= 3:
                best = max(best, round(min(za, zb) - 1.0, 2))
    return best

# Headwords whose lower-case form is mostly a frequent verb form (macht, weiß, sucht, stand, band, tat, folge,
# rang, gebot): their count is lowered by 1.0 Zipf. Checked by hand against a German verb list; not exhaustive.
CLASH = {'Macht', 'weiß', 'Sucht', 'Band', 'Stand', 'Tat', 'Folge', 'Rang', 'Gebot'}

def entry_zipf(e):
    z = _entry_zipf(e)
    if e['de'] in CLASH:
        z = round(max(0.0, z - 1.0), 2)
    if z == 0 and e['type'] in ('noun', 'adj'):
        z = compound_zipf(re.sub(r'\s*\(.*?\)', '', e['de']).strip())
    return z

def _entry_zipf(e):
    de = re.sub(r'\s*\(.*?\)', '', e['de']).strip()
    t = e['type']
    if t == 'noun':
        fr = _f(de) if ' ' not in de else word_frequency(de, 'de')
        pl = (e.get('plural') or '').strip()
        if pl and pl not in ('–', '-', de) and ' ' not in pl:
            # wordfreq lower-cases everything: "Waren" counts as the verb "waren". A plural that is far more
            # frequent than its singular is almost always such a clash, so it is ignored.
            fp = _f(pl)
            if fp <= max(_f(de), 1e-9) * 10:
                fr += fp
        return _zipf(fr)
    if t == 'verb':
        inf = re.sub(r'^sich\s+', '', de)
        if ' ' in inf:                       # "stehen bleiben", "klagen über"
            return _zipf(word_frequency(inf, 'de'))
        fr = _f(inf)
        p2 = re.sub(r'^sich\s+', '', str(e.get('partizip2') or '')).split('/')[0].strip()
        if p2 and ' ' not in p2 and p2 != inf:
            fr += _f(p2)
        pr = str(e.get('praeteritum') or '').split('/')[0].strip()
        if pr and ' ' not in pr and not e.get('separable'):
            fr += _f(pr)
        return _zipf(fr)
    if t == 'adj':
        if ' ' in de:
            return _zipf(word_frequency(de, 'de'))
        fr = _f(de) + sum(_f(de + s) for s in ('e', 'en', 'er', 'es', 'em')) if not de.endswith('e') else _f(de) + sum(_f(de + s) for s in ('n', 'r', 's', 'm'))
        return _zipf(fr)
    clean = re.sub(r'[…\.\?!,;:"„“–()/]|\.\.\.', ' ', de)
    clean = re.sub(r'\bjdn\b|\bjdm\b|\betw\.?\b|\bjds\b|\bjemanden\b|\bjemandem\b|\betwas\b', ' ', clean)
    toks = [t for t in clean.split() if t]
    # Phrases and sentences: combine the words like wordfreq does (1 / sum of 1/f, so the rarest word
    # dominates), but an unknown word (an abbreviation or a ward compound such as "SBAR-Schema") is guessed
    # from its parts and skipped if that fails, so one unknown term does not push a useful sentence to the end.
    fs = []
    for t in toks:
        f = _f(t)
        if f == 0:
            cz = compound_zipf(t)
            f = 10 ** cz / 1e9 if cz > 0 else 0
        if f > 0:
            fs.append(f)
    if not fs:
        return 0.0
    return _zipf(1 / sum(1 / f for f in fs))

if __name__ == '__main__':
    import json, glob, os, collections
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    V = [e for f in sorted(glob.glob(root + '/data/vocab/*.json')) for e in json.load(open(f))]
    by = collections.defaultdict(list)
    for e in V: by[(e['domain'], e['type'])].append(entry_zipf(e))
    for k, xs in sorted(by.items()):
        xs.sort(); print(k, len(xs), 'zero', sum(1 for x in xs if x == 0), 'median', xs[len(xs)//2])
