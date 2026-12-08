"""Turn Yamin's "Reported mistakes" text (Settings → Send / share list) into fixes.

  python3 tools/apply_reports.py report.txt            # show each reported entry with its current text
  python3 tools/apply_reports.py report.txt --apply    # also write the simple cases (see below)

The report text ends with a line "JSON: {...}" ({id: {fields, fix, note, t}}). Only clear cases are applied
automatically: exactly one field ticked AND a suggested text, for 'my' (→ meaning_my), 'my_ex' (→ example_my)
or 'en' (→ meaning_en). Everything else (German forms, "other") is only printed: fix it by hand in
data/vocab/*.json, keeping the id. Then run: node tests/run.mjs
"""
import json, glob, os, re, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FIELD = {'my': 'meaning_my', 'my_ex': 'example_my', 'en': 'meaning_en'}

def main():
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(1)
    text = open(sys.argv[1], encoding='utf-8').read()
    m = re.search(r'^JSON:\s*(\{.*\})\s*$', text, re.M)
    if not m:
        sys.exit('No "JSON: {...}" line found in the report text.')
    reports = json.loads(m.group(1))
    apply = '--apply' in sys.argv
    files = sorted(glob.glob(ROOT + '/data/vocab/*.json'))
    data = {f: json.load(open(f, encoding='utf-8')) for f in files}
    where = {e['id']: (f, e) for f in files for e in data[f]}
    changed = set()
    for rid, r in reports.items():
        if rid not in where:
            print(f'{rid}: not found (own word or removed entry)\n'); continue
        f, e = where[rid]
        print(f"{rid}  {e.get('article', '') + ' ' if e['type'] == 'noun' else ''}{e['de']}  [{os.path.basename(f)}]")
        print(f"   ticked: {', '.join(r.get('fields') or []) or '-'}")
        for k in ('meaning_my', 'example_my', 'meaning_en', 'plural', 'example_de'):
            if e.get(k): print(f'   {k}: {e[k]}')
        if r.get('fix'): print(f"   suggestion: {r['fix']}")
        if r.get('note'): print(f"   note: {r['note']}")
        fl = r.get('fields') or []
        if apply and len(fl) == 1 and fl[0] in FIELD and r.get('fix'):
            e[FIELD[fl[0]]] = r['fix'].strip()
            changed.add(f)
            print(f'   → applied to {FIELD[fl[0]]}')
        print()
    for f in changed:
        json.dump(data[f], open(f, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    if apply:
        print(f'{len(changed)} file(s) changed. Run: node tests/run.mjs')

if __name__ == '__main__':
    main()
