"""Review sheet for a native speaker: export German sentences to a CSV, read the corrections back in.

  python3 tools/review_sheet.py export or out.csv         # the OR dialogues only (domain medical, OR roles)
  python3 tools/review_sheet.py export dialogues out.csv  # all dialogues
  python3 tools/review_sheet.py export texts out.csv      # reading texts + writing models
  python3 tools/review_sheet.py export all out.csv
  python3 tools/review_sheet.py apply filled.csv          # show what would change
  python3 tools/review_sheet.py apply filled.csv --write  # write it into data/*.json

The CSV opens in Excel / Google Sheets / Numbers (UTF-8 with BOM, separator ';' for German Excel).
The reviewer fills three columns per row:
  ok          'x' (or ja / yes) if the German sentence is natural and correct as it is
  correction  a better German sentence (leave empty if ok)
  comment     anything else (register, would a German nurse say this?, wrong fact, ...)
On apply, a correction replaces the German text at that exact place (the 'ref' column, e.g.
dlg-015#lines.3.de); English and Burmese are NOT changed automatically, they are printed so you can
adjust them by hand. A dialogue / text whose rows are all marked ok or corrected gets "reviewed": true.
Comments are only printed. Afterwards run: node tests/run.mjs (key phrases must still occur in the lines).
"""
import csv, json, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
DLG = os.path.join(ROOT, 'data', 'dialogues.json')
TXT = os.path.join(ROOT, 'data', 'texts.json')
OR_ROLES = {'OP-Pflegekraft', 'Springerin', 'Operateur', 'Operateurin', 'Anästhesist', 'Anästhesistin'}
COLS = ['ref', 'item', 'who', 'german', 'english', 'ok', 'correction', 'comment']
YES = {'x', 'ja', 'yes', 'ok', 'j', 'y', '✓'}


def load(p):
    return json.load(open(p, encoding='utf-8'))


def save(p, data):
    open(p, 'w', encoding='utf-8').write(json.dumps(data, ensure_ascii=False, indent=2) + '\n')


def rows_dialogues(only_or):
    for d in load(DLG):
        if only_or and not any(l['speaker'] in OR_ROLES for l in d['lines']):
            continue
        for i, l in enumerate(d['lines']):
            yield [f"{d['id']}#lines.{i}.de", f"{d['id']} {d['title_de']}", l['speaker'], l['de'], l['en']]


def rows_texts():
    t = load(TXT)
    for r in t['reading']:
        for i, p in enumerate(r['paragraphs']):
            yield [f"{r['id']}#paragraphs.{i}", f"{r['id']} {r['title']}", 'text', p, '']
    for w in t['writing']:
        yield [f"{w['id']}#model", f"{w['id']} {w['title']}", 'model answer', w['model'], w['task']]


def export(scope, out):
    rows = []
    if scope in ('or', 'dialogues', 'all'):
        rows += list(rows_dialogues(scope == 'or'))
    if scope in ('texts', 'all'):
        rows += list(rows_texts())
    if not rows:
        sys.exit('scope must be one of: or, dialogues, texts, all')
    with open(out, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f, delimiter=';')
        w.writerow(COLS)
        for r in rows:
            w.writerow(r + ['', '', ''])
    print(f'{len(rows)} rows -> {out}')


def apply(path, write):
    dlg, txt = load(DLG), load(TXT)
    items = {d['id']: d for d in dlg}
    items.update({r['id']: r for r in txt['reading']})
    items.update({w['id']: w for w in txt['writing']})
    with open(path, encoding='utf-8-sig', newline='') as f:
        sample = f.read(2048); f.seek(0)
        rows = list(csv.DictReader(f, delimiter=';' if sample.count(';') >= sample.count(',') else ','))
    status, changed = {}, 0
    for r in rows:
        ref = (r.get('ref') or '').strip()
        if '#' not in ref:
            continue
        iid, path_ = ref.split('#', 1)
        it = items.get(iid)
        if it is None:
            print(f'{ref}: item not found'); continue
        keys = path_.split('.')
        parent = it
        for k in keys[:-1]:
            parent = parent[int(k)] if k.isdigit() else parent[k]
        last = int(keys[-1]) if keys[-1].isdigit() else keys[-1]
        ok = (r.get('ok') or '').strip().lower() in YES
        fix = (r.get('correction') or '').strip()
        note = (r.get('comment') or '').strip()
        status.setdefault(iid, []).append(ok or bool(fix))
        if fix and fix != parent[last]:
            print(f'{ref}\n   old: {parent[last]}\n   new: {fix}')
            if isinstance(parent, dict) and 'en' in parent:
                print(f"   check by hand -> en: {parent['en']}\n                    my: {parent.get('my', '')}")
            parent[last] = fix
            changed += 1
        if note:
            print(f'{ref}  comment: {note}')
    done = [i for i, s in status.items() if s and all(s)]
    for i in done:
        items[i]['reviewed'] = True
    print(f'\n{changed} German corrections; fully reviewed: {", ".join(done) or "-"}')
    if write:
        save(DLG, dlg); save(TXT, txt)
        print('written. Now run: node tests/run.mjs')
    else:
        print('(dry run; add --write to save)')


if __name__ == '__main__':
    a = sys.argv[1:]
    if len(a) >= 3 and a[0] == 'export':
        export(a[1], a[2])
    elif len(a) >= 2 and a[0] == 'apply':
        apply(a[1], '--write' in a)
    else:
        print(__doc__); sys.exit(1)
