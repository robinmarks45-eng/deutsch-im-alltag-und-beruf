"""Rebuild data/daily.json and every entry's `study_order` / `zipf` in frequency order.

  pip install wordfreq
  python3 tools/build_daily.py

Order: every entry gets a Zipf score (tools/freq_score.py). Entries are split into six groups
(everyday / work / medical × phrase / single word). Inside a group the most frequent come first; the groups
are then interleaved in proportion to their size, so the ward vocabulary is not pushed to the end just because
medical words are rarer in general text. Ties (and unseen words, Zipf 0) keep the previous study_order.

Saved progress stays valid: progress is stored per word id, and the app moves batches that were handed out
under an older layout into "earlier batches" sets (js/daily.js migrateDaily, using data/daily-legacy-1.json).
Bump LAYOUT whenever this script reorders batches that may already have been handed out, and keep a copy of the
previous file as data/daily-legacy-<old layout>.json.
"""
import json, glob, os, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from freq_score import entry_zipf

LAYOUT = 2
SIZE = 30
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
manifest = json.load(open(os.path.join(root, 'data/manifest.json')))
files = [os.path.join(root, f[2:]) for f in manifest['vocab_files']]
data = {f: json.load(open(f)) for f in files}
V = [e for f in files for e in data[f]]

for e in V:
    e['zipf'] = entry_zipf(e)

groups = collections.defaultdict(list)
for e in V:
    groups[(e['domain'], e['type'] == 'phrase')].append(e)
keyed = []
for g, xs in groups.items():
    xs.sort(key=lambda e: (-e['zipf'], e.get('study_order', 99999)))
    n = len(xs)
    for i, e in enumerate(xs):
        keyed.append(((i + 0.5) / n, -e['zipf'], e.get('study_order', 99999), e['id'], e))
keyed.sort(key=lambda k: k[:4])
order = [k[-1] for k in keyed]
for i, e in enumerate(order):
    e['study_order'] = i + 1

batches = []
for b in range(0, len(order), SIZE):
    chunk = order[b:b + SIZE]
    n = b // SIZE + 1
    part = 'Part %d · batches %d–%d' % ((n - 1) // 25 + 1, ((n - 1) // 25) * 25 + 1, ((n - 1) // 25) * 25 + 25)
    batches.append({'part': part, 'ids': [e['id'] for e in chunk]})

daily_path = os.path.join(root, 'data/daily.json')
old = json.load(open(daily_path))
if old.get('layout', 1) != LAYOUT:
    legacy = os.path.join(root, 'data/daily-legacy-%d.json' % old.get('layout', 1))
    if not os.path.exists(legacy):
        json.dump({'layout': old.get('layout', 1), 'batch_size': old.get('batch_size', SIZE),
                   'batches': [{'ids': (b['ids'] if isinstance(b, dict) else b)} for b in old['batches']]},
                  open(legacy, 'w'), ensure_ascii=False, separators=(',', ':'))
json.dump({'batch_size': SIZE, 'layout': LAYOUT, 'order': 'frequency (wordfreq Zipf), domains interleaved',
           'batches': batches}, open(daily_path, 'w'), ensure_ascii=False, indent=2)
for f in files:
    json.dump(data[f], open(f, 'w'), ensure_ascii=False, indent=2)
print(len(order), 'entries,', len(batches), 'batches')
for i in (0, 1, 50, 150, len(batches) - 1):
    ws = [next(e for e in order if e['id'] == x) for x in batches[i]['ids']]
    print('batch', i + 1, collections.Counter(e['domain'] for e in ws), ' '.join(e['de'] for e in ws[:12]))
