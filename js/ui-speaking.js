import { esc, recordActivity } from './store.js';
import { speakGerman, isSpeechRecognitionSupported, startGermanDictation } from './speech.js';

const spState = {
  tab: 'discourse',
  timerId: null,
  remaining: 0,
  activePromptId: null
};

export function cleanupSpeaking() {
  if (spState.timerId) {
    clearInterval(spState.timerId);
    spState.timerId = null;
  }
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
      cleanupSpeaking();
      spState.remaining = prompt.seconds;
      disp.textContent = `${spState.remaining}s`;
      spState.timerId = setInterval(() => {
        if (!disp.isConnected) { cleanupSpeaking(); return; }
        spState.remaining -= 1;
        disp.textContent = spState.remaining > 0 ? `${spState.remaining}s` : 'Time up!';
        if (spState.remaining <= 0) cleanupSpeaking();
      }, 1000);
    };
    body.querySelector('#sp-stop-timer').onclick = () => cleanupSpeaking();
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
