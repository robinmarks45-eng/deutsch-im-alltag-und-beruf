"""Rebuild data/daily.json and every entry's `study_order` / `zipf`.

  pip install wordfreq
  python3 tools/build_daily.py

Order (layout 3, "ward first, then frequency"): every entry gets a Zipf score (tools/freq_score.py) and a
difficulty key = -Zipf + CEFR step (B1 0, B2 +0.5, C1 +1.5), so common and easier words come first. Entries are
split into groups: ward-core medical (topics in WARD_CORE: Grundpflege, vital signs, medication, OR, hygiene,
documentation, ward organisation, patient talk, pain, wounds ...), other medical, work, everyday, each split into
phrases / single words. Inside a group entries are sorted by the difficulty key; the groups are then interleaved
by position, and ward-core groups (Grundpflege most of all) get WEIGHT so they are spread over the first part of the list (a learner who
works on a ward meets the words she needs every day early, mixed with frequent general German).

Saved progress: progress is stored per word id and is never touched. When LAYOUT changes, the app migrates the
batches handed out under the old layout (js/daily.js migrateDaily). With FRESH_START = True the old batches are
dropped instead of being kept as "Batch N (old order)" sets: every word goes back into the new order.
Adding new words needs no new layout: run the script again with the same LAYOUT.
"""
import json, glob, os, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from freq_score import entry_zipf

LAYOUT = 3
FRESH_START = True
CEFR_STEP = {'B1': 0.0, 'B2': 0.5, 'C1': 1.5}
WEIGHT = {'grundpflege': 3.5, 'ward': 1.8, 'medical': 1.0, 'work': 1.2, 'everyday': 1.0}
WARD_CORE = ('Grundpflege', 'Vital Signs & Monitoring', 'Medication & Infusions', 'OR & Surgical Nursing',
             'Hygiene & Infection Control', 'Nursing Documentation', 'Ward Organisation & Handover',
             'Patient Communication', 'Pain', 'Wounds & Dressings', 'Instruments & Sterile Processing',
             'Anaesthesia', 'Symptoms & Observation', 'Drains, Catheters & Stoma', 'Reassurance & Explaining',
             'Ward Rounds & Doctors', 'Emergency & Resuscitation', 'Anatomy & Body', 'Care Home')
SIZE = 30
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
manifest = json.load(open(os.path.join(root, 'data/manifest.json')))
files = [os.path.join(root, f[2:]) for f in manifest['vocab_files']]
data = {f: json.load(open(f)) for f in files}
V = [e for f in files for e in data[f]]

for e in V:
    e['zipf'] = entry_zipf(e)

def area(e):
    if e['domain'] == 'medical' and e.get('topic', '').startswith('Grundpflege'):
        return 'grundpflege'
    if e['domain'] == 'medical':
        return 'ward' if any(e.get('topic', '').startswith(t) for t in WARD_CORE) else 'medical'
    return e['domain']

def hard(e):
    return -e['zipf'] + CEFR_STEP.get(e.get('cefr'), 0.5)

groups = collections.defaultdict(list)
for e in V:
    groups[(area(e), e['type'] == 'phrase')].append(e)
keyed = []
for g, xs in groups.items():
    xs.sort(key=lambda e: (hard(e), e.get('study_order', 99999), e['id']))
    n = len(xs)
    for i, e in enumerate(xs):
        keyed.append(((i + 0.5) / n / WEIGHT[g[0]], hard(e), e.get('study_order', 99999), e['id'], e))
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
if old.get('layout', 1) != LAYOUT and not FRESH_START:
    legacy = os.path.join(root, 'data/daily-legacy-%d.json' % old.get('layout', 1))
    if not os.path.exists(legacy):
        json.dump({'layout': old.get('layout', 1), 'batch_size': old.get('batch_size', SIZE),
                   'batches': [{'ids': (b['ids'] if isinstance(b, dict) else b)} for b in old['batches']]},
                  open(legacy, 'w'), ensure_ascii=False, separators=(',', ':'))
json.dump({'batch_size': SIZE, 'layout': LAYOUT, 'fresh_start': FRESH_START,
           'order': 'ward words first, then frequency (wordfreq Zipf) and CEFR; domains interleaved',
           'batches': batches}, open(daily_path, 'w'), ensure_ascii=False, indent=2)
for f in files:
    json.dump(data[f], open(f, 'w'), ensure_ascii=False, indent=2)
print(len(order), 'entries,', len(batches), 'batches')
for i in (0, 1, 50, 150, len(batches) - 1):
    ws = [next(e for e in order if e['id'] == x) for x in batches[i]['ids']]
    print('batch', i + 1, collections.Counter(area(e) for e in ws), ' '.join(e['de'] for e in ws[:12]))
