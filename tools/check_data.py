"""Counter-check nouns and verbs against open dictionary data (Wiktionary-derived). Prints suspects only;
it changes nothing. A hit is a question for a human, not proof of an error (many are false alarms:
adjectival nouns such as "der Bekannte", plural-only words, or compounds whose last part was split wrongly).

  python3 tools/check_data.py            # downloads two CSV files to tools/.cache/ on the first run

Sources (CC BY-SA, from Wiktionary):
  nouns: github.com/gambolputty/german-nouns  (genus + plural forms, ~100k nouns)
  verbs: github.com/viorelsfetea/german-verbs-database  (Präteritum, Partizip II, Hilfsverb)
Last run: December 2026 (see README, "Content status").
"""
import csv, glob, json, os, re, sys, collections, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
CACHE = os.path.join(HERE, '.cache')
SRC = {
    'nouns.csv': 'https://raw.githubusercontent.com/gambolputty/german-nouns/main/german_nouns/nouns.csv',
    'verbs.csv': 'https://raw.githubusercontent.com/viorelsfetea/german-verbs-database/master/output/verbs.csv',
}
csv.field_size_limit(10 ** 8)
AR = {'der': 'm', 'die': 'f', 'das': 'n'}

def fetch(name):
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        print('downloading', SRC[name], file=sys.stderr)
        urllib.request.urlretrieve(SRC[name], p)
    return p

def main():
    vocab = [e for f in sorted(glob.glob(ROOT + '/data/vocab/*.json')) for e in json.load(open(f))]
    W = collections.defaultdict(lambda: [set(), set()])
    for row in csv.DictReader(open(fetch('nouns.csv'), encoding='utf-8')):
        if 'Substantiv' not in (row.get('pos') or ''):
            continue
        w = W[row['lemma']]
        w[0].update(x for x in (row['genus'], row['genus 1'], row['genus 2'], row['genus 3'], row['genus 4']) if x)
        w[1].update(v for k, v in row.items() if k and k.startswith('nominativ plural') and v)
    print('# Nouns: article or plural differs from Wiktionary')
    for e in vocab:
        if e['type'] != 'noun' or e['de'] not in W or e.get('plural_note') == 'plural only':
            continue
        g, pl = W[e['de']]
        a, p = e.get('article'), (e.get('plural') or '').strip()
        if a in AR and g and AR[a] not in g:
            print(f"{e['id']}\tgenus\t{a} {e['de']}\twiktionary: {sorted(g)}")
        if pl and p and p not in ('–', '-') and p not in pl:
            print(f"{e['id']}\tplural\t{e['de']} → {p}\twiktionary: {' / '.join(sorted(pl))}")
    D = collections.defaultdict(list)
    for r in csv.DictReader(open(fetch('verbs.csv'), encoding='utf-8')):
        D[r['Infinitive']].append(r)
    print('\n# Verbs: Präteritum / Partizip II / Hilfsverb differ (both forms may be right: hängen, schleifen, haben/sein)')
    for e in vocab:
        if e['type'] != 'verb':
            continue
        inf = re.sub(r'^sich ', '', e['de'].strip())
        if inf not in D:
            continue
        rows = D[inf]
        pr = {r['Präteritum_ich'] for r in rows}; pp = {r['Partizip II'] for r in rows}; aux = {r['Hilfsverb'] for r in rows}
        ep = re.sub(r'^sich | sich\b', '', str(e.get('praeteritum') or '')).split('/')[0].strip()
        epp = re.sub(r'^sich ', '', str(e.get('partizip2') or '')).split('/')[0].strip()
        if ep and ep not in pr and ep.split(' ')[0] not in pr:
            print(f"{e['id']}\tprät\t{inf}: {ep}\tlist: {sorted(pr)}")
        if epp and epp not in pp:
            print(f"{e['id']}\tpart2\t{inf}: {epp}\tlist: {sorted(pp)}")
        ea = str(e.get('auxiliary') or '')
        if ea and aux and not any(x in ea for x in aux):
            print(f"{e['id']}\taux\t{inf}: {ea}\tlist: {sorted(aux)}")

if __name__ == '__main__':
    main()
