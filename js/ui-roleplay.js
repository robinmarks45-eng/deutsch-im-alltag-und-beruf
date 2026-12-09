import { esc, saveProgress, recordActivity } from './store.js';
import { speakGerman, stopSpeaking } from './speech.js';
import { shuffle } from './text.js';

const rpState = {
  tab: 'local',
  selectedId: null,
  nodeId: null,
  history: [],
  order: [],
  recorded: false,
  aiMessages: [],
  aiBusy: false,
  aiScenario: 'You are Dr. Klein, a busy surgical ward physician in Germany. The learner is a surgical nurse reporting a fictional patient with rising post-op pain and mild fever. Stay in character in natural German (2-3 sentences), then add a short [Feedback] section in English focusing ONLY on errors affecting meaning, clarity, or clinical professionalism (ignore minor slips).'
};

function startLocalScenario(rp) {
  rpState.selectedId = rp.id;
  rpState.nodeId = rp.start;
  rpState.history = [];
  rpState.recorded = false;
  setOrder(rp);
}

// Answer options are shuffled per step, so the best answer is not always in the same place.
function setOrder(rp) {
  const node = rp.nodes[rpState.nodeId];
  rpState.order = node && node.choices ? shuffle(node.choices.map((_, i) => i)) : [];
}

function summarize(history) {
  const n = { strong: 0, okay: 0, weak: 0 };
  history.forEach(h => { n[h.quality] = (n[h.quality] || 0) + 1; });
  return n;
}

export async function callByokAI(ai, systemPrompt, messages) {
  if (ai.provider === 'gemini') {
    const model = encodeURIComponent(ai.model || 'gemini-2.5-flash');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const contents = messages.map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }));
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': ai.apiKey
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text || '(No response text)';
  }

  const res = await fetch(ai.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${ai.apiKey}` },
    body: JSON.stringify({
      model: ai.model,
      messages: [{ role: 'system', content: systemPrompt }, ...messages]
    })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '(No response text)';
}

export function renderRoleplay(container, ctx) {
  const { roleplays, progress, toast } = ctx;
  stopSpeaking();
  const activeRp = roleplays.find(r => r.id === rpState.selectedId) || roleplays[0];
  if (!rpState.selectedId && activeRp) startLocalScenario(activeRp);

  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Roleplay Trainer</h2>
        <p class="muted small" style="margin:0.15rem 0 0;">Offline scripted branching scenarios (no AI required) + optional BYOK online AI mode.</p>
      </div>
    </div>

    <div class="tabs">
      <button class="tab-btn ${rpState.tab==='local'?'active':''}" data-tab="local">Local / Offline Branching (${roleplays.length})</button>
      <button class="tab-btn ${rpState.tab==='ai'?'active':''}" data-tab="ai">Optional AI Mode (BYOK · Online Only)</button>
    </div>

    <div id="rp-body"></div>
  `;

  container.querySelectorAll('[data-tab]').forEach(b => {
    b.onclick = () => { rpState.tab = b.dataset.tab; renderRoleplay(container, ctx); };
  });

  const body = container.querySelector('#rp-body');

  if (rpState.tab === 'local') {
    const node = activeRp.nodes[rpState.nodeId];
    body.innerHTML = `
      <div class="filters-bar">
        <select id="rp-sel" class="grow">
          ${roleplays.map(r => `<option value="${esc(r.id)}" ${r.id===activeRp.id?'selected':''}>[${r.cefr}] ${esc(r.title)}${progress.roleplay[r.id] ? ` (done ${progress.roleplay[r.id].count}×)` : ''}</option>`).join('')}
        </select>
        <button class="btn btn-sm" id="rp-restart">Restart Scenario</button>
      </div>

      <div class="card">
        <div class="badge-row" style="margin:0 0 0.45rem;">
          <span class="badge badge-cefr">${esc(activeRp.cefr)}</span>
          <span class="badge">${esc(activeRp.domain)}</span>
          <span class="badge badge-ok">Works 100% Offline</span>
        </div>
        <h3 style="margin:0.15rem 0;">${esc(activeRp.title)}</h3>
        <p class="small muted" style="margin:0 0 0.8rem;">${esc(activeRp.description)}</p>

        ${rpState.history.map(h => `
          <div class="dlg-line">
            <div class="dlg-speaker">${esc(activeRp.partner)}</div>
            <div>${esc(h.partner_de)}</div>
          </div>
          <div class="dlg-line learner">
            <div class="dlg-speaker">You</div>
            <div>${esc(h.choice_de)}</div>
            <div class="callout ${h.quality==='strong'?'ok':h.quality==='okay'?'':'warn'}" style="margin:0.45rem 0 0;">
              <strong>Feedback:</strong> ${esc(h.feedback)}
            </div>
          </div>
        `).join('')}

        <div class="dlg-line" style="border-left-color:var(--accent);">
          <div class="dlg-head">
            <span class="dlg-speaker">${esc(activeRp.partner)}</span>
            <button class="btn btn-sm btn-ghost" id="rp-speak-now">🔊</button>
          </div>
          <div style="font-weight:600;">${esc(node.partner_de)}</div>
          <div class="small muted">${esc(node.partner_en)}</div>
        </div>

        ${node.end ? (() => {
          const sm = summarize(rpState.history);
          return `
          <div class="callout ok"><strong>Scenario debrief:</strong> ${esc(node.debrief)}</div>
          <div class="callout"><strong>Your answers:</strong> ${sm.strong} strong · ${sm.okay} okay · ${sm.weak} to improve.
            ${sm.weak ? 'Try again and compare how the strong answers are built.' : 'Nicely done.'}</div>
          <button class="btn btn-primary" id="rp-again">Practice again</button>`;
        })() : `
          <h4 style="margin:0.9rem 0 0.45rem;font-size:0.9rem;">Choose your response:</h4>
          ${rpState.order.map(i => `
            <button class="choice-btn rp-choice" data-cidx="${i}">${esc(node.choices[i].de)}</button>
          `).join('')}
        `}
      </div>
    `;

    body.querySelector('#rp-sel').onchange = (e) => {
      const nextRp = roleplays.find(r => r.id === e.target.value);
      startLocalScenario(nextRp);
      renderRoleplay(container, ctx);
    };
    body.querySelector('#rp-restart').onclick = () => { startLocalScenario(activeRp); renderRoleplay(container, ctx); };
    const again = body.querySelector('#rp-again');
    if (again) again.onclick = () => { startLocalScenario(activeRp); renderRoleplay(container, ctx); };
    body.querySelector('#rp-speak-now').onclick = () => speakGerman(node.partner_de, progress.settings.ttsRate);
    body.querySelectorAll('.rp-choice').forEach(btn => {
      btn.onclick = () => {
        const ch = node.choices[Number(btn.dataset.cidx)];
        rpState.history.push({
          partner_de: node.partner_de,
          choice_de: ch.de,
          quality: ch.quality,
          feedback: ch.feedback
        });
        rpState.nodeId = ch.next;
        const nextNode = activeRp.nodes[ch.next];
        if (!nextNode) { toast('This scenario has a broken link. Please report it.'); rpState.nodeId = activeRp.start; rpState.history = []; }
        setOrder(activeRp);
        if (nextNode && nextNode.end && !rpState.recorded) {
          rpState.recorded = true;
          const sm = summarize(rpState.history);
          const rec = progress.roleplay[activeRp.id] || { count: 0, best: 0 };
          progress.roleplay[activeRp.id] = { count: rec.count + 1, last: Date.now(), best: Math.max(rec.best || 0, sm.strong), total: rpState.history.length };
          recordActivity(progress, 1);
        }
        renderRoleplay(container, ctx);
      };
    });
  } else {
    const ai = progress.settings.aiConfig;
    const isGemini = ai.provider === 'gemini';
    body.innerHTML = `
      <div class="callout warn">
        <strong>Optional online feature (bring your own key):</strong> The AI can make mistakes, also in its German and its feedback. Use fictional patients only and never type real patient data.<br /> Requires an active internet connection and your own API key.
        Your key is stored <strong>only in your browser's localStorage</strong>, never hard-coded, and automatically stripped from exported progress backups.
      </div>
      <div class="card">
        <h3>API Settings (Browser-Only Key)</h3>
        <div class="grid-2">
          <div class="form-row">
            <label>Provider</label>
            <select id="ai-provider">
              <option value="openai" ${!isGemini?'selected':''}>OpenAI-Compatible REST</option>
              <option value="gemini" ${isGemini?'selected':''}>Google Gemini REST</option>
            </select>
          </div>
          <div class="form-row">
            <label>Model</label>
            <input id="ai-model" type="text" value="${esc(ai.model)}" />
          </div>
        </div>
        <div class="grid-2">
          <div class="form-row ${isGemini ? 'hidden' : ''}" id="ai-ep-row">
            <label>Endpoint URL</label>
            <input id="ai-endpoint" type="text" value="${esc(ai.endpoint)}" />
          </div>
          <div class="form-row">
            <label>Your API Key (stored locally only)</label>
            <input id="ai-key" type="password" value="${esc(ai.apiKey)}" placeholder="${isGemini ? 'AIza…' : 'sk-…'}" />
          </div>
        </div>
        <div style="display:flex;gap:0.5rem;">
          <button class="btn btn-sm btn-primary" id="ai-save">Save Key Locally</button>
          <button class="btn btn-sm btn-danger" id="ai-clear">Clear Key</button>
        </div>
      </div>

      <div class="card">
        <h3>Interactive Roleplay Session</h3>
        <div class="form-row">
          <label>Scenario Instruction</label>
          <textarea id="ai-scenario" rows="2">${esc(rpState.aiScenario)}</textarea>
        </div>
        <div style="display:flex;gap:0.5rem;margin-bottom:0.8rem;">
          <button class="btn btn-sm" id="ai-reset-chat">Start / Reset Conversation</button>
        </div>

        <div id="ai-chat-log">
          ${rpState.aiMessages.length === 0
            ? `<p class="small muted">Type a German opening line below (e.g., "Guten Tag Dr. Klein, ich rufe von Station 4B an …") to begin.</p>`
            : rpState.aiMessages.map(m => `
                <div class="dlg-line ${m.role==='user'?'learner':''}">
                  <div class="dlg-speaker">${m.role==='user'?'You':'Roleplay Partner + Feedback'}</div>
                  <div style="white-space:pre-wrap;">${esc(m.content)}</div>
                </div>
              `).join('')
          }
        </div>

        <div style="display:flex;gap:0.5rem;margin-top:0.75rem;">
          <input id="ai-input" type="text" class="grow" placeholder="Write your German response…" ${rpState.aiBusy?'disabled':''} />
          <button class="btn btn-primary" id="ai-send" ${rpState.aiBusy?'disabled':''}>${rpState.aiBusy?'Sending…':'Send'}</button>
        </div>
      </div>
    `;

    body.querySelector('#ai-provider').onchange = (e) => {
      ai.provider = e.target.value;
      if (ai.provider === 'gemini' && ai.model === 'gpt-4o-mini') ai.model = 'gemini-2.5-flash';
      if (ai.provider === 'openai' && ai.model.startsWith('gemini')) ai.model = 'gpt-4o-mini';
      saveProgress(progress);
      renderRoleplay(container, ctx);
    };
    body.querySelector('#ai-save').onclick = () => {
      ai.provider = body.querySelector('#ai-provider').value;
      ai.endpoint = body.querySelector('#ai-endpoint').value.trim();
      ai.model = body.querySelector('#ai-model').value.trim();
      ai.apiKey = body.querySelector('#ai-key').value.trim();
      saveProgress(progress);
      toast('AI settings saved to this browser only.');
    };
    body.querySelector('#ai-clear').onclick = () => {
      ai.apiKey = '';
      saveProgress(progress);
      toast('API key removed from localStorage.');
      renderRoleplay(container, ctx);
    };
    body.querySelector('#ai-scenario').oninput = (e) => { rpState.aiScenario = e.target.value; };
    body.querySelector('#ai-reset-chat').onclick = () => { rpState.aiMessages = []; renderRoleplay(container, ctx); };

    const sendMsg = async () => {
      if (!navigator.onLine) { toast('Offline: AI mode requires an internet connection.'); return; }
      if (!ai.apiKey) { toast('Please save your own API key first.'); return; }
      const inp = body.querySelector('#ai-input');
      const txt = inp.value.trim();
      if (!txt) return;
      rpState.aiMessages.push({ role: 'user', content: txt });
      rpState.aiBusy = true;
      renderRoleplay(container, ctx);

      try {
        const reply = await callByokAI(ai, rpState.aiScenario, rpState.aiMessages);
        rpState.aiMessages.push({ role: 'assistant', content: reply });
      } catch (err) {
        toast(`AI request failed: ${err.message}`);
      } finally {
        rpState.aiBusy = false;
        renderRoleplay(container, ctx);
      }
    };
    body.querySelector('#ai-send').onclick = sendMsg;
    body.querySelector('#ai-input').onkeydown = (e) => { if (e.key === 'Enter') sendMsg(); };
  }
}
