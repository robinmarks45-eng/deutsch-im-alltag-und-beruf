import { esc, recordActivity } from './store.js';
import { speakGerman, isSpeechRecognitionSupported, startGermanDictation } from './speech.js';

const spState = {
  tab: 'discourse',
  timerId: null,
  remaining: 0,
  activePromptId: null
};

function clearTimer() {
  if (spState.timerId) {
    clearInterval(spState.timerId);
    spState.timerId = null;
  }
}

// Record yourself: the answer stays in memory on this device only (a blob URL), nothing is uploaded or saved.
const rec = { mr: null, stream: null, url: null };
export function canRecord() {
  return !!(typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof window !== 'undefined' && window.MediaRecorder);
}
function stopRecording() {
  try { if (rec.mr && rec.mr.state !== 'inactive') rec.mr.stop(); } catch (e) { /* already stopped */ }
  if (rec.stream) rec.stream.getTracks().forEach((t) => t.stop());
  rec.stream = null;
  rec.mr = null;
}

export function cleanupSpeaking() {
  clearTimer();
  stopRecording();
}

export function renderSpeaking(container, ctx) {
  const { speaking, progress, toast } = ctx;

  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Speaking Skills (B2→C1)</h2>
        <p class="muted small" style="margin:0.15rem 0 0;">Spontaneous discourse markers, communication repair strategies, and timed speaking drills.</p>
      </div>
    </div>

    <div class="tabs">
      <button class="tab-btn ${spState.tab==='discourse'?'active':''}" data-tab="discourse">Discourse Expressions</button>
      <button class="tab-btn ${spState.tab==='repair'?'active':''}" data-tab="repair">Repair Strategies</button>
      <button class="tab-btn ${spState.tab==='prompts'?'active':''}" data-tab="prompts">Timed Speaking Prompts</button>
    </div>

    <div id="sp-body"></div>
  `;

  container.querySelectorAll('[data-tab]').forEach(btn => {
    btn.onclick = () => { cleanupSpeaking(); spState.tab = btn.dataset.tab; renderSpeaking(container, ctx); };
  });

  const body = container.querySelector('#sp-body');

  if (spState.tab === 'discourse') {
    body.innerHTML = `<div class="grid-2">
      ${speaking.discourse.map(d => `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
            <div class="badge-row" style="margin:0;">
              <span class="badge badge-cefr">${esc(d.cefr)}</span>
              <span class="badge">${esc(d.category)}</span>
              <span class="badge">${esc(d.register)}</span>
            </div>
            <button class="btn btn-sm btn-ghost sp-say" data-text="${esc(d.example_de)}">🔊</button>
          </div>
          <div style="font-size:1.05rem;font-weight:700;margin-top:0.5rem;">${esc(d.de)}</div>
          <div class="small">${esc(d.en)}</div>
          <div class="small muted my-text">${esc(d.my || '')}</div>
          <div class="callout" style="margin-top:0.6rem;">
            <div>${esc(d.example_de)}</div>
            <div class="small muted">${esc(d.example_en)}</div>
          </div>
          <div class="small muted">${esc(d.note)}</div>
        </div>
      `).join('')}
    </div>`;
  } else if (spState.tab === 'repair') {
    body.innerHTML = `<div class="grid-2">
      ${speaking.repair.map(r => `
        <div class="card">
          <h3 style="margin-bottom:0.15rem;">${esc(r.strategy)}</h3>
          <div class="small muted my-text" style="margin-bottom:0.6rem;">${esc(r.strategy_my || '')}</div>
          ${r.chunks.map(c => `
            <div class="dlg-line">
              <div class="dlg-head">
                <strong>${esc(c.de)}</strong>
                <button class="btn btn-sm btn-ghost sp-say" data-text="${esc(c.de)}">🔊</button>
              </div>
              <div class="small muted">${esc(c.en)}</div>
            </div>
          `).join('')}
        </div>
      `).join('')}
    </div>`;
  } else {
    const prompt = speaking.prompts.find(p => p.id === spState.activePromptId) || speaking.prompts[0];
    spState.activePromptId = prompt.id;
    body.innerHTML = `
      <div class="filters-bar">
        <select id="sp-prompt-sel" class="grow">
          ${speaking.prompts.map(p => `<option value="${esc(p.id)}" ${p.id===prompt.id?'selected':''}>[${p.cefr} · ${p.seconds}s] ${esc(p.title)}</option>`).join('')}
        </select>
      </div>
      <div class="card">
        <div class="badge-row" style="margin:0 0 0.5rem;">
          <span class="badge badge-cefr">${esc(prompt.cefr)}</span>
          <span class="badge">${esc(prompt.domain)}</span>
          <span class="badge">${prompt.seconds}s target</span>
        </div>
        <h3>${esc(prompt.title)}</h3>
        <p>${esc(prompt.instruction)}</p>
        <div class="callout">
          <strong>Try to weave in these chunks:</strong>
          <div class="badge-row">${prompt.target_chunks.map(c => `<span class="badge badge-cefr">${esc(c)}</span>`).join('')}</div>
        </div>
        <div style="display:flex;align-items:center;gap:0.65rem;flex-wrap:wrap;margin:0.8rem 0;">
          <button class="btn btn-primary" id="sp-start-timer">Start ${prompt.seconds}s Timer</button>
          <button class="btn" id="sp-stop-timer">Stop</button>
          <strong id="sp-timer-display" style="font-size:1.2rem;">${prompt.seconds}s</strong>
          ${isSpeechRecognitionSupported() ? `<button class="btn" id="sp-dictate">🎤 Browser Transcript</button>` : ''}
        </div>
        ${canRecord() ? `<div class="callout" style="margin:0 0 0.8rem;">
          <strong>Record yourself and listen back</strong>
          <p class="small muted" style="margin:0.2rem 0 0.5rem;">Stays on this phone only and is gone when you leave the page. Listen for: clear main point, pauses, endings (-en, -er), word stress. The app cannot grade pronunciation; a colleague or teacher can.</p>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;">
            <button class="btn" id="sp-rec">🎙 Record</button>
            <button class="btn" id="sp-rec-stop" disabled>■ Stop</button>
            <audio id="sp-rec-audio" controls ${rec.url ? `src="${rec.url}"` : 'class="hidden"'} style="max-width:100%;"></audio>
          </div>
        </div>` : ''}
        ${prompt.model_answer ? `<details class="callout" style="margin:0 0 0.8rem;">
          <summary><strong>Model answer</strong> <span class="small muted">(open after you have tried it yourself)</span></summary>
          <p style="margin:0.5rem 0;">${esc(prompt.model_answer)}</p>
          <button class="btn btn-sm btn-ghost sp-say" data-text="${esc(prompt.model_answer)}">🔊 Listen</button>
          <p class="small muted" style="margin:0.4rem 0 0;">One possible answer, AI-drafted and not checked by a native speaker.</p>
        </details>` : ''}
        <div class="form-row">
          <label for="sp-notes">Draft / Speech Transcript (optional — browser speech recognition only transcribes, does not grade pronunciation)</label>
          <textarea id="sp-notes" rows="4" placeholder="Speak out loud first, or use browser transcription to review your phrasing…"></textarea>
        </div>
        <h4 style="margin:0.8rem 0 0.35rem;font-size:0.9rem;">Quick Self-Check</h4>
        <label class="checklist-item"><input type="checkbox" /> <span>Stated my main point clearly in the first sentence</span></label>
        <label class="checklist-item"><input type="checkbox" /> <span>Used appropriate register (Sie vs. Du, professional tone)</span></label>
        <label class="checklist-item"><input type="checkbox" /> <span>Used at least 2 target chunks naturally without translating word-by-word</span></label>
        <div style="margin-top:0.8rem;">
          <button class="btn btn-sm" id="sp-log-done">✓ Mark Speaking Drill Done (+1 today's activity)</button>
        </div>
      </div>
    `;
    body.querySelector('#sp-prompt-sel').onchange = (e) => {
      cleanupSpeaking();
      spState.activePromptId = e.target.value;
      renderSpeaking(container, ctx);
    };
    const disp = body.querySelector('#sp-timer-display');
    body.querySelector('#sp-start-timer').onclick = () => {
      clearTimer();
      spState.remaining = prompt.seconds;
      disp.textContent = `${spState.remaining}s`;
      spState.timerId = setInterval(() => {
        if (!disp.isConnected) { cleanupSpeaking(); return; }
        spState.remaining -= 1;
        disp.textContent = spState.remaining > 0 ? `${spState.remaining}s` : 'Time up!';
        if (spState.remaining <= 0) clearTimer();
      }, 1000);
    };
    body.querySelector('#sp-stop-timer').onclick = () => clearTimer();
    const recBtn = body.querySelector('#sp-rec');
    if (recBtn) {
      const stopBtn = body.querySelector('#sp-rec-stop');
      const audio = body.querySelector('#sp-rec-audio');
      recBtn.onclick = async () => {
        stopRecording();
        try {
          rec.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (err) {
          toast('Microphone not available: ' + (err && err.message ? err.message : err));
          return;
        }
        const chunks = [];
        rec.mr = new MediaRecorder(rec.stream);
        rec.mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        rec.mr.onstop = () => {
          if (rec.url) URL.revokeObjectURL(rec.url);
          rec.url = chunks.length ? URL.createObjectURL(new Blob(chunks, { type: chunks[0].type || 'audio/webm' })) : null;
          if (audio.isConnected && rec.url) { audio.src = rec.url; audio.classList.remove('hidden'); }
          recBtn.disabled = false; recBtn.textContent = '🎙 Record again'; stopBtn.disabled = true;
        };
        rec.mr.start();
        recBtn.disabled = true; recBtn.textContent = '● Recording …'; stopBtn.disabled = false;
      };
      stopBtn.onclick = () => stopRecording();
    }
    body.querySelector('#sp-log-done').onclick = () => {
      recordActivity(progress, 1);
      toast('Speaking drill logged toward today’s target.');
    };
    const mic = body.querySelector('#sp-dictate');
    if (mic) mic.onclick = () => {
      const ta = body.querySelector('#sp-notes');
      mic.textContent = 'Listening…';
      startGermanDictation({
        onResult: (txt) => { ta.value = (ta.value ? ta.value + ' ' : '') + txt; },
        onEnd: () => { mic.textContent = '🎤 Browser Transcript'; },
        onError: (err) => { toast(`Mic: ${err}`); mic.textContent = '🎤 Browser Transcript'; }
      });
    };
  }

  body.querySelectorAll('.sp-say').forEach(b => {
    b.onclick = () => speakGerman(b.dataset.text, progress.settings.ttsRate);
  });
}
