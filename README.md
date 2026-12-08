# Deutsch im Alltag & Beruf

Offline-capable German trainer (B1 → C1) for a Burmese-speaking surgical nurse (*Pflegefachkraft*) working in a Hessen hospital. It trains **active production**: typing and saying German, not only recognising it.

No build step: plain HTML, CSS, JavaScript ES modules and JSON files. English interface with a Burmese on/off switch.

## What is inside

| Module | What it does |
|---|---|
| Dashboard | One button for today's session (due words first, then a few new ones), streak, progress by level, domain and topic. |
| All Words | 9,660 entries, B1 → C1 (4,381 everyday life, 1,775 workplace, 3,504 hospital and surgical nursing): collocations, a second example, register, common mistake, word-type chips (nouns, verbs, adjectives, phrases), more filters in a fold-out panel (domain, level, topic, register, status, tier), sort by learning order, favourites, personal notes, your own words. Every list shows the essential forms under the headword (plural; Präteritum and Perfekt; comparative and superlative), and noun articles are coloured by gender (*der* blue, *die* red, *das* green). In a word's detail view the forms are tap-to-hear chips, and Back / Next (or the arrow keys) step through the list you opened it from. On phones the detail view opens as a bottom sheet. |
| Daily 30 | A new set of 30 words **whenever she presses "Get today's words" / "+ Add next 30 words"**, as many times a day as she likes (just opening the page, or skipping a day, does not use up a set). The Add button is at the top, at the end of the list and floats at the bottom right while she scrolls; several batches added on one day show as chips (Batch 4, Batch 5, All). **"Add by level…"** adds an extra set of 10, 20 or 30 that you choose by **level** (B1, B2, C1 or any), **word type** (nouns, verbs, adjectives, phrases or any) and **topic area** (everyday, workplace, nursing or any), with a live count of how many words match. Words come from every entry she has not had yet – not in a batch already handed out and not in an earlier set – including words from batches still to come, most useful first. Such a word is then left out of its batch when that batch comes up, so nothing ever repeats and `daily.json` is not touched (the batch is just a little shorter). With no word type chosen the set is mixed like the batches (phrases at most about 40 %). Sets are stored in `progress.daily.sets`, show as chips next to the batches (for example "B1 nursing verbs"), can be removed again (their words return to the pool), and appear in Previous days, the Dashboard, "Practise these words" and backups. Tabs: **Today** and **Previous days** (any earlier batch, or all of them). Every set opens as a list with its word count and how many of its words have been practised in Train; "Flashcards" starts flashcard mode (Back / Next), and **"Practise these words"** opens exactly that set in Train (weak and due words first), so the daily words count towards mastery. The Dashboard shows today's set and its progress. The sets are listed in `data/daily.json`. |
| Train | 8 exercise types: flip card, active recall, cloze, dictation, speak-it, sentence building, situation choice, and "Mixed", which picks exercises automatically. Spaced repetition (SM-2 style). |
| Practice | One group with three tabs: **Dialogues** (11 scenarios with a "Say it yourself" mode), **Speaking** (discourse phrases, repair strategies, timed prompts) and **Roleplay** (4 offline branching scenarios, plus an optional online AI roleplay with your own API key). |
| Practice → Der · Die · Das | Article and plural drill for every noun with a plain der/die/das (about 4,000). Choose *Words I have had* (Train words and Daily sets already handed out) or *All nouns*, a topic area, a level and 10/20/30 words. Step 1: tap der / die / das. Step 2: pick the plural from (usually) four choices. The wrong ones are built by the word's ending (-e, -el/-er, -en, -in, -nis, Latin -um/-us, final vowel, -s/-ß/-z …), so they look plausible but are never doubled forms such as *Kissenen* or *Prozesss*; nouns with two accepted plurals (*Konten/Kontos*, *Wagen/Wägen*) never show the other accepted form as wrong. A few -en/-er nouns only have two believable wrong forms and then show three choices. After each word a short ending rule is shown (-ung/-heit/-keit/-schaft/-ion → die, -chen/-lein → das, -ling/-ismus → der …) or, if the word breaks the rule, that it is an exception. Mistakes come back first next time; answers are stored in `progress.genus` and merged in backups. |
| Dashboard → Der · Die · Das | Card with *Start round* (starts 20 nouns at once: own words first, otherwise all nouns), the number of nouns to repair and own nouns not drilled yet. Finishing a round ticks the new routine step “One Der · Die · Das round”. |
| ⚑ Report a mistake | In every word's detail view: tick what is wrong (Burmese meaning, Burmese example, English, German, other), optionally write the better version and a note. Reports are listed in Settings → Reported mistakes, where *Send / share list* opens the phone's share sheet (or copies) a text with the entry ids, the current text and the suggestion plus a JSON line for fixing the data. All Words → status filter *Reported by me*. Stored in `progress.reports`, merged in backups. |
| Settings | Daily goal, new words per day, theme, speech speed, backup and restore, reset. |

### Daily 30 data format
`data/daily.json` holds `{"batch_size": 30, "batches": [{"ids": ["<vocab id>", ...30 ids]}, ...]}`. Ids come from `data/vocab/*.json`; an id may appear in one batch only (checked by `node tests/run.mjs`). **Only append new batches at the end**: batches already handed out are remembered by position (`progress.daily.days` maps a date to one batch number, or a list of numbers when several were added that day; older saves with a single number still work), so inserting or reordering would change what she has "already studied".

The current file has 322 batches (9,660 words, every entry) in twelve parts: "Part 1 · Top priority" = batches 1–10, "Part 2 · Next priority" = 11–20, "Part 3 · Extended core" = 21–30, "Part 4 · Wider core" = 31–42, "Part 5 · Common tier" = 43–72, "Part 6 · Common tier II" = 73–102, "Part 7 · Common tier III" = 103–134, "Part 8 · Common tier, mostly everyday" = 135–177, "Part 9 · Specialist & remaining words" = 178–282, "Part 10 · Gap fill (B1 everyday, C1, Hessen) & reviewed words" = 283–290, "Part 11 · Basic B1 words (Goethe B1 list)" = 291–321, "Part 12 · Rare & literary words (optional)" = 322 (the app ignores the `part` label). Batches are ordered by priority: tier (core, common, specialist), then measured frequency rank, then an AI/hand-judged utility score for hospital and daily life (every topic has a hand-set score; surgical ward, OR and ICU nursing and everyday idioms come first, rare specialties last). Batches 1–20 and 43–134 have 12 everyday / 6 work / 12 medical words; 21–42 and 135–177 use what was left (9/8/13 and 22/3/5); 178–280 are 9/6/15; 283–290 are about 17/9/4 (the new words are mostly everyday and workplace). Every batch mixes word types. In December 2026 the 26 rarest words in batches 200–282 (literary verbs such as *preisen, schreiten, sinnen*, a few dated idioms and three physician-only terms) were moved to batch 291 and their places taken by high-value words that had been held back for a `check` note (e.g. *Überstunden, Kündigung, Aufwachraum, Springer, Herzinfarkt, klingeln*); batch positions and sizes did not change, so saved progress is unaffected. The optional rare-word batch was moved from position 291 to the very end (322) the same day it was published, before anyone could reach it. **Every entry is now in a batch** (checked by the tests). A word she already got in a level set is not shown again in its batch (`resolveBatches(data, vocab, progress)`).

### How "mastered" works
A word becomes *mastered* only when you have **produced** it correctly (typed or said it) in at least 3 reviews, with the last interval at 7 days or more. Flip cards, multiple choice and re-ordering chunks never count towards mastery. A missed card comes back later the same day and is marked *weak*.

### Where the words come from and in what order
- **Everyday words** were picked from a German word-frequency list (OpenSubtitles, 50k forms; `hermitdave/frequencywords`). Only 438 entries have a `freq_rank`. New words are introduced in `study_order`, a unique number for every entry: tier first (core, common, specialist), then level (B1, B2, C1), then frequency where known, with the three domains mixed in proportion so that all of them move forward together.
- **Limits of that list:** it is *spoken film and TV subtitle* language, counted per word form, so it is noisy and contains almost no medical vocabulary. It tells you what is common in speech, not what is important on a ward.
- **Tier and where it comes from.** Every entry has a tier (*core*, *common*, *specialist*) and a `tier_basis`, shown on every card:
  - `frequency` (341 entries): the tier is set from the frequency rank: core ≤ 5,000, common ≤ 15,000, specialist above. All everyday entries with a rank use it. For hospital and workplace entries the subtitle list may only *raise* a tier, never lower it, because film subtitles under-count ward words (*Narkose* is rank ≈ 17,900).
  - `ai_estimate` (8,185 entries): the AI's judgement, not a measurement. The card says "AI estimate". AI-estimated tiers were recalibrated in v1.5 so that *core* is strictly the top ~16 % (1,380 daily essentials), *common* ~51 % (4,356) and *specialist* ~33 % (2,790).
  - Verbs are counted per form (*erkundigen*, *erkundigt* …), so their real rank is better than shown; a few useful verbs therefore land in *specialist*.
- CEFR levels (B1/B2/C1) are also an AI estimate, not an official classification.
- **930 basic B1 entries added in December 2026** (files `everyday-19…22`, `work-12`, `medical-19`; Part 11 of the Daily batches): every remaining word of the Goethe-Zertifikat B1 Wortliste that is not also on the Goethe A2 list and was not yet a headword. Their article, plural and verb forms (Präteritum, Perfekt, haben/sein) come from the Goethe list itself (a parsed copy on GitHub: `kennethsible/goethe-wortliste`; the A2 list from `langfield/A2_Wortliste_Goethe`); meanings, examples and Burmese were written by Claude. 31 list items were left out on purpose: pronouns and fragments (*es, jeder, her-, raus-*), items already in the app under another spelling (*weder … noch, sowohl … als auch, sich etwas gefallen lassen*), and outdated words (*Kassette, Diskothek, Mobilbox, Laufwerk, Bankleitzahl*). Most of these words are already known at B2 – they are there for complete coverage and for the Der · Die · Das drill.
- **204 entries added in December 2026** (ids ev-3480+, wk-1629+, md-3427+; files `everyday-18`, `work-11`, `medical-18`): (a) 127 B1 words from a gap check against the Goethe-Zertifikat B1 Wortliste (2,833 list entries; 1,910 were missing as headwords, words also on the Goethe A2 list were dropped as already known at B2, and from the rest the words most useful for adult life, the ward and paperwork were picked by hand); (b) 57 C1 words and phrases for everyday and workplace talk (there is no official C1 list, so these were chosen by Claude and only checked to be in current use with the `wordfreq` corpus); (c) 20 entries for life in Hessen (HLfGP for nursing recognition, Regierungspräsidium, RMV, Rufbus, Fronleichnam, Hessentag, Apfelwein, *Gude!* …; authority names and holiday facts checked on hessen.de and rmv.de pages). The workplace/HR area (pay, leave, contracts, sick notes) turned out to be covered already, so little was added there. Their `tier` is an AI estimate informed by `wordfreq`, not a frequency rank.

### Speech
German speech output uses the browser's `de-DE` voice. Speech recognition only turns your voice into text. **It cannot judge your pronunciation**, and the app never claims that it does.

## Content status: please read
Everything was drafted with AI and **none of it has been checked by a native speaker or against a dictionary**, so every entry has `"reviewed": false` (the app says this openly). Roughly: 4,476 entries were drafted by Gemini, the rest by Claude (some of them picked with a frequency list). The dialogues and roleplays were drafted with AI too.

What *has* been done: a scripted audit of all entries (unique ids, no empty fields, a working gap for every entry, one field name per idea, plurals written the same way, no duplicate headwords) and a read-through of a sample of about 45 Gemini entries, in which no German error was found. A sample is not proof. Noun genders were also checked against suffix rules (no mismatch found). 7 duplicate entries were removed, and numeric doses, infusion volumes and device settings were taken out of the example sentences to keep the content language-only (lab values and vital signs stay, as they are part of reporting). Entries with a specific doubt carry a `check` note and a badge. The 53 earlier `check` notes were reviewed in December 2026: wrong Burmese renderings were fixed (e.g. *sich verschlucken* = သီးသည်, *sich verstauchen* = လိမ်သည်, *Herzinfarkt* = နှလုံးဖောက်ခြင်း, *Blasenkatheter* = ဆီးပိုက်, a Burmese sentence that said the opposite of the German in *einwandfrei*), the rest only said that a Burmese term is descriptive, which is unavoidable; all 53 notes were removed so the words enter the batches. None of this was checked by a native speaker. You can mark entries as checked yourself (this only changes your own copy). Use a teacher, Duden or DWDS for anything you are unsure about.

### Language of the notes
About 980 `notes` and 800 `common_mistake` texts are written in German (mostly the hospital entries), the rest in English. They stay in German on purpose: for a B2 → C1 nurse they are reading practice in the register of ward documentation, and translating them with AI would add a second unchecked layer. Each entry carries `notes_lang` / `common_mistake_lang` (a word-count heuristic, so a few mixed texts may be tagged wrong); the app labels German notes *Hinweis (Deutsch)* and *Typischer Fehler*.

### Clinical content
Example sentences contain no doses or device settings. Some notes, however, do give clinical advice (for example "never as a bolus", normal ranges, positioning rules). 136 such entries are flagged `clinical_note` by a pattern search and show a line saying the advice is AI-drafted, unchecked, and that the ward's procedures and the doctor's order come first. The pattern search will have missed some. All patients and names are fictional. Nothing here replaces your ward's own procedures.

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

The vocabulary is about 12 MB of JSON (about 3 MB when the server compresses it). It loads in under a second on a normal connection; the first visit on a slow mobile connection will take longer.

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
- All 9,660 entries are unreviewed. Burmese meanings are the weakest part: for technical terms without a common Burmese word the entry gives an explanation, and some carry a `check` note. A German teacher (for German) and a Burmese-speaking colleague (for Burmese) are the most valuable next step.
- Progress is per browser. There is no account or cloud sync; use export/import to move between devices.
