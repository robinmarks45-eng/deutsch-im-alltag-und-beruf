import { esc, saveProgress, exportProgressJSON, validateAndImportProgress, resetProgress } from './store.js';
import { speakGerman, speechSynthesisAvailable, hasGermanVoice, isSpeechRecognitionSupported } from './speech.js';

function fmtDate(ts) {
  if (!ts) return 'never';
  try { return new Date(ts).toLocaleString(); } catch { return 'never'; }
}

export function renderSettings(container, ctx) {
  const { progress, allVocab, toast, refresh, applyDisplaySettings, dialog, confirmDialog, navigate } = ctx;
  const s = progress.settings;
  const unchecked = allVocab.filter(v => v.reviewed === false && !progress.reviewedLocal[v.id]).length;
  const tts = speechSynthesisAvailable();
  const de = tts && hasGermanVoice();
  const asr = isSpeechRecognitionSupported();

  container.innerHTML = `
    <div class="section-head"><div><h2>Settings</h2>
      <p class="muted small" style="margin:0.15rem 0 0;">Everything is stored in this browser only. Nothing is sent anywhere unless you use the optional AI roleplay with your own key.</p></div></div>

    <div class="grid-2">
      <div class="card">
        <h3>Learning</h3>
        <div class="form-row"><label for="set-daily">Reviews per day (goal shown on the dashboard)</label>
          <input id="set-daily" type="number" min="5" max="100" value="${esc(s.dailyTarget)}" /></div>
        <div class="form-row"><label for="set-new">New words per day</label>
          <input id="set-new" type="number" min="0" max="30" value="${esc(s.newPerDay)}" />
          <span class="small muted">Small numbers work better: new words come back again and again, so the review pile grows fast.</span></div>
        <button class="btn btn-primary btn-sm" id="set-save-learning">Save</button>
      </div>

      <div class="card">
        <h3>Display &amp; sound</h3>
        <div class="form-row"><label for="set-theme">Theme</label>
          <select id="set-theme">
            <option value="auto" ${s.theme === 'auto' ? 'selected' : ''}>Automatic (follow device)</option>
            <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Light</option>
            <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Dark</option>
          </select></div>
        <label class="checklist-item" style="border:none;padding:0.2rem 0 0.6rem;">
          <input type="checkbox" id="set-my" ${s.showBurmese ? 'checked' : ''} />
          <div><strong>Show Burmese meanings</strong><div class="small muted">Burmese text is hidden everywhere when off.</div></div></label>
        <div class="form-row"><label for="set-rate">German speech speed: <span id="set-rate-val">${Number(s.ttsRate).toFixed(2)}</span>×</label>
          <input id="set-rate" type="range" min="0.6" max="1.2" step="0.05" value="${esc(s.ttsRate)}" /></div>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          <button class="btn btn-sm" id="set-test-voice" ${tts ? '' : 'disabled'}>Play test sentence</button>
        </div>
        <p class="small muted" style="margin:0.6rem 0 0;">
          German speech output: <strong>${tts ? (de ? 'available' : 'available, but no German voice found yet') : 'not available on this device'}</strong>.
          ${tts && !de ? 'Install a German voice in the device’s text-to-speech settings. Some browsers load voices a moment after start; reopen this page if it stays empty.' : ''}<br />
          Speech recognition (speaking drills): <strong>${asr ? 'available' : 'not available in this browser'}</strong>.
          It only converts speech to text. It cannot judge pronunciation, so rate yourself honestly.
        </p>
      </div>
    </div>

    <div class="card">
      <h3>Backup &amp; restore</h3>
      <p class="small muted" style="margin-top:0;">Last export: <strong>${esc(fmtDate(progress.lastExport))}</strong>. Export before you clear browser data or change phone. The API key is never included.</p>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
        <button class="btn btn-primary btn-sm" id="set-export">Export progress (.json)</button>
        <label class="btn btn-sm" style="cursor:pointer;">Import progress (.json)
          <input id="set-import" type="file" accept="application/json,.json" style="display:none;" /></label>
      </div>
    </div>

    <div class="card">
      <h3>Optional AI roleplay</h3>
      <p class="small" style="margin-top:0;">The API key for the online roleplay is entered on the Roleplay page (tab “Online AI”). It is saved only in this browser and never exported. Offline roleplay needs no key.</p>
      <button class="btn btn-sm" id="set-go-roleplay">Open Roleplay</button>
    </div>

    <div class="card">
      <h3>About the content</h3>
      <p class="small" style="margin-top:0;">The vocabulary, dialogues and roleplays were drafted with AI and have <strong>not</strong> been checked by a native speaker or against a dictionary. ${unchecked} of ${allVocab.length} vocabulary entries are still marked “unchecked”. Treat them as study material, and check unsure items with a teacher or a dictionary (Duden, DWDS). You can mark an entry as checked from its detail page.</p>
      <p class="small muted" style="margin-bottom:0;">All patients and names are fictional. The app teaches language only. It contains no clinical protocols or dosing, and nothing here replaces your ward’s own procedures.</p>
    </div>

    <div class="card">
      <h3>Reset</h3>
      <p class="small muted" style="margin-top:0;">Deletes review history, streak, notes, favourites and your own added words. Settings stay.</p>
      <button class="btn btn-danger btn-sm" id="set-reset">Reset progress…</button>
    </div>
  `;

  const $ = (sel) => container.querySelector(sel);
  const clampInt = (v, lo, hi, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def; };

  $('#set-save-learning').onclick = () => {
    s.dailyTarget = clampInt($('#set-daily').value, 5, 100, 20);
    s.newPerDay = clampInt($('#set-new').value, 0, 30, 8);
    saveProgress(progress);
    toast('Saved.');
    refresh();
  };
  $('#set-theme').onchange = (e) => { s.theme = e.target.value; saveProgress(progress); applyDisplaySettings(); };
  $('#set-my').onchange = (e) => { s.showBurmese = e.target.checked; saveProgress(progress); applyDisplaySettings(); };
  $('#set-rate').oninput = (e) => {
    s.ttsRate = Number(e.target.value);
    $('#set-rate-val').textContent = s.ttsRate.toFixed(2);
  };
  $('#set-rate').onchange = () => saveProgress(progress);
  $('#set-test-voice').onclick = () => {
    if (!speakGerman('Guten Tag, ich möchte kurz die Übergabe machen.', s.ttsRate)) toast('No German voice could be started on this device.');
  };

  $('#set-export').onclick = () => {
    exportProgressJSON(progress);
    toast('Backup downloaded (API key excluded).');
    refresh();
  };

  $('#set-import').onchange = (ev) => {
    const file = ev.target.files && ev.target.files[0];
    const input = ev.target;
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => { toast('The file could not be read.'); input.value = ''; };
    reader.onload = async () => {
      try {
        // Validate first so the dialog only appears for a usable file.
        validateAndImportProgress(reader.result, JSON.parse(JSON.stringify(progress)), 'dry');
      } catch (err) {
        toast(`Import failed: ${err.message}`);
        input.value = '';
        return;
      }
      const choice = await dialog({
        title: 'Import backup',
        body: '<strong>Merge</strong> keeps what you have and adds the newer data from the file (recommended).<br /><strong>Replace</strong> discards the current progress on this device and uses only the file.',
        actions: [{ label: 'Merge', value: 'merge', kind: 'primary' }, { label: 'Replace', value: 'replace', kind: 'danger' }]
      });
      input.value = '';
      if (!choice) return;
      try {
        const updated = validateAndImportProgress(reader.result, progress, choice);
        Object.keys(progress).forEach((k) => delete progress[k]);
        Object.assign(progress, updated);
        applyDisplaySettings();
        toast(choice === 'merge' ? 'Backup merged.' : 'Backup restored.');
        refresh();
      } catch (err) {
        toast(`Import failed: ${err.message}`);
      }
    };
    reader.readAsText(file);
  };

  $('#set-go-roleplay').onclick = () => navigate('roleplay');

  $('#set-reset').onclick = async () => {
    const ok = await confirmDialog('Reset progress?', 'All review history, streak, notes, favourites and added words on this device will be deleted. Export a backup first if you might want them back.', 'Reset everything', true);
    if (!ok) return;
    resetProgress(progress);
    toast('Progress reset.');
    refresh();
  };
}
