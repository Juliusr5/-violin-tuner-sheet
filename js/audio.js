// Shared Web Audio context + helpers (one context for the whole app, required by iOS).

let ctx = null;
let wentBackground = false;

// After switching apps iOS often leaves the context "interrupted" (or "suspended" with a frozen clock)
// and resume() never comes back. Remember that we went to the background so the next tap can
// replace the context with a fresh one.
document.addEventListener('visibilitychange', () => { if (document.hidden) wentBackground = true; });

/** Throw away the current audio context (a fresh one is created on next use). */
export function resetAudio() {
  try { ctx?.close(); } catch {}
  ctx = null;
}

export function getAudioContext() {
  if (!ctx || ctx.state === 'closed') {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
  }
  // iOS can leave the context 'suspended' or 'interrupted' (after the file picker,
  // a phone call, switching apps…) — resume whenever it is not running.
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}

// iOS 17+: let Web Audio play even when the ring/silent switch is on.
let sessionType = null;
export function setAudioSession(type) {
  sessionType = type;
  try {
    if (navigator.audioSession) navigator.audioSession.type = type;
  } catch { /* not supported */ }
}

// A looping, silent <audio> element moves iOS into the "playback" audio category,
// so Web Audio is audible even with the silent switch on (older iOS versions).
let silentEl = null;
let silentHolds = 0;
function silentWavUrl() {
  const rate = 8000, n = rate / 2;               // 0.5 s of silence, 8-bit mono
  const buf = new ArrayBuffer(44 + n), v = new DataView(buf);
  const w = (o, str) => [...str].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  w(36, 'data'); v.setUint32(40, n, true);
  new Uint8Array(buf, 44).fill(128);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

/** Call from a tap/click handler before making sound. Returns a release function. */
/** Call from a tap: if the context got stuck while the app was in the background, start fresh. */
export function reviveAudio() {
  if (ctx && (ctx.state === 'interrupted' || (wentBackground && ctx.state !== 'running'))) resetAudio();
  wentBackground = false;
}

export function unlockAudio() {
  reviveAudio();
  // keep the microphone working if the tuner is listening
  if (sessionType !== 'play-and-record') setAudioSession('playback');
  const ac = getAudioContext();
  try { // a 1-sample buffer started inside the gesture fully unlocks iOS
    const src = ac.createBufferSource();
    src.buffer = ac.createBuffer(1, 1, 22050);
    src.connect(ac.destination);
    src.start(0);
  } catch {}
  if (!silentEl) {
    silentEl = document.createElement('audio');
    silentEl.src = silentWavUrl();
    silentEl.loop = true;
    silentEl.setAttribute('playsinline', '');
    silentEl.setAttribute('x-webkit-airplay', 'deny');
  }
  silentHolds++;
  silentEl.play().catch(() => {});
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--silentHolds <= 0) { silentHolds = 0; silentEl.pause(); }
  };
}

export const NOTE_SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const NOTE_FLAT  = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
export const SOLF_SHARP = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
export const SOLF_FLAT  = ['Do', 'Re♭', 'Re', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];

export function midiToFreq(midi, a4 = 440) {
  return a4 * Math.pow(2, (midi - 69) / 12);
}
export function freqToMidi(freq, a4 = 440) {
  return 69 + 12 * Math.log2(freq / a4);
}
export function noteName(midi, { naming = 'letter', accidental = 'sharp', octave = true } = {}) {
  const pc = ((midi % 12) + 12) % 12;
  const table = naming === 'solfege'
    ? (accidental === 'flat' ? SOLF_FLAT : SOLF_SHARP)
    : (accidental === 'flat' ? NOTE_FLAT : NOTE_SHARP);
  const name = table[pc];
  return octave ? name + (Math.floor(midi / 12) - 1) : name;
}
export const isAccidental = (midi) => [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);

// Play a violin-ish reference tone (a few harmonics + soft envelope).
export function playTone(freq, duration = 1.6, volume = 0.25) {
  const release = unlockAudio();
  setTimeout(release, duration * 1000 + 300);
  const ac = getAudioContext();
  const t = ac.currentTime + 0.02;
  const master = ac.createGain();
  master.gain.setValueAtTime(0, t);
  master.gain.linearRampToValueAtTime(volume, t + 0.06);
  master.gain.setValueAtTime(volume, t + duration - 0.25);
  master.gain.linearRampToValueAtTime(0, t + duration);
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = Math.min(freq * 6, 9000);
  master.connect(lp).connect(ac.destination);
  const partials = [1, 0.5, 0.33, 0.22, 0.14];
  partials.forEach((amp, i) => {
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq * (i + 1);
    const g = ac.createGain();
    g.gain.value = amp;
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + duration + 0.05);
  });
}
