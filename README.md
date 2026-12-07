# Deutsch im Alltag & Beruf

Offline-capable German trainer (B1 → C1) for a Burmese-speaking surgical nurse (*Pflegefachkraft*) working in a Hessen hospital. It trains **active production**: typing and saying German, not only recognising it.

No build step: plain HTML, CSS, JavaScript ES modules and JSON files. English interface with a Burmese on/off switch.

## What is inside

| Module | What it does |
|---|---|
| Dashboard | One button for today's session (due words first, then a few new ones), streak, progress by level, domain and topic. |
| Vocabulary | 671 entries, B1 → C1 (248 everyday life, 152 workplace, 271 hospital and surgical nursing): collocations, a second example, register, common mistake, filters (level, topic, tier), sort by learning order, favourites, personal notes, your own words. |
| Train | 8 exercise types: flip card, active recall, cloze, dictation, speak-it, sentence building, situation choice, and "Mixed", which picks exercises automatically. Spaced repetition (SM-2 style). |
| Dialogues | 11 scenarios with a "Say it yourself" mode. |
| Speaking | Discourse phrases, repair strategies, timed prompts. |
| Roleplay | 4 offline branching scenarios, plus an optional online AI roleplay with your own API key. |
| Settings | Daily goal, new words per day, theme, speech speed, backup and restore, reset. |

### How "mastered" works
A word becomes *mastered* only when you have **produced** it correctly (typed or said it) in at least 3 reviews, with the last interval at 7 days or more. Flip cards, multiple choice and re-ordering chunks never count towards mastery. A missed card comes back later the same day and is marked *weak*.

### Where the words come from and in what order
- **Everyday words** were picked from a German word-frequency list (OpenSubtitles, 50k forms; `hermitdave/frequencywords`). New words are introduced in frequency order (`freq_rank` → `study_order`), so the most common ones come first.
- **Limits of that list:** it is *spoken film and TV subtitle* language, counted per word form, so it is noisy and contains almost no medical vocabulary. It tells you what is common in speech, not what is important on a ward.
- **Hospital and workplace words have no frequency list.** They are sorted by a judgement tier instead: *core* (needed again and again), *common*, *specialist*. This is an estimate by the AI that wrote them, not a measurement.
- CEFR levels (B1/B2/C1) are also an AI estimate, not an official classification.

### Speech
German speech output uses the browser's `de-DE` voice. Speech recognition only turns your voice into text. **It cannot judge your pronunciation**, and the app never claims that it does.

## Content status: please read
The first 106 vocabulary entries, the dialogues and the roleplays were drafted with AI (Gemini, then edited and audited by Claude). The other 565 vocabulary entries were drafted by Claude (several parallel drafts, merged and de-duplicated by script). **None of it has been checked by a native speaker or against a dictionary**, so every entry has `"reviewed": false`. The app says this openly. Entries with a specific doubt carry a `check` note and a badge. You can mark entries as checked yourself (this only changes your own copy). Use a teacher, Duden or DWDS for anything you are unsure about.

The content is language-only: no clinical protocols, no dosing. All patients and names are fictional. Nothing here replaces your ward's own procedures.

## Deploy on GitHub Pages
1. Put all files at the root of the repository (`index.html`, `css/`, `js/`, `data/`, `icons/`, `sw.js`, `manifest.webmanifest`, `.nojekyll`, `README.md`, `tests/`).
2. Settings → Pages → Source: *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. Open `https://<user>.github.io/<repo>/`. On a phone: "Add to Home Screen" / "Install app".

Local test (browsers block JSON/ES modules over `file://`):
```bash
python3 -m http.server 8080
```

## Offline and updates
The service worker is **network-first**: when online you always get the newest files, when offline you get the last copy. You do not need to bump a version number when you change content. Only add new files to `CORE_ASSETS` in `sw.js` so they are available offline from the first visit (the tests check this).

## Backup
Progress lives in this browser's `localStorage` (key `dab_progress_v1`). Use Settings → Export before clearing browser data or changing phone. The API key is never exported. Import can *merge* (keeps the newer record per word) or *replace*.

## Adding content
1. Add a JSON file to `data/vocab/` with the same fields as the existing entries and **new, unique ids** (`ev-0xx`, `wk-0xx`, `md-0xx`). Never reuse or renumber an id: progress is stored per id.
2. Add the path to `data/manifest.json` (`vocab_files`) and to `CORE_ASSETS` in `sw.js`.
3. Set `"reviewed": false` and an honest `source_note` unless a human checked it. If you doubt something, put a short `check` note on the entry.
4. Optional `cloze` field: if the automatic gap is not good, add `"cloze": "<the exact form as it appears in example_de>"`.
5. Run `node tests/run.mjs`.

## Tests
```bash
node tests/run.mjs
```
Checks answer grading, the spaced-repetition rules, data structure (unique ids, required fields, a working gap for every entry, dialogue key phrases occur in the dialogue, no dead links in roleplays) and that the service worker's file list is complete. Needs Node 18+; no packages.

## Known limitations
- Voice quality and German voice availability depend on the phone or browser. Speech recognition does not work in every browser.
- The online AI roleplay needs internet, your own key and a provider that allows browser requests (CORS). Its German and feedback can contain mistakes.
- 671 entries are unreviewed. Burmese meanings are the weakest part: for technical terms without a common Burmese word the entry gives an explanation, and some carry a `check` note. A German teacher (for German) and a Burmese-speaking colleague (for Burmese) are the most valuable next step.
- Progress is per browser. There is no account or cloud sync; use export/import to move between devices.
