# Deutsch im Alltag & Beruf

Mobile-first, offline-capable active German vocabulary and communication trainer (B1→C1) tailored for a Burmese-speaking surgical nurse (*Pflegefachkraft*) in Hessen, Germany.

## Features
- **Zero build step**: Plain HTML + CSS + JavaScript ES modules + JSON data files.
- **6 Working Modules**: Dashboard, Vocabulary Browser (60 seeded B1–C1 entries across Everyday / Workplace / Surgical Nursing), Training (5 modes + strict production-based SM-2 SRS), Dialogues (11 priority scenarios + Say-It-Yourself mode), Speaking Skills (B2→C1 discourse expressions, repair strategies, timed prompts), and Roleplay (4 offline branching scenarios + optional BYOK online AI mode).
- **Burmese Toggle & Light/Dark Mode**: English UI with instant MY ON/OFF toggle.
- **PWA / Offline Ready**: Relative `./` paths throughout for seamless GitHub Pages deployment.
- **Privacy First**: All progress, notes, custom words, and any optional AI API key stay exclusively in browser `localStorage`. Exported JSON backups automatically strip API keys.

## Deploy on GitHub Pages (No Terminal Needed)
1. Create a new repository on GitHub (e.g., `deutsch-alltag-beruf`).
2. Unzip `deutsch-im-alltag-und-beruf.zip` on your computer.
3. Upload all files and folders inside `deutsch-im-alltag-und-beruf/` (`index.html`, `css/`, `js/`, `data/`, `icons/`, `sw.js`, `manifest.webmanifest`, `.nojekyll`, `README.md`) to the root of the repository.
4. Go to **Settings → Pages → Build and deployment**:
   - Source: **Deploy from a branch**
   - Branch: **main** · Folder: **/ (root)** → Save.
5. After 1–2 minutes, open `https://<your-username>.github.io/<repo-name>/`.
6. On iPhone/Android, tap **Share → Add to Home Screen** (iOS Safari) or **Install App** (Android Chrome) to use offline.

## Local Testing on Mac / Windows
Because browsers block `fetch()` for local JSON files over `file://`, run a quick local server inside the unzipped folder:
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080`.

## Adding Future Vocabulary Batches (Scaling to 3,000+ Entries)
1. Place new JSON files in `data/vocab/` (e.g., `data/vocab/medical-wounds-01.json`) following the exact entry schema with unique stable IDs (e.g., `md-021`, `md-022`, …).
2. Add the relative path to `data/manifest.json` under `"vocab_files"`.
3. Add the same path to `CORE_ASSETS` in `sw.js` and bump `CACHE_NAME` (e.g., `dab-cache-v2`) so offline devices pick up the new batch.
4. Because progress is keyed by stable entry `id`, existing learner SRS progress survives all future content updates.

## Known Limitations
- **Web Speech API (TTS)**: Voice quality depends on the device OS (iOS/macOS German voices like Anna/Markus work well; Android Chrome uses Google German TTS).
- **Browser Speech Recognition**: Optional transcription only (primarily Chrome/Edge/Safari where supported); it does **not** assess pronunciation accuracy.
- **BYOK AI Roleplay**: Requires an internet connection and a user-supplied OpenAI-compatible API key; some providers require CORS-enabled browser endpoints.
- **Unreviewed Items**: Entries marked `"reviewed": false` (currently `md-010`, `md-011`, `md-013`) carry a `check` badge in the Vocabulary Browser so Burmese clinical phrasing can be verified directly by the learner.
