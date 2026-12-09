import { esc, todayKey, saveProgress, currentStreak } from './store.js';
import { summarizeVocabStates, computeCardStatus, dailyCounts } from './srs.js';
import { resolveBatches, peekNext, todayBatches, setsOn, setWords } from './daily.js';
import { genusTodo } from './genus.js';
import { queueGenusRound } from './ui-genus.js';
import { dueForecast, activityDays } from './ward.js';

const ROUTINE_STEPS = [
  { id: 'r1', label: 'Today’s session (~8 min)', desc: 'Press “Start today’s session” above: due words first, then a few new ones.' },
  { id: 'r2', label: 'Study 3–5 new chunks (~4 min)', desc: 'Open an entry and read the collocations, register and common mistake aloud.' },
  { id: 'r3', label: 'One dialogue or speaking drill (~5 min)', desc: 'Use "Say It Yourself" or a 60-second prompt.' },
  { id: 'r4', label: 'Weak-word repair (~3 min)', desc: 'Re-practice any weak items via dictation or sentence building.' },
  { id: 'r5', label: 'One Der · Die · Das round (~3 min)', desc: 'Articles and plurals of your nouns. Ticks itself when you finish a round.', go: 'genus' }
];

export function renderDashboard(container, ctx) {
  const { allVocab, progress, navigate, openVocabDetail, toast, refresh } = ctx;
  const { counts, weakItems, dueItems } = summarizeVocabStates(allVocab, progress);
  const today = todayKey();
  const todayRec = progress.dailyLog[today] || { reviews: 0, newSeen: 0, routine: {} };
  const target = progress.settings.dailyTarget || 20;
  const newLimit = progress.settings.newPerDay ?? 8;
  const newDoneToday = todayRec.newSeen || 0;
  const dc = dailyCounts({ vocab: allVocab, progress, newLimit, newDoneToday });
  const sessionSize = dc.due + dc.weak + dc.newAvailable;
  const pctToday = Math.min(100, Math.round((todayRec.reviews / target) * 100));

  // Daily 30 status, so the main daily task is visible from Home too.
  const batches = resolveBatches(ctx.daily, allVocab, progress);
  const nextB = peekNext(progress, batches.length);
  const mineB = todayBatches(progress, today).filter((i) => batches[i]);
  let dailyHtml = '';
  const setsB = setsOn(progress, today);
  if (mineB.length === 0 && setsB.length === 0 && nextB.state === 'ready') {
    dailyHtml = `<div class="card daily-mini"><div><h3 style="margin:0;">Daily ${batches[nextB.index].words.length}</h3>
      <p class="small muted" style="margin:0.1rem 0 0;">Batch ${nextB.index + 1} of ${batches.length} is waiting.</p></div>
      <button class="btn btn-primary" id="dash-daily">Open Daily</button></div>`;
  } else if (mineB.length || setsB.length) {
    const w = [...mineB.flatMap((i) => batches[i].words), ...setsB.flatMap((st) => setWords(st, allVocab))];
    const done = w.filter((v) => computeCardStatus(progress, v.id) !== 'new').length;
    dailyHtml = `<div class="card daily-mini"><div style="flex:1;min-width:0;"><h3 style="margin:0;">Daily today · ${w.length} words</h3>
      <p class="small muted" style="margin:0.1rem 0 0.35rem;">${done} of ${w.length} practised in Train${nextB.state === 'ready' ? ' · you can add more any time' : ''}</p>
      <div class="progress-bar"><div class="progress-fill" style="width:${Math.round((done / Math.max(1, w.length)) * 100)}%"></div></div></div>
      <button class="btn ${done < w.length ? 'btn-primary' : ''}" id="dash-daily">${done < w.length ? 'Continue' : 'Open Daily'}</button></div>`;
  }

  // Der · Die · Das drill: what is waiting, and whether today's round is done.
  const gt = genusTodo(allVocab, progress, ctx.daily);
  const genusDone = !!todayRec.routine?.r5;
  const genusHtml = `<div class="card daily-mini"><div style="flex:1;min-width:0;"><h3 style="margin:0;">Der · Die · Das${genusDone ? ' ✓' : ''}</h3>
      <p class="small muted" style="margin:0.1rem 0 0;">${genusDone ? `Done today (${todayRec.genus || 0} nouns). Another round is welcome.` : 'Article and plural drill, about 3 minutes.'}${gt.mistakes ? ` · <strong>${gt.mistakes}</strong> to repair` : ''}${gt.fresh ? ` · ${gt.fresh} of your nouns not drilled yet` : ''}</p></div>
      <button class="btn ${genusDone ? '' : 'btn-primary'}" id="dash-genus">${genusDone ? 'Another round' : 'Start round'}</button></div>`;

  // Planning around shifts: words coming due in the next 7 days, and study days of the last 8 weeks.
  const fc = dueForecast(progress, 7);
  const fcMax = Math.max(1, ...fc);
  const dayName = (i) => (i === 0 ? 'Today' : i === 1 ? 'Tmrw' : new Date(Date.now() + i * 86400000).toLocaleDateString('en-GB', { weekday: 'short' }));
  const act = activityDays(progress, 8);
  const actDays = act.filter((d) => d.reviews > 0).length;
  const shade = (n) => (n === 0 ? 'var(--border)' : n < 10 ? 'color-mix(in srgb, var(--accent) 35%, transparent)' : n < 30 ? 'color-mix(in srgb, var(--accent) 65%, transparent)' : 'var(--accent)');
  const planHtml = `<div class="grid-2">
      <div class="card"><h3>Due in the next 7 days</h3>
        <div style="display:flex;align-items:flex-end;gap:0.4rem;height:90px;" role="img" aria-label="${fc.map((n, i) => `${dayName(i)} ${n}`).join(', ')}">
          ${fc.map((n, i) => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;">
            <span class="small">${n}</span><div style="width:100%;max-width:28px;height:${Math.round((n / fcMax) * 60)}px;min-height:2px;background:var(--accent);border-radius:3px;"></div>
            <span class="small muted">${dayName(i)}</span></div>`).join('')}
        </div>
        <p class="small muted" style="margin:0.5rem 0 0;">Words you have already practised, by the day they come back. Before a run of late shifts, do a few extra reviews to flatten a big day.</p></div>
      <div class="card"><h3>Last 8 weeks</h3>
        <div style="display:grid;grid-template-columns:repeat(8, 1fr);grid-auto-flow:column;grid-template-rows:repeat(7, 12px);gap:3px;max-width:220px;" role="img" aria-label="${actDays} study days in the last 8 weeks">
          ${act.map((d) => `<span title="${d.date}: ${d.reviews} reviews" style="background:${shade(d.reviews)};border-radius:2px;"></span>`).join('')}
        </div>
        <p class="small muted" style="margin:0.5rem 0 0;">${actDays} study day${actDays === 1 ? '' : 's'} · each column is a week, darker = more reviews. Days off between shifts are fine; regular short sessions matter more than long ones.</p></div>
    </div>`;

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
        <p class="muted small" style="margin:0.15rem 0 0;">A word counts as <strong>mastered</strong> only after you produced it correctly in 3+ reviews spread over several days.</p>
      </div>
    </div>

    <div class="card cta-card">
      <div>
        <h3 style="margin:0 0 0.2rem;">${sessionSize ? 'Today’s session' : 'Nothing is due right now'}</h3>
        <p class="small muted" style="margin:0;">${sessionSize
          ? `${dc.due + dc.weak} to review · ${dc.newAvailable} new word${dc.newAvailable === 1 ? '' : 's'} · each round has up to 20 cards (about ${Math.max(3, Math.round(Math.min(sessionSize, 20) * 0.6))} minutes)`
          : (dc.fresh ? 'You reached today’s new-word limit. You can still practise or add a few extra words.' : 'All words are scheduled. Practise freely below.')}</p>
      </div>
      <div class="cta-actions">
        <button class="btn btn-primary" id="dash-start-daily" ${sessionSize ? '' : 'disabled'}>Start today’s session</button>
        <button class="btn" id="dash-weak" ${counts.weak ? '' : 'disabled'}>Weak words (${counts.weak})</button>
        <button class="btn" id="dash-extra" ${dc.fresh > dc.newAvailable ? '' : 'disabled'}>+5 new words</button>
        <button class="btn" id="dash-practice">Free practice</button>
      </div>
    </div>

    ${dailyHtml}

    ${genusHtml}

    <p class="small muted" style="margin:-0.4rem 0 0.9rem;">Two ways in: <strong>Today’s session</strong> shows due words first and then at most ${newLimit} new words a day (Settings → new words per day). <strong>Daily 30</strong> is a word list you add yourself; its “Practise these words” trains the whole set at once, without that limit. Either way, words you practised come back here when they are due.</p>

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
        <div class="stat-val">${currentStreak(progress)} d</div>
        <div class="small muted">Consistent daily practice</div>
      </div>
    </div>

    ${planHtml}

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
                ${s.go ? `<button type="button" class="btn btn-sm btn-ghost routine-go" data-go="${s.go}" style="margin-top:0.25rem;padding-left:0;">Open →</button>` : ''}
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

  `;

  const on = (sel, fn) => { const el = container.querySelector(sel); if (el) el.onclick = fn; };
  on('#dash-start-daily', () => navigate('train', { scope: 'daily', mode: 'mixed', autostart: true }));
  on('#dash-weak', () => navigate('train', { scope: 'weak', mode: 'mixed', autostart: true }));
  on('#dash-extra', () => navigate('train', { scope: 'extra', mode: 'mixed', autostart: true }));
  on('#dash-practice', () => navigate('train', { scope: 'all', mode: 'mixed' }));
  on('#dash-daily', () => navigate('daily'));
  on('#dash-genus', () => { queueGenusRound(); navigate('genus'); });
  container.querySelectorAll('.routine-go').forEach((b) => { b.onclick = (e) => { e.preventDefault(); navigate(b.dataset.go); }; });

  container.querySelectorAll('.routine-cb').forEach(cb => {
    cb.onchange = () => {
      const rec = (progress.dailyLog[today] ||= { reviews: 0, newSeen: 0, routine: {} });
      rec.routine = rec.routine || {};
      rec.routine[cb.dataset.step] = cb.checked;
      saveProgress(progress);
    };
  });

  container.querySelectorAll('[data-open-id]').forEach(btn => {
    btn.onclick = () => openVocabDetail(btn.dataset.openId);
  });
}
