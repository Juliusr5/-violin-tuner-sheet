// Shared Web Audio context + helpers (one context for the whole app, required by iOS).

let ctx = null;

export function getAudioContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// iOS 17+: let Web Audio play even when the ring/silent switch is on.
export function setAudioSession(type) {
  try {
    if (navigator.audioSession) navigator.audioSession.type = type;
  } catch { /* not supported */ }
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
