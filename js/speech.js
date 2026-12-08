// Text-to-Speech (Web Speech API, de-DE) + Optional Browser Speech Recognition (transcription only)

let cachedDeVoice = null;

function refreshDeVoice() {
  if (!('speechSynthesis' in window)) return;
  const voices = window.speechSynthesis.getVoices() || [];
  cachedDeVoice =
    voices.find(v => v.lang && v.lang.toLowerCase() === 'de-de') ||
    voices.find(v => v.lang && v.lang.toLowerCase().startsWith('de')) ||
    null;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  refreshDeVoice();
  window.speechSynthesis.onvoiceschanged = refreshDeVoice;
}

export function speakGerman(text, rate = 0.95) {
  if (!('speechSynthesis' in window)) {
    return false;
  }
  window.speechSynthesis.cancel();
  if (!cachedDeVoice) refreshDeVoice();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'de-DE';
  utter.rate = Number(rate) || 0.95;
  if (cachedDeVoice) utter.voice = cachedDeVoice;
  window.speechSynthesis.speak(utter);
  return true;
}

export function isSpeechRecognitionSupported() {
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function startGermanDictation({ onResult, onEnd, onError }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    if (onError) onError('Speech recognition is not supported in this browser.');
    return null;
  }
  const rec = new SR();
  rec.lang = 'de-DE';
  rec.interimResults = false;
  rec.maxAlternatives = 1;

  rec.onresult = (ev) => {
    const transcript = ev.results?.[0]?.[0]?.transcript || '';
    if (onResult) onResult(transcript);
  };
  rec.onerror = (ev) => {
    if (onError) onError(ev.error || 'Recognition error');
  };
  rec.onend = () => {
    if (onEnd) onEnd();
  };
  rec.start();
  return rec;
}

export function speechSynthesisAvailable() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function hasGermanVoice() {
  if (!speechSynthesisAvailable()) return false;
  refreshDeVoice();
  return !!cachedDeVoice;
}

export function stopSpeaking() {
  if (speechSynthesisAvailable()) window.speechSynthesis.cancel();
}

/**
 * Read a list of sentences one after another (Listening). onLine(i) fires when sentence i starts,
 * onDone() at the end. Returns a stop function. Without speech synthesis it returns null.
 */
export function speakSequence(lines, rate = 0.95, { onLine, onDone, start = 0 } = {}) {
  if (!speechSynthesisAvailable()) return null;
  window.speechSynthesis.cancel();
  if (!cachedDeVoice) refreshDeVoice();
  let stopped = false;
  const next = (i) => {
    if (stopped) return;
    if (i >= lines.length) { if (onDone) onDone(); return; }
    const u = new SpeechSynthesisUtterance(lines[i]);
    u.lang = 'de-DE';
    u.rate = Number(rate) || 0.95;
    if (cachedDeVoice) u.voice = cachedDeVoice;
    u.onstart = () => { if (onLine) onLine(i); };
    u.onend = () => setTimeout(() => next(i + 1), 350);
    u.onerror = () => next(i + 1);
    window.speechSynthesis.speak(u);
  };
  next(start);
  return () => { stopped = true; window.speechSynthesis.cancel(); };
}
