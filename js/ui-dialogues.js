import { esc } from './store.js';
import { speakGerman, isSpeechRecognitionSupported, startGermanDictation } from './speech.js';

const dlgState = {
  domain: 'all',
  selectedId: null,
  showEn: true,
  practiceMode: false,
  revealedLines: {}
};

export function renderDialogues(container, ctx) {
  const { dialogues, progress, toast } = ctx;
  const list = dialogues.filter(d => dlgState.domain === 'all' || d.domain === dlgState.domain);
  const selected = dialogues.find(d => d.id === dlgState.selectedId) || list[0];
  if (selected) dlgState.selectedId = selected.id;

  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Dialogues (${dialogues.length} Scenarios)</h2>
        <p class="muted small" style="margin:0.15rem 0 0;">Realistic hospital, workplace, and everyday German exchanges with "Say It Yourself" practice.</p>
      </div>
      <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
        <select id="dlg-domain">
          <option value="all" ${dlgState.domain==='all'?'selected':''}>All Domains</option>
          <option value="medical" ${dlgState.domain==='medical'?'selected':''}>Surgical Nursing</option>
          <option value="work" ${dlgState.domain==='work'?'selected':''}>Workplace</option>
          <option value="everyday" ${dlgState.domain==='everyday'?'selected':''}>Everyday</option>
        </select>
        <button class="btn btn-sm" id="dlg-toggle-en">EN: ${dlgState.showEn ? 'ON' : 'OFF'}</button>
        <button class="btn btn-sm ${dlgState.practiceMode ? 'btn-primary' : ''}" id="dlg-toggle-prac">
          ${dlgState.practiceMode ? 'Exit Say-It-Yourself' : 'Say It Yourself Mode'}
        </button>
      </div>
    </div>

    <div class="filters-bar">
      <select id="dlg-select" class="grow">
        ${list.map(d => `<option value="${esc(d.id)}" ${selected && d.id===selected.id?'selected':''}>[${d.cefr}] ${esc(d.title)}</option>`).join('')}
      </select>
    </div>

    ${selected ? `
      <div class="card">
        <div class="badge-row" style="margin:0 0 0.45rem;">
          <span class="badge badge-cefr">${esc(selected.cefr)}</span>
          <span class="badge">${esc(selected.domain)}</span>
          <span class="badge">Your role: ${esc(selected.learner_role)}</span>
        </div>
        <h3 style="margin:0.2rem 0;font-size:1.15rem;">${esc(selected.title)}</h3>
        <div class="small muted" style="margin-bottom:0.6rem;">${esc(selected.title_de)}</div>
        <div class="callout"><strong>Situation:</strong> ${esc(selected.situation)}</div>

        <h4 style="margin:0.8rem 0 0.4rem;font-size:0.92rem;">Key Phrases to Activate</h4>
        <div style="display:flex;flex-wrap:wrap;gap:0.4rem;margin-bottom:0.9rem;">
          ${selected.key_phrases.map(kp => `
            <button class="chip dlg-kp" data-text="${esc(kp)}">🔊 ${esc(kp)}</button>
          `).join('')}
        </div>

        <h4 style="margin:0.9rem 0 0.5rem;font-size:0.92rem;">
          ${dlgState.practiceMode ? 'Say It Yourself Practice (Your lines are hidden — respond aloud or type, then reveal)' : 'Natural German Dialogue'}
        </h4>

        <div>
          ${selected.lines.map((line, i) => {
            const isLearner = line.speaker === selected.learner_role;
            const hidden = dlgState.practiceMode && isLearner && !dlgState.revealedLines[`${selected.id}-${i}`];
            return `
              <div class="dlg-line ${isLearner ? 'learner' : ''}">
                <div class="dlg-head">
                  <span class="dlg-speaker">${esc(line.speaker)}${isLearner ? ' (You)' : ''}</span>
                  ${!hidden ? `<button class="btn btn-sm btn-ghost dlg-speak" data-text="${esc(line.de)}">🔊</button>` : ''}
                </div>
                ${hidden ? `
                  <div class="small muted" style="margin-bottom:0.4rem;">
                    <strong>Cue (EN):</strong> ${esc(line.en)}
                    <div class="my-text"><strong>Cue (MY):</strong> ${esc(line.my || '')}</div>
                  </div>
                  <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
                    <input type="text" class="grow prac-inp" id="prac-inp-${i}" placeholder="Speak aloud or type your German response…" />
                    ${isSpeechRecognitionSupported() ? `<button class="btn btn-sm prac-mic" data-idx="${i}">🎤</button>` : ''}
                    <button class="btn btn-sm btn-primary prac-rev" data-idx="${i}">Reveal Model</button>
                  </div>
                ` : `
                  <div style="font-weight:500;">${esc(line.de)}</div>
                  ${dlgState.showEn ? `<div class="small muted" style="margin-top:0.2rem;">${esc(line.en)}</div>` : ''}
                  <div class="small muted my-text" style="margin-top:0.15rem;">${esc(line.my || '')}</div>
                `}
              </div>
            `;
          }).join('')}
        </div>

        <div class="grid-2" style="margin-top:1rem;">
          <div class="callout">
            <strong>Formal vs. Informal Variants</strong>
            <div class="small" style="margin-top:0.35rem;"><strong>Formal:</strong> ${esc(selected.formal_vs_informal.formal)}</div>
            <div class="small" style="margin-top:0.25rem;"><strong>Informal:</strong> ${esc(selected.formal_vs_informal.informal)}</div>
          </div>
          <div class="callout">
            <strong>Alternative Phrasings</strong>
            <ul style="margin:0.3rem 0 0;padding-left:1.1rem;" class="small">
              ${selected.alternatives.map(a => `<li>${esc(a)}</li>`).join('')}
            </ul>
          </div>
        </div>
        <div class="callout warn"><strong>Common Mistake:</strong> ${esc(selected.common_mistakes)}</div>
      </div>
    ` : ''}
  `;

  container.querySelector('#dlg-domain').onchange = (e) => {
    dlgState.domain = e.target.value;
    dlgState.selectedId = null;
    renderDialogues(container, ctx);
  };
  container.querySelector('#dlg-select').onchange = (e) => {
    dlgState.selectedId = e.target.value;
    dlgState.revealedLines = {};
    renderDialogues(container, ctx);
  };
  container.querySelector('#dlg-toggle-en').onclick = () => {
    dlgState.showEn = !dlgState.showEn;
    renderDialogues(container, ctx);
  };
  container.querySelector('#dlg-toggle-prac').onclick = () => {
    dlgState.practiceMode = !dlgState.practiceMode;
    dlgState.revealedLines = {};
    renderDialogues(container, ctx);
  };
  container.querySelectorAll('.dlg-speak, .dlg-kp').forEach(b => {
    b.onclick = () => speakGerman(b.dataset.text, progress.settings.ttsRate);
  });
  container.querySelectorAll('.prac-rev').forEach(b => {
    b.onclick = () => {
      dlgState.revealedLines[`${selected.id}-${b.dataset.idx}`] = true;
      renderDialogues(container, ctx);
    };
  });
  container.querySelectorAll('.prac-mic').forEach(b => {
    b.onclick = () => {
      const inp = container.querySelector(`#prac-inp-${b.dataset.idx}`);
      b.textContent = '…';
      startGermanDictation({
        onResult: (txt) => { inp.value = txt; },
        onEnd: () => { b.textContent = '🎤'; },
        onError: (err) => { toast(`Mic: ${err}`); b.textContent = '🎤'; }
      });
    };
  });
}
