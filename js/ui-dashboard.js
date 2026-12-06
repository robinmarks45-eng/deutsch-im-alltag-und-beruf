import { esc, todayKey, saveProgress, exportProgressJSON, validateAndImportProgress, defaultProgress } from './store.js';
import { summarizeVocabStates, computeCardStatus } from './srs.js';

const ROUTINE_STEPS = [
  { id: 'r1', label: 'Due production reviews (~6 min)', desc: 'Clear due cards using Meaning→DE or Cloze.' },
  { id: 'r2', label: 'Study 3–5 new chunks (~4 min)', desc: 'Read collocations, register, and common mistakes aloud.' },
  { id: 'r3', label: 'One dialogue or speaking drill (~5 min)', desc: 'Use "Say It Yourself" or a 60-second prompt.' },
  { id: 'r4', label: 'Weak-word repair (~3 min)', desc: 'Re-practice any weak items via dictation or sentence building.' }
];

export function renderDashboard(container, ctx) {
  const { allVocab, progress, navigate, openVocabDetail, toast, refresh } = ctx;
  const { counts, weakItems, dueItems } = summarizeVocabStates(allVocab, progress);
  const today = todayKey();
  const todayRec = progress.dailyLog[today] || { reviews: 0, routine: {} };
  const target = progress.settings.dailyTarget || 15;
  const pctToday = Math.min(100, Math.round((todayRec.reviews / target) * 100));

  const cefrLevels = ['B1', 'B2', 'C1'];
  const domains = [
    { key: 'everyday', label: 'Everyday Life' },
    { key: 'work', label: 'Workplace & Team' },
    { key: 'medical', label: 'Surgical Nursing' }
  ];

  const progressStats = (filterFn) => {
    const subset = allVocab.filter(filterFn);
    const active = subset.filter(v => {
      const st = computeCardStatus(progress, v.id);
      return st === 'mastered' || st === 'learning' || st === 'due';
    }).length;
    const mastered = subset.filter(v => computeCardStatus(progress, v.id) === 'mastered').length;
    return { total: subset.length, active, mastered };
  };

  // Build per-topic stats grouped by domain
  const topicGroups = domains.map(d => {
    const topics = Array.from(new Set(allVocab.filter(v => v.domain === d.key).map(v => v.topic))).sort();
    return {
      domainLabel: d.label,
      items: topics.map(t => ({ topic: t, ...progressStats(v => v.domain === d.key && v.topic === t) }))
    };
  });

  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Dashboard</h2>
        <p class="muted small" style="margin:0.15rem 0 0;">Active recall first — a word counts as <strong>mastered</strong> only after 3+ spaced-day production reviews.</p>
      </div>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
        <button class="btn btn-primary" id="dash-start-due">Start Reviews (${dueItems.length} due)</button>
        <button class="btn" id="dash-start-new">Learn New (${counts.new})</button>
      </div>
    </div>

    <div class="grid-4" style="margin-bottom:1rem;">
      <div class="stat-card">
        <div class="stat-label">Today's Activity</div>
        <div class="stat-val accent">${todayRec.reviews} / ${target}</div>
        <div class="progress-bar" style="margin-top:0.4rem;"><div class="progress-fill" style="width:${pctToday}%"></div></div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Due / Weak</div>
        <div class="stat-val">${counts.due} / <span style="color:var(--warn)">${counts.weak}</span></div>
        <div class="small muted">Ready for active recall</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Mastered (Active)</div>
        <div class="stat-val" style="color:var(--ok)">${counts.mastered}</div>
        <div class="small muted">of ${allVocab.length} total entries</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Study Streak</div>
        <div class="stat-val">${progress.streak.current || 0} d</div>
        <div class="small muted">Consistent daily practice</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h3>Suggested 15–20 Minute Routine</h3>
        <div>
          ${ROUTINE_STEPS.map(s => `
            <label class="checklist-item">
              <input type="checkbox" class="routine-cb" data-step="${s.id}" ${todayRec.routine?.[s.id] ? 'checked' : ''} />
              <div>
                <strong>${esc(s.label)}</strong>
                <div class="small muted">${esc(s.desc)}</div>
              </div>
            </label>
          `).join('')}
        </div>
      </div>

      <div class="card">
        <h3>Words by State</h3>
        <div class="badge-row" style="margin-bottom:0.85rem;">
          <span class="badge">New: ${counts.new}</span>
          <span class="badge badge-cefr">Learning: ${counts.learning}</span>
          <span class="badge badge-warn">Due: ${counts.due}</span>
          <span class="badge badge-danger">Weak: ${counts.weak}</span>
          <span class="badge badge-ok">Mastered: ${counts.mastered}</span>
        </div>
        <h4 style="margin:0.8rem 0 0.45rem;font-size:0.9rem;">Weak Words Needing Attention</h4>
        ${weakItems.length === 0
          ? `<p class="small muted">No weak words right now. Any missed card during training will appear here.</p>`
          : `<div style="display:flex;flex-direction:column;gap:0.4rem;">
              ${weakItems.slice(0, 6).map(w => `
                <button class="btn btn-ghost" data-open-id="${esc(w.id)}" style="text-align:left;display:flex;justify-content:space-between;">
                  <span><strong>${esc(w.article ? w.article + ' ' : '')}${esc(w.de)}</strong> — ${esc(w.meaning_en)}</span>
                  <span class="badge badge-danger">${esc(w.cefr)}</span>
                </button>
              `).join('')}
            </div>`
        }
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h3>Progress by CEFR Level</h3>
        ${cefrLevels.map(lvl => {
          const st = progressStats(v => v.cefr === lvl);
          const pct = st.total ? Math.round((st.mastered / st.total) * 100) : 0;
          return `
            <div class="progress-row">
              <div class="progress-meta"><span><strong>${lvl}</strong> (${st.total} entries)</span><span>${st.mastered} mastered · ${st.active} active</span></div>
              <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="card">
        <h3>Progress by Domain</h3>
        ${domains.map(d => {
          const st = progressStats(v => v.domain === d.key);
          const pct = st.total ? Math.round((st.mastered / st.total) * 100) : 0;
          return `
            <div class="progress-row">
              <div class="progress-meta"><span><strong>${esc(d.label)}</strong> (${st.total})</span><span>${st.mastered} mastered · ${st.active} active</span></div>
              <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
            </div>
          `;
        }).join('')}
      </div>
    </div>

    <div class="card">
      <details>
        <summary style="cursor:pointer;font-weight:700;font-size:0.98rem;">Progress by Topic (click to expand)</summary>
        <div class="grid-3" style="margin-top:0.85rem;">
          ${topicGroups.map(g => `
            <div>
              <div class="stat-label" style="margin-bottom:0.45rem;">${esc(g.domainLabel)}</div>
              ${g.items.map(t => {
                const pct = t.total ? Math.round((t.mastered / t.total) * 100) : 0;
                return `
                  <div class="progress-row">
                    <div class="progress-meta"><span>${esc(t.topic)}</span><span>${t.mastered}/${t.total}</span></div>
                    <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
                  </div>
                `;
              }).join('')}
            </div>
          `).join('')}
        </div>
      </details>
    </div>

    <div class="card">
      <h3>Settings, Backup &amp; Sync (Local-Only Storage)</h3>
      <div class="filters-bar" style="align-items:center;">
        <label class="small" for="inp-daily-target"><strong>Daily target:</strong></label>
        <input id="inp-daily-target" type="number" min="5" max="100" value="${target}" style="width:82px;" />
        <button class="btn btn-sm" id="btn-save-target">Save Target</button>
        <span style="flex:1"></span>
        <button class="btn btn-sm" id="btn-export-json">Export Progress (.json)</button>
        <label class="btn btn-sm" style="cursor:pointer;">
          Import Progress (.json)
          <input id="inp-import-json" type="file" accept="application/json" style="display:none;" />
        </label>
        <button class="btn btn-sm btn-danger" id="btn-reset-progress">Reset Progress</button>
      </div>
      <p class="small muted" style="margin:0.35rem 0 0;">All progress, personal notes, and custom words stay in your browser's localStorage. Export a JSON backup regularly when switching devices.</p>
    </div>
  `;

  container.querySelector('#dash-start-due').onclick = () => navigate('train', { scope: dueItems.length ? 'due' : 'all', mode: 'recall' });
  container.querySelector('#dash-start-new').onclick = () => navigate('train', { scope: 'new', mode: 'flashcard' });

  container.querySelectorAll('.routine-cb').forEach(cb => {
    cb.onchange = () => {
      if (!progress.dailyLog[today]) progress.dailyLog[today] = { reviews: 0, routine: {} };
      progress.dailyLog[today].routine[cb.dataset.step] = cb.checked;
      saveProgress(progress);
    };
  });

  container.querySelectorAll('[data-open-id]').forEach(btn => {
    btn.onclick = () => openVocabDetail(btn.dataset.openId);
  });

  container.querySelector('#btn-save-target').onclick = () => {
    const val = Math.max(5, Math.min(100, Number(container.querySelector('#inp-daily-target').value) || 15));
    progress.settings.dailyTarget = val;
    saveProgress(progress);
    toast(`Daily target updated to ${val}`);
    refresh();
  };

  container.querySelector('#btn-export-json').onclick = () => {
    exportProgressJSON(progress);
    toast('Progress backup downloaded (API key excluded).');
  };

  container.querySelector('#inp-import-json').onchange = (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const useMerge = confirm('Click OK to MERGE with existing progress.\nClick Cancel to choose Replace or abort.');
        let mode = 'merge';
        if (!useMerge) {
          if (!confirm('Click OK to REPLACE all existing progress with this backup, or Cancel to abort.')) return;
          mode = 'replace';
        }
        const updated = validateAndImportProgress(reader.result, progress, mode);
        Object.assign(progress, updated);
        toast(`Progress imported (${mode} mode).`);
        refresh();
      } catch (err) {
        toast(`Import failed: ${err.message}`);
      } finally {
        ev.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  container.querySelector('#btn-reset-progress').onclick = () => {
    if (!confirm('Reset all SRS progress, streak, and notes? Custom words will also be cleared unless you exported a backup.')) return;
    const fresh = defaultProgress();
    fresh.settings.theme = progress.settings.theme;
    fresh.settings.showBurmese = progress.settings.showBurmese;
    fresh.settings.aiConfig = progress.settings.aiConfig;
    Object.assign(progress, fresh);
    saveProgress(progress);
    toast('Progress reset.');
    refresh();
  };
}
