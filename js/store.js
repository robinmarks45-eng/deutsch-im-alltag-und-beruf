const STORAGE_KEY = 'dab_progress_v1';

export function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function defaultProgress() {
  return {
    schemaVersion: 1,
    settings: {
      theme: 'light',
      showBurmese: true,
      dailyTarget: 15,
      ttsRate: 0.95,
      aiConfig: {
        provider: 'openai', // 'openai' | 'gemini'
        endpoint: 'https://api.openai.com/v1/chat/completions',
        model: 'gpt-4o-mini',
        apiKey: ''
      }
    },
    srs: {},
    favorites: [],
    notes: {},
    customVocab: [],
    dailyLog: {},
    streak: { current: 0, lastActiveDate: null }
  };
}

export function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultProgress();
    const parsed = JSON.parse(raw);
    const def = defaultProgress();
    return {
      ...def,
      ...parsed,
      settings: {
        ...def.settings,
        ...(parsed.settings || {}),
        aiConfig: { ...def.settings.aiConfig, ...((parsed.settings && parsed.settings.aiConfig) || {}) }
      },
      srs: parsed.srs || {},
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      notes: parsed.notes || {},
      customVocab: Array.isArray(parsed.customVocab) ? parsed.customVocab : [],
      dailyLog: parsed.dailyLog || {},
      streak: parsed.streak || def.streak
    };
  } catch (e) {
    console.warn('Resetting corrupted progress:', e);
    return defaultProgress();
  }
}

export function saveProgress(prog) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(prog));
}

export function recordActivity(prog, count = 1) {
  const today = todayKey();
  if (!prog.dailyLog[today]) prog.dailyLog[today] = { reviews: 0, routine: {} };
  prog.dailyLog[today].reviews += count;

  if (prog.streak.lastActiveDate !== today) {
    const y = new Date();
    y.setDate(y.getDate() - 1);
    const yKey = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
    if (prog.streak.lastActiveDate === yKey) {
      prog.streak.current += 1;
    } else {
      prog.streak.current = 1;
    }
    prog.streak.lastActiveDate = today;
  }
  saveProgress(prog);
}

export function exportProgressJSON(prog) {
  const safeCopy = JSON.parse(JSON.stringify(prog));
  if (safeCopy.settings && safeCopy.settings.aiConfig) {
    safeCopy.settings.aiConfig.apiKey = '';
  }
  const blob = new Blob([JSON.stringify(safeCopy, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `deutsch-alltag-beruf-backup-${todayKey()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function validateAndImportProgress(rawText, currentProg, mode = 'merge') {
  const incoming = JSON.parse(rawText);
  if (!incoming || typeof incoming !== 'object' || typeof incoming.srs !== 'object') {
    throw new Error('Invalid progress JSON file (missing SRS data).');
  }
  if (mode === 'replace') {
    const def = defaultProgress();
    const merged = {
      ...def,
      ...incoming,
      settings: {
        ...def.settings,
        ...(incoming.settings || {}),
        aiConfig: currentProg.settings.aiConfig
      }
    };
    saveProgress(merged);
    return merged;
  }
  const out = JSON.parse(JSON.stringify(currentProg));
  for (const [id, rec] of Object.entries(incoming.srs || {})) {
    if (!out.srs[id] || (rec.lastReviewed || 0) > (out.srs[id].lastReviewed || 0)) {
      out.srs[id] = rec;
    }
  }
  out.favorites = Array.from(new Set([...(out.favorites || []), ...(incoming.favorites || [])]));
  out.notes = { ...(out.notes || {}), ...(incoming.notes || {}) };
  const existingCustomIds = new Set((out.customVocab || []).map(x => x.id));
  for (const item of (incoming.customVocab || [])) {
    if (item && item.id && !existingCustomIds.has(item.id)) {
      out.customVocab.push(item);
    }
  }
  out.dailyLog = { ...(out.dailyLog || {}), ...(incoming.dailyLog || {}) };
  if (incoming.streak && (incoming.streak.lastActiveDate || '') > (out.streak.lastActiveDate || '')) {
    out.streak = incoming.streak;
  } else if (incoming.streak && (incoming.streak.current || 0) > (out.streak.current || 0)) {
    out.streak.current = incoming.streak.current;
  }
  saveProgress(out);
  return out;
}

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
