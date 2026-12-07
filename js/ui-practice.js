// One "Practice" group for the three speaking-style areas that have little content each:
// Dialogues, Speaking and Roleplay (including the optional online AI mode with an API key).
// The three views themselves are unchanged; this file only provides the shared tab bar.
import { esc } from './store.js';
import { renderDialogues } from './ui-dialogues.js';
import { renderSpeaking, cleanupSpeaking } from './ui-speaking.js';
import { renderRoleplay } from './ui-roleplay.js';

export const PRACTICE_TABS = ['dialogues', 'speaking', 'roleplay'];
const LABELS = { dialogues: 'Dialogues', speaking: 'Speaking', roleplay: 'Roleplay' };
const RENDERERS = { dialogues: renderDialogues, speaking: renderSpeaking, roleplay: renderRoleplay };

export function renderPractice(container, ctx, tab) {
  const active = PRACTICE_TABS.includes(tab) ? tab : 'dialogues';
  container.innerHTML = `
    <div class="tabs practice-tabs" role="tablist" aria-label="Practice">
      ${PRACTICE_TABS.map((t) => `<button class="tab-btn ${t === active ? 'active' : ''}" role="tab" aria-selected="${t === active}" data-ptab="${t}">${esc(LABELS[t])}</button>`).join('')}
    </div>
    <div id="practice-body"></div>`;
  container.querySelectorAll('[data-ptab]').forEach((b) => {
    b.onclick = () => ctx.navigate(b.dataset.ptab); // #/dialogues, #/speaking, #/roleplay keep deep links working
  });
  RENDERERS[active](container.querySelector('#practice-body'), ctx);
}

export function cleanupPractice() { cleanupSpeaking(); }
