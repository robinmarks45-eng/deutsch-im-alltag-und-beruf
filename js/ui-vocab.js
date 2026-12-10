import { esc, saveProgress } from './store.js';
import { computeCardStatus } from './srs.js';
import { speakGerman } from './speech.js';
import { headwordHtml, formsLineHtml, essentialForms } from './text.js';
import { REPORT_FIELDS, saveReport, removeReport } from './reports.js';
import { makeQuery, rankEntry, warmSearch } from './search.js';

const filters = { q: '', type: 'all', cefr: 'all', domain: 'all', topic: 'all', book: 'all', register: 'all', status: 'all', tier: 'all', basis: 'all', sort: 'default' };

// Tier comes either from the frequency list or from the AI's judgement; say which, everywhere.
export function tierLabel(v) {
  const tier = v.tier || 'common';
  return v.tier_basis === 'frequency'
    ? { text: tier + ' · frequency', title: 'Tier set from the subtitle frequency list (rank ≈ ' + v.freq_rank + ')', cls: '' }
    : { text: tier + ' · AI estimate', title: 'Tier is the AI\'s judgement, not a measurement', cls: 'badge-est' };
}

const PAGE_SIZE = 80;
const DOMAIN_SHORT = { everyday: 'everyday', work: 'workplace', medical: 'nursing' };
const TYPE_CHIPS = [['all', 'All'], ['noun', 'Nouns'], ['verb', 'Verbs'], ['adj', 'Adjectives'], ['phrase', 'Phrases']];
const BOOK_NAMES = { fokus: 'Fokus Deutsch Pflege', mib: 'Menschen im Beruf Pflege B1/B2', linie1: 'Linie 1 Pflege', fwt: 'Im Beruf NEU Fachwortschatztrainer Pflege', kik: 'Kommunikation im Krankenhaus', b1b2: 'Deutsch B1/B2 in der Pflege', mibpf: 'Menschen im Beruf Pflege (A2 / Kursbuch)', mibmed: 'Menschen im Beruf Medizin', tel: 'Menschen im Beruf Telefontraining', alten: 'Deutsch für die Altenpflege', dik: 'Deutsch im Krankenhaus NEU', train: 'Trainingseinheiten Deutsch Pflege B1–B2' };
let filtersOpen = false;
const ADV_KEYS = ['domain', 'cefr', 'topic', 'book', 'register', 'status', 'tier', 'basis'];
const activeAdv = () => ADV_KEYS.filter((k) => filters[k] !== 'all').length + (filters.sort !== 'default' ? 1 : 0);
let visibleLimit = PAGE_SIZE;
let warmed = null;
function warmSearchOnce(list) { if (warmed !== list.length) { warmed = list.length; warmSearch(list); } }

export function getFilteredVocab(allVocab, progress, f = filters) {
  const q = makeQuery(f.q);
  const needStatus = f.status === 'weak' || f.status === 'mastered';
  const rank = new Map();
  const out = allVocab.filter(v => {
    // Cheap field checks first; the search runs over every entry in the app, not only the open set.
    if (f.type !== 'all' && v.type !== f.type) return false;
    if (f.cefr !== 'all' && v.cefr !== f.cefr) return false;
    if (f.domain !== 'all' && v.domain !== f.domain) return false;
    if (f.topic !== 'all' && v.topic !== f.topic) return false;
    if (f.book === 'any' && !(v.textbooks || []).length) return false;
    if (f.book !== 'all' && f.book !== 'any' && !(v.textbooks || []).includes(f.book)) return false;
    if (f.register !== 'all' && v.register !== f.register) return false;
    if (f.tier !== 'all' && (v.tier || 'common') !== f.tier) return false;
    if (f.basis !== 'all' && (v.tier_basis || 'ai_estimate') !== f.basis) return false;
    if (f.status === 'fav' && !progress.favorites.includes(v.id)) return false;
    if (f.status === 'doubt' && !(v.check && !progress.reviewedLocal[v.id])) return false;
    if (f.status === 'reported' && !(progress.reports && progress.reports[v.id])) return false;
    if (f.status === 'custom' && !String(v.id).startsWith('custom-')) return false;
    if (needStatus) {
      const st = computeCardStatus(progress, v.id);
      if (f.status === 'weak' && st !== 'weak') return false;
      if (f.status === 'mastered' && st !== 'mastered') return false;
    }
    if (q) {
      const r = rankEntry(v, q);
      if (r < 0) return false;
      rank.set(v, r);
    }
    return true;
  });
  if (f.sort === 'freq') out.sort((a, b) => (a.study_order ?? 99999) - (b.study_order ?? 99999));
  else if (f.sort === 'az') out.sort((a, b) => String(a.de).localeCompare(String(b.de), 'de'));
  else if (q) {
    // Best match first: headword, then word forms, meanings, compounds, topics, and examples last.
    out.sort((a, b) => (rank.get(a) - rank.get(b)) ||
      ((a.study_order ?? 99999) - (b.study_order ?? 99999)) ||
      (String(a.de).length - String(b.de).length));
  }
  return out;
}

function renderVocabCards(container, ctx) {
  const { allVocab, progress, openVocabDetail } = ctx;
  const filtered = getFilteredVocab(allVocab, progress);
  const shown = filtered.slice(0, visibleLimit);

  const countEl = container.querySelector('#vocab-count');
  if (countEl) {
    countEl.innerHTML = filtered.length > shown.length
      ? `Showing <strong>${shown.length}</strong> of <strong>${filtered.length}</strong> matching entries (${allVocab.length} total).`
      : `Showing <strong>${filtered.length}</strong> of ${allVocab.length} chunks &amp; entries.`;
  }

  const listEl = container.querySelector('#vocab-list-root');
  if (!listEl) return;

  listEl.innerHTML = filtered.length === 0
    ? `<div class="card">No entries match your current filter. Try clearing search or filters.</div>`
    : shown.map(v => {
        const st = computeCardStatus(progress, v.id);
        const isFav = progress.favorites.includes(v.id);
        const headDe = v.type === 'noun' && v.article ? `${v.article} ${v.de}` : v.de;
        return `
          <article class="vocab-item" data-id="${esc(v.id)}">
            <div class="vocab-head">
              <div>
                <div class="vocab-de">${headwordHtml(v)}</div>
                ${formsLineHtml(v)}
                <div class="vocab-en">${esc(v.meaning_en)}</div>
                <div class="vocab-my my-text">${esc(v.meaning_my || '')}</div>
              </div>
              <div style="display:flex;gap:0.3rem;align-items:center;">
                <button class="btn btn-sm btn-ghost speak-btn" data-speak="${esc(headDe)}" title="Pronounce German">🔊</button>
                <button class="btn btn-sm btn-ghost fav-btn" data-fav="${esc(v.id)}" title="Favourite">${isFav ? '★' : '☆'}</button>
              </div>
            </div>
            <div class="badge-row">
              <span class="badge badge-cefr">${esc(v.cefr)}</span>
              <span class="badge">${esc(DOMAIN_SHORT[v.domain] || v.domain)}</span>
              ${v.tier === 'core' ? '<span class="badge" title="Needed often (core tier)">core</span>' : ''}
              ${st !== 'new' ? `<span class="badge ${st==='mastered'?'badge-ok':st==='weak'?'badge-danger':''}">${esc(st)}</span>` : ''}
              ${v.check && !progress.reviewedLocal[v.id] ? '<span class="badge badge-warn" title="A specific doubt is noted on this entry">check</span>' : ''}
              ${progress.reports && progress.reports[v.id] ? '<span class="badge badge-danger" title="You reported a mistake here">reported</span>' : ''}
            </div>
          </article>
        `;
      }).join('') + (filtered.length > shown.length
        ? `<div style="grid-column:1/-1;text-align:center;margin:0.75rem 0;">
             <button class="btn btn-primary" id="btn-load-more">Load ${Math.min(PAGE_SIZE, filtered.length - shown.length)} more (${filtered.length - shown.length} remaining)</button>
           </div>`
        : '');

  const moreBtn = listEl.querySelector('#btn-load-more');
  if (moreBtn) {
    moreBtn.onclick = () => {
      visibleLimit += PAGE_SIZE;
      renderVocabCards(container, ctx);
    };
  }

  listEl.querySelectorAll('.vocab-item').forEach(el => {
    el.onclick = (e) => {
      if (e.target.closest('.speak-btn') || e.target.closest('.fav-btn')) return;
      openVocabDetail(el.dataset.id, filtered.map(v => v.id)); // Back / Next walk the filtered list
    };
  });
  listEl.querySelectorAll('.speak-btn').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      speakGerman(btn.dataset.speak, progress.settings.ttsRate);
    };
  });
  listEl.querySelectorAll('.fav-btn').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const id = btn.dataset.fav;
      const idx = progress.favorites.indexOf(id);
      if (idx >= 0) progress.favorites.splice(idx, 1);
      else progress.favorites.push(id);
      saveProgress(progress);
      renderVocabCards(container, ctx);
    };
  });
}

export function renderVocab(container, ctx) {
  const { allVocab, openAddCustomModal } = ctx;
  const DOMAIN_LABEL = { everyday: 'Everyday', work: 'Workplace', medical: 'Surgical Nursing' };
  // Topic list follows the Domain filter and shows how many entries each topic has.
  const topicOptionsHtml = () => {
    const counts = new Map();
    allVocab.forEach(v => {
      if (filters.domain !== 'all' && v.domain !== filters.domain) return;
      const k = v.domain + '\u0000' + v.topic;
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    const groups = {};
    counts.forEach((n, k) => { const [d, t] = k.split('\u0000'); (groups[d] = groups[d] || new Map()).set(t, (groups[d].get(t) || 0) + n); });
    const opt = (t, n) => `<option value="${esc(t)}" ${filters.topic===t?'selected':''}>${esc(t)} (${n})</option>`;
    return '<option value="all">All Topics</option>' + ['everyday', 'work', 'medical'].filter(d => groups[d]).map(d =>
      `<optgroup label="${DOMAIN_LABEL[d]}">${[...groups[d].entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([t, n]) => opt(t, n)).join('')}</optgroup>`).join('');
  };
  visibleLimit = PAGE_SIZE;

  const updateCount = () => { const el = container.querySelector('#f-count'); if (el) el.textContent = activeAdv() ? `${activeAdv()} active` : ''; };
  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2>All Words</h2>
        <p id="vocab-count" class="muted small" style="margin:0.15rem 0 0;"></p>
      </div>
      <button class="btn btn-sm" id="btn-add-custom">+ My own word</button>
    </div>

    <input type="search" id="f-q" class="search-full" placeholder="Search German, English, Burmese…" value="${esc(filters.q)}" />
    <div class="chip-row" role="group" aria-label="Word type">
      ${TYPE_CHIPS.map(([k, l]) => `<button class="seg-chip ${filters.type === k ? 'active' : ''}" data-type="${k}" aria-pressed="${filters.type === k}">${l}</button>`).join('')}
    </div>
    <details class="filter-panel" id="f-panel" ${filtersOpen ? 'open' : ''}>
      <summary>More filters &amp; sort <span class="filter-count" id="f-count">${activeAdv() ? `${activeAdv()} active` : ''}</span></summary>
    <div class="filters-grid">
      <select id="f-domain" aria-label="Domain">
        <option value="all" ${filters.domain==='all'?'selected':''}>All Domains</option>
        <option value="everyday" ${filters.domain==='everyday'?'selected':''}>Everyday</option>
        <option value="work" ${filters.domain==='work'?'selected':''}>Workplace</option>
        <option value="medical" ${filters.domain==='medical'?'selected':''}>Nursing</option>
      </select>
      <select id="f-cefr" aria-label="Level">
        <option value="all" ${filters.cefr==='all'?'selected':''}>All CEFR</option>
        <option value="B1" ${filters.cefr==='B1'?'selected':''}>B1</option>
        <option value="B2" ${filters.cefr==='B2'?'selected':''}>B2</option>
        <option value="C1" ${filters.cefr==='C1'?'selected':''}>C1</option>
      </select>
      <select id="f-topic" aria-label="Topic">${topicOptionsHtml()}</select>
      <select id="f-book" aria-label="Textbook">
        <option value="all" ${filters.book==='all'?'selected':''}>All words (any source)</option>
        <option value="any" ${filters.book==='any'?'selected':''}>📘 In any nursing textbook</option>
        ${Object.entries(BOOK_NAMES).map(([k, n]) => `<option value="${k}" ${filters.book===k?'selected':''}>📘 ${esc(n)}</option>`).join('')}
      </select>
      <select id="f-register" aria-label="Register">
        <option value="all">All Registers</option>
        <option value="formal" ${filters.register==='formal'?'selected':''}>Formal</option>
        <option value="neutral" ${filters.register==='neutral'?'selected':''}>Neutral</option>
        <option value="informal" ${filters.register==='informal'?'selected':''}>Informal</option>
      </select>
      <select id="f-status" aria-label="Status">
        <option value="all" ${filters.status==='all'?'selected':''}>All Status</option>
        <option value="fav" ${filters.status==='fav'?'selected':''}>Favourites</option>
        <option value="weak" ${filters.status==='weak'?'selected':''}>Weak</option>
        <option value="mastered" ${filters.status==='mastered'?'selected':''}>Mastered</option>
        <option value="doubt" ${filters.status==='doubt'?'selected':''}>With a noted doubt (check)</option>
        <option value="reported" ${filters.status==='reported'?'selected':''}>Reported by me</option>
        <option value="custom" ${filters.status==='custom'?'selected':''}>My Custom Entries</option>
      </select>
      <select id="f-tier" aria-label="Usefulness">
        <option value="all">All usefulness</option>
        <option value="core" ${filters.tier==='core'?'selected':''}>Core (needed often)</option>
        <option value="common" ${filters.tier==='common'?'selected':''}>Common</option>
        <option value="specialist" ${filters.tier==='specialist'?'selected':''}>Specialist</option>
      </select>
      <select id="f-basis" aria-label="Where the tier comes from">
        <option value="all">Tier: any basis</option>
        <option value="frequency" ${filters.basis==='frequency'?'selected':''}>Tier from frequency list</option>
        <option value="ai_estimate" ${filters.basis==='ai_estimate'?'selected':''}>Tier is an AI estimate</option>
      </select>
      <select id="f-sort" aria-label="Sort">
        <option value="default" ${filters.sort==='default'?'selected':''}>Sort: best match (topic order without search)</option>
        <option value="freq" ${filters.sort==='freq'?'selected':''}>Sort: most useful first</option>
        <option value="az" ${filters.sort==='az'?'selected':''}>Sort: A–Z</option>
      </select>
      <button class="btn btn-sm btn-ghost" id="f-reset">Clear filters</button>
    </div>
    </details>

    <div id="vocab-list-root" class="vocab-list"></div>
  `;

  warmSearchOnce(ctx.allVocab);
  // Update only the cards grid so search input keeps focus on every keystroke!
  let searchTimer = null;
  const bind = (sel, key) => {
    const el = container.querySelector(sel);
    // Text input: debounce typing so 6,000+ entries stay instant on mobile.
    const handler = () => {
      filters[key] = el.value;
      visibleLimit = PAGE_SIZE;
      updateCount();
      renderVocabCards(container, ctx);
    };
    if (el.tagName === 'INPUT') {
      el.oninput = () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(handler, 140);
      };
    } else {
      el.onchange = handler;
    }
  };
  bind('#f-q', 'q');
  bind('#f-domain', 'domain');
  const domSel = container.querySelector('#f-domain');
  if (domSel) {
    const prev = domSel.onchange;
    domSel.onchange = (ev) => {
      filters.domain = domSel.value;
      const topicSel = container.querySelector('#f-topic');
      topicSel.innerHTML = topicOptionsHtml();
      if (!Array.from(topicSel.options).some(o => o.value === filters.topic)) filters.topic = 'all';
      topicSel.value = filters.topic;
      prev(ev);
    };
  }
  bind('#f-cefr', 'cefr');
  bind('#f-topic', 'topic');
  bind('#f-book', 'book');
  bind('#f-register', 'register');
  bind('#f-status', 'status');
  bind('#f-tier', 'tier');
  bind('#f-basis', 'basis');
  bind('#f-sort', 'sort');

  container.querySelector('#btn-add-custom').onclick = openAddCustomModal;
  container.querySelector('#f-panel').ontoggle = (e) => { filtersOpen = e.target.open; };
  container.querySelectorAll('[data-type]').forEach((b) => {
    b.onclick = () => {
      filters.type = b.dataset.type;
      visibleLimit = PAGE_SIZE;
      container.querySelectorAll('[data-type]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      renderVocabCards(container, ctx);
    };
  });
  container.querySelector('#f-reset').onclick = () => {
    ADV_KEYS.forEach((k) => { filters[k] = 'all'; });
    filters.sort = 'default';
    renderVocab(container, ctx);
  };
  renderVocabCards(container, ctx);
}

export function buildVocabDetailModal(item, ctx) {
  const { progress, closeModal, navigate, toast, refresh } = ctx;
  const navIds = Array.isArray(ctx.navIds) ? ctx.navIds : null;
  const navPos = navIds ? navIds.indexOf(item.id) : -1;
  let isFav = progress.favorites.includes(item.id);
  const isCustom = String(item.id).startsWith('custom-');
  const st = computeCardStatus(progress, item.id);
  const headDe = item.type === 'noun' && item.article ? `${item.article} ${item.de}` : item.de;
  const noteVal = progress.notes[item.id] || '';
  const rep = (progress.reports && progress.reports[item.id]) || null;
  const forms = essentialForms(item);

  // The forms (plural, Präteritum, Perfekt, comparison) are shown as tap-to-hear chips under the headword;
  // this box keeps the rest of the grammar.
  let grammarHtml = '';
  if (item.type === 'noun') {
    grammarHtml = item.article ? `<strong>Gender:</strong> ${esc(item.article)} (${{ der: 'masculine', die: 'feminine', das: 'neuter' }[item.article] || 'see note'})` : '';
  } else if (item.type === 'verb') {
    grammarHtml = `<strong>Verb:</strong> ${item.separable ? 'separable' : 'inseparable'}${item.reflexive ? ' · reflexive' : ''} · Perfekt with <em>${esc(item.auxiliary || 'haben')}</em>${item.valency ? `<br/><strong>Valency:</strong> ${esc(item.valency)}` : ''}`;
  } else if (item.type === 'adj') {
    grammarHtml = item.opposite && !/^[—–-]/.test(item.opposite) ? `<strong>Opposite:</strong> ${esc(item.opposite)}` : '';
  } else if (item.type === 'phrase') {
    grammarHtml = `<strong>Function:</strong> ${esc(item.function)}${(item.alternatives || []).length ? `<br/><strong>Alternatives:</strong> ${(item.alternatives || []).map(esc).join(' / ')}` : ''}`;
  }

  const wrap = document.createElement('div');
  wrap.className = 'modal-card';
  wrap.innerHTML = `
    <div class="modal-head">
      <div class="modal-head-main">
        <div class="badge-row" style="margin:0 0 0.35rem;">
          <span class="badge badge-cefr">${esc(item.cefr)}</span>
          <span class="badge">${esc(item.domain)} · ${esc(item.topic)}</span>
          <span class="badge">${esc(item.register)}</span>
          ${(() => { const t = tierLabel(item); return `<span class="badge ${t.cls}" title="${esc(t.title)}">${esc(t.text)}</span>`; })()}
          <span class="badge">${esc(st)}</span>
        </div>
      </div>
      <button class="btn btn-sm modal-close" id="det-close" aria-label="Close">✕</button>
    </div>
    <h2 class="det-title">${headwordHtml(item)}</h2>
    ${forms.length ? `<div class="forms-chips">${forms.map((f) => f.speak
      ? `<button class="form-chip" data-text="${esc(f.text)}" title="Pronounce"><span class="forms-lbl">${esc(f.label)}</span> ${esc(f.text)} <span aria-hidden="true">🔊</span></button>`
      : `<span class="form-chip static"><span class="forms-lbl">${esc(f.label)}</span> ${esc(f.text)}</span>`).join('')}</div>` : ''}
    <div class="det-meaning">${esc(item.meaning_en)}</div>
    <div class="my-text det-my">${esc(item.meaning_my || '')}</div>
    <div class="det-actions">
      <button class="btn btn-sm" id="det-speak">🔊 Normal</button>
      <button class="btn btn-sm" id="det-speak-slow">🐢 Slow</button>
      <button class="btn btn-sm" id="det-fav">${isFav ? '★ Saved' : '☆ Save'}</button>
    </div>

    ${grammarHtml ? `<div class="callout">${grammarHtml}</div>` : ''}

    <h3 style="margin:0.85rem 0 0.4rem;font-size:0.95rem;">Collocations &amp; Chunks</h3>
    <ul style="margin:0;padding-left:1.15rem;">
      ${(item.collocations || []).map(c => `
        <li style="margin-bottom:0.35rem;">
          <strong>${esc(c.phrase)}</strong>
          <button class="btn btn-sm btn-ghost det-col-speak" data-text="${esc(c.phrase)}" style="padding:0.1rem 0.35rem;">🔊</button>
          <div class="small muted">${esc(c.note || '')}</div>
        </li>
      `).join('')}
    </ul>

    <h3 style="margin:0.9rem 0 0.35rem;font-size:0.95rem;">Example in Context</h3>
    <div class="dlg-line">
      <div class="dlg-head">
        <strong>${esc(item.example_de)}</strong>
        <button class="btn btn-sm btn-ghost" id="det-ex-speak">🔊</button>
      </div>
      <div class="small">${esc(item.example_en)}</div>
      <div class="small muted my-text">${esc(item.example_my || '')}</div>
    </div>

    ${item.mini_dialogue && item.mini_dialogue.length ? `
      <h3 style="margin:0.9rem 0 0.35rem;font-size:0.95rem;">Short Real Exchange</h3>
      ${item.mini_dialogue.map(m => `
        <div class="dlg-line">
          <div class="dlg-speaker">${esc(m.speaker)}</div>
          <div>${esc(m.de)}</div>
          <div class="small muted">${esc(m.en)}</div>
        </div>
      `).join('')}
    ` : ''}

    ${(item.more_examples || []).length ? `
      <h4 style="margin:0.8rem 0 0.35rem;font-size:0.92rem;">More examples</h4>
      ${item.more_examples.map(x => `
        <div class="dlg-line">
          <div style="display:flex;justify-content:space-between;gap:0.5rem;"><div>${esc(x.de)}</div>
          <button class="btn btn-sm btn-ghost det-col-speak" data-text="${esc(x.de)}" title="Pronounce German">🔊</button></div>
          <div class="small muted">${esc(x.en || '')}</div>
          ${x.my ? `<div class="small muted my-text">${esc(x.my)}</div>` : ''}
        </div>`).join('')}` : ''}

    ${item.freq_rank ? `<p class="small muted" style="margin:0.5rem 0 0;">Frequency: rank ≈ ${esc(item.freq_rank)} in a German film-subtitle word list (spoken language). Rank 1 is the most frequent word. Forms of one word are counted separately, so the true rank is a bit better.</p>` : ''}
    ${(item.textbooks || []).length ? `<p class="small muted" style="margin:0.35rem 0 0;">📘 In nursing textbook word lists: ${item.textbooks.map((b) => BOOK_NAMES[b] || esc(b)).join(', ')}</p>` : ''}
    ${typeof item.zipf === 'number' ? `<p class="small muted" style="margin:0.35rem 0 0;">How common: ${'●'.repeat(Math.max(0, Math.min(5, Math.round(item.zipf - 1))))}${'○'.repeat(5 - Math.max(0, Math.min(5, Math.round(item.zipf - 1))))} (Zipf ${esc(item.zipf.toFixed(1))} in the <em>wordfreq</em> mix of German texts; 6 = very common, 3 = rare in general text${item.type === 'phrase' ? ', for a phrase its rarest word counts' : ''}; ward words are often rarer in general text than on the ward). Daily batches follow this order.</p>` : ''}
    <p class="small muted" style="margin:0.35rem 0 0;">${item.tier_basis === 'frequency'
      ? `Tier “${esc(item.tier)}” comes from that frequency rank (core ≤ 5,000, common ≤ 15,000, specialist above).`
      : `Tier “${esc(item.tier || 'common')}” is an AI estimate, not a measurement.${item.freq_rank ? ' For ward words the subtitle list is only allowed to raise a tier, never lower it.' : ''}`}</p>
    ${item.notes ? `<div class="callout"${item.notes_lang === 'de' ? ' lang="de"' : ''}><strong>${item.notes_lang === 'de' ? 'Hinweis (Deutsch):' : 'Usage note:'}</strong> ${esc(item.notes)}</div>` : ''}
    ${item.common_mistake ? `<div class="callout warn"${item.common_mistake_lang === 'de' ? ' lang="de"' : ''}><strong>${item.common_mistake_lang === 'de' ? 'Typischer Fehler:' : 'Common mistake:'}</strong> ${esc(item.common_mistake)}</div>` : ''}
    ${item.clinical_note ? `<p class="small muted callout-clinical">The note above contains clinical advice. It was drafted by AI and has not been checked; it is there for the language only. Your ward's procedures and the doctor's order always come first.</p>` : ''}

    ${item.check && !progress.reviewedLocal[item.id] ? `
      <div class="callout warn"><strong>Noted doubt:</strong> ${esc(item.check)}</div>` : ''}
    ${item.reviewed === false ? `
      <p class="small muted" style="display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;">
        <span>${progress.reviewedLocal[item.id] ? 'Marked by you as checked.' : esc(item.source_note || 'Not yet checked by a native speaker or dictionary.')}</span>
        <button class="btn btn-sm btn-ghost" id="det-checked">${progress.reviewedLocal[item.id] ? 'Undo “checked”' : 'Mark as checked by me'}</button>
      </p>` : `<p class="small muted">${esc(item.source_note || '')}</p>`}
    <p class="small muted" style="margin:0;">ID: ${esc(item.id)}</p>

    ${isCustom ? '' : `<details class="report-box" ${rep ? 'open' : ''}>
      <summary>${rep ? '⚑ Reported mistake (saved)' : '⚑ Report a mistake'} <span class="my-text small">· အမှားတွေ့ရင် ပြပါ</span></summary>
      <p class="small muted" style="margin:0.4rem 0;">What looks wrong? <span class="my-text">ဘယ်အပိုင်း မှားနေလဲ။</span></p>
      <div class="report-fields">${REPORT_FIELDS.map(([k, en, my]) => `<label class="report-field"><input type="checkbox" value="${k}" ${rep && rep.fields.includes(k) ? 'checked' : ''} /> <span>${esc(en)}<br /><span class="small muted my-text">${esc(my)}</span></span></label>`).join('')}</div>
      <div class="form-row"><label for="det-rep-fix">Better version (optional) <span class="my-text">· မှန်တဲ့ပုံစံ</span></label>
        <textarea id="det-rep-fix" rows="2" placeholder="e.g. the correct Burmese meaning">${esc(rep ? rep.fix : '')}</textarea></div>
      <div class="form-row"><label for="det-rep-note">Note (optional) <span class="my-text">· မှတ်ချက်</span></label>
        <textarea id="det-rep-note" rows="1" placeholder="Why, or where you heard it">${esc(rep ? rep.note : '')}</textarea></div>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
        <button class="btn btn-sm btn-primary" id="det-rep-save">${rep ? 'Update report' : 'Save report'}</button>
        ${rep ? '<button class="btn btn-sm btn-ghost" id="det-rep-del">Remove report</button>' : ''}
      </div>
      <p class="small muted" style="margin:0.4rem 0 0;">Reports stay on this phone until you send them from Settings → Reported mistakes.</p>
    </details>`}

    <div class="form-row" style="margin-top:0.8rem;">
      <label for="det-note">Personal Note (saved automatically to your browser)</label>
      <textarea id="det-note" rows="2" placeholder="Add your own ward phrase or memory cue…">${esc(noteVal)}</textarea>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-top:0.8rem;">
      ${isCustom ? `<button class="btn btn-sm btn-danger" id="det-delete">Delete Custom Entry</button>` : `<span></span>`}
      <button class="btn btn-primary" id="det-practice">Practice This Entry</button>
    </div>

    ${navPos >= 0 ? `
      <div class="modal-nav">
        <button class="btn" id="det-prev" ${navPos === 0 ? 'disabled' : ''}>← Back</button>
        <span class="small muted">${navPos + 1} / ${navIds.length}</span>
        <button class="btn" id="det-next" ${navPos === navIds.length - 1 ? 'disabled' : ''}>Next →</button>
      </div>` : ''}
  `;

  if (navPos >= 0) {
    const step = (n) => { if (n >= 0 && n < navIds.length) ctx.openVocabDetail(navIds[n], navIds); };
    wrap._prev = () => step(navPos - 1);
    wrap._next = () => step(navPos + 1);
    wrap.querySelector('#det-prev').onclick = wrap._prev;
    wrap.querySelector('#det-next').onclick = wrap._next;
  }

  wrap.querySelector('#det-close').onclick = closeModal;
  wrap.querySelector('#det-speak').onclick = () => speakGerman(headDe, 1.0);
  wrap.querySelector('#det-speak-slow').onclick = () => speakGerman(headDe, 0.75);
  wrap.querySelector('#det-ex-speak').onclick = () => speakGerman(item.example_de, progress.settings.ttsRate);
  wrap.querySelectorAll('.form-chip[data-text]').forEach(b => {
    b.onclick = () => speakGerman(b.dataset.text, progress.settings.ttsRate);
  });
  wrap.querySelectorAll('.det-col-speak').forEach(b => {
    b.onclick = () => speakGerman(b.dataset.text, progress.settings.ttsRate);
  });

  const favBtn = wrap.querySelector('#det-fav');
  favBtn.onclick = () => {
    const idx = progress.favorites.indexOf(item.id);
    if (idx >= 0) { progress.favorites.splice(idx, 1); isFav = false; }
    else { progress.favorites.push(item.id); isFav = true; }
    saveProgress(progress);
    favBtn.textContent = isFav ? '★ Saved' : '☆ Save';
    toast(isFav ? 'Added to favourites' : 'Removed from favourites');
    refresh();
  };

  wrap.querySelector('#det-note').oninput = (e) => {
    progress.notes[item.id] = e.target.value;
    saveProgress(progress);
  };

  const delBtn = wrap.querySelector('#det-delete');
  if (delBtn) {
    delBtn.onclick = async () => {
      if (!(await ctx.confirmDialog('Delete this entry?', `“${esc(headDe)}” and its progress will be removed.`, 'Delete', true))) return;
      progress.customVocab = (progress.customVocab || []).filter(x => x.id !== item.id);
      delete progress.srs[item.id];
      delete progress.notes[item.id];
      progress.favorites = progress.favorites.filter(id => id !== item.id);
      saveProgress(progress);
      toast('Custom entry deleted.');
      closeModal();
      refresh();
    };
  }

  const chk = wrap.querySelector('#det-checked');
  if (chk) chk.onclick = () => {
    if (progress.reviewedLocal[item.id]) delete progress.reviewedLocal[item.id]; else progress.reviewedLocal[item.id] = true;
    saveProgress(progress);
    closeModal();
    ctx.openVocabDetail(item.id, ctx.navIds);
    refresh();
  };

  const repSave = wrap.querySelector('#det-rep-save');
  if (repSave) repSave.onclick = () => {
    const fields = [...wrap.querySelectorAll('.report-field input:checked')].map((x) => x.value);
    const saved = saveReport(progress, item.id, { fields, fix: wrap.querySelector('#det-rep-fix').value, note: wrap.querySelector('#det-rep-note').value });
    saveProgress(progress);
    toast(saved ? 'Report saved. Send it from Settings → Reported mistakes.' : 'Tick what is wrong, or write a better version.');
    if (saved) { ctx.openVocabDetail(item.id, ctx.navIds); refresh(); }
  };
  const repDel = wrap.querySelector('#det-rep-del');
  if (repDel) repDel.onclick = () => {
    removeReport(progress, item.id);
    saveProgress(progress);
    toast('Report removed.');
    ctx.openVocabDetail(item.id, ctx.navIds);
    refresh();
  };

  wrap.querySelector('#det-practice').onclick = () => {
    closeModal();
    navigate('train', { singleId: item.id, mode: 'mixed' });
  };

  return wrap;
}

export function buildAddCustomModal(ctx) {
  const { progress, closeModal, toast, refresh } = ctx;
  const wrap = document.createElement('div');
  wrap.className = 'modal-card';
  wrap.innerHTML = `
    <div class="modal-head">
      <h2 style="margin:0;">Add Custom Entry</h2>
      <button class="btn btn-sm" id="ac-close">✕</button>
    </div>
    <form id="ac-form">
      <div class="grid-2">
        <div class="form-row">
          <label>German word / chunk *</label>
          <input name="de" required placeholder="e.g. Rücksprache halten" />
        </div>
        <div class="form-row">
          <label>Type</label>
          <select name="type">
            <option value="phrase">Phrase / Expression</option>
            <option value="noun">Noun</option>
            <option value="verb">Verb</option>
            <option value="adj">Adjective</option>
          </select>
        </div>
      </div>
      <div class="grid-3">
        <div class="form-row">
          <label>Domain</label>
          <select name="domain">
            <option value="medical">Surgical Nursing</option>
            <option value="work">Workplace</option>
            <option value="everyday">Everyday</option>
          </select>
        </div>
        <div class="form-row">
          <label>CEFR</label>
          <select name="cefr"><option>B2</option><option>C1</option><option>B1</option></select>
        </div>
        <div class="form-row">
          <label>Register</label>
          <select name="register"><option>neutral</option><option>formal</option><option>informal</option></select>
        </div>
      </div>
      <div class="grid-2">
        <div class="form-row"><label>Topic *</label><input name="topic" required placeholder="e.g. Wounds & Dressings" /></div>
        <div class="form-row"><label>Article / Plural (if noun)</label><input name="article" placeholder="e.g. die / Wunden" /></div>
      </div>
      <div class="grid-2">
        <div class="form-row"><label>English meaning *</label><input name="meaning_en" required /></div>
        <div class="form-row"><label>Burmese meaning (optional)</label><input name="meaning_my" /></div>
      </div>
      <div class="form-row"><label>Example sentence (DE) *</label><input name="example_de" required /></div>
      <div class="form-row"><label>Example translation (EN)</label><input name="example_en" /></div>
      <div class="form-row"><label>Collocation / Chunk</label><input name="collocation" placeholder="e.g. mit dem Arzt Rücksprache halten" /></div>
      <div class="form-row"><label>Common mistake / Note</label><input name="notes" /></div>
      <div style="display:flex;justify-content:flex-end;gap:0.5rem;margin-top:0.8rem;">
        <button type="button" class="btn" id="ac-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Entry</button>
      </div>
    </form>
  `;
  wrap.querySelector('#ac-close').onclick = closeModal;
  wrap.querySelector('#ac-cancel').onclick = closeModal;
  wrap.querySelector('#ac-form').onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const type = fd.get('type');
    const artParts = String(fd.get('article') || '').split('/').map(s => s.trim());
    const entry = {
      id: `custom-${Date.now()}`,
      type,
      de: String(fd.get('de')).trim(),
      cefr: fd.get('cefr'),
      domain: fd.get('domain'),
      topic: String(fd.get('topic')).trim(),
      meaning_en: String(fd.get('meaning_en')).trim(),
      meaning_my: String(fd.get('meaning_my') || '').trim(),
      example_de: String(fd.get('example_de')).trim(),
      example_en: String(fd.get('example_en') || '').trim(),
      example_my: '',
      collocations: fd.get('collocation') ? [{ phrase: String(fd.get('collocation')).trim(), note: 'Custom chunk' }] : [{ phrase: String(fd.get('de')).trim(), note: 'Custom entry' }],
      register: fd.get('register'),
      notes: String(fd.get('notes') || '').trim(),
      common_mistake: '',
      reviewed: true,
      source_note: 'Your own entry'
    };
    if (type === 'noun') { entry.article = artParts[0] || ''; entry.plural = artParts[1] || ''; }
    if (type === 'verb') { entry.praeteritum = ''; entry.partizip2 = ''; entry.auxiliary = 'haben'; entry.separable = false; entry.reflexive = false; entry.valency = ''; }
    if (type === 'adj') { entry.comparative = ''; entry.superlative = ''; entry.opposite = ''; }
    if (type === 'phrase') { entry.function = 'Custom expression'; entry.alternatives = []; entry.mini_dialogue = []; }
    progress.customVocab.push(entry);
    saveProgress(progress);
    toast('Custom entry saved.');
    closeModal();
    refresh();
  };
  return wrap;
}
