// Microphone pitch detection using the YIN algorithm, tuned for violin (G3 196 Hz – ~E7).
import { getAudioContext, setAudioSession, reviveAudio } from './audio.js';

const MIN_FREQ = 170;   // a little below G3 (196 Hz) so a flat G string still registers
const MAX_FREQ = 2800;
const YIN_THRESHOLD = 0.15;

export function yin(buf, sampleRate) {
  const maxTau = Math.min(Math.floor(sampleRate / MIN_FREQ), buf.length >> 1);
  const minTau = Math.max(2, Math.floor(sampleRate / MAX_FREQ));
  const W = buf.length - maxTau;
  const d = new Float32Array(maxTau + 1);

  // difference function
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < W; i++) {
      const delta = buf[i] - buf[i + tau];
      sum += delta * delta;
    }
    d[tau] = sum;
  }
  // cumulative mean normalised difference
  d[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    running += d[tau];
    d[tau] = running ? (d[tau] * tau) / running : 1;
  }
  // absolute threshold → first dip, then walk to its local minimum
  let tau = -1;
  for (let t = minTau; t <= maxTau; t++) {
    if (d[t] < YIN_THRESHOLD) {
      while (t + 1 <= maxTau && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau === -1) return null;
  const confidence = 1 - d[tau];

  // parabolic interpolation for sub-sample accuracy
  let better = tau;
  if (tau > 1 && tau < maxTau) {
    const s0 = d[tau - 1], s1 = d[tau], s2 = d[tau + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (denom) better = tau + (s2 - s0) / denom;
  }
  return { freq: sampleRate / better, confidence };
}

export class Tuner {
  constructor(onResult) {
    this.onResult = onResult;
    this.running = false;
    this.history = [];
    this.silentFrames = 0;
  }

  async start() {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Browser ini tidak mendukung mikrofon. Buka lewat Safari dengan alamat https://');
    }
    reviveAudio();
    setAudioSession('play-and-record');
    const ac = getAudioContext();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
    await ac.resume();
    this.source = ac.createMediaStreamSource(this.stream);
    this.hp = ac.createBiquadFilter();
    this.hp.type = 'highpass';
    this.hp.frequency.value = 90;
    this.analyser = ac.createAnalyser();
    this.analyser.fftSize = 4096;
    this.analyser.smoothingTimeConstant = 0;
    this.source.connect(this.hp).connect(this.analyser);
    this.buf = new Float32Array(this.analyser.fftSize);
    this.sampleRate = ac.sampleRate;
    this.running = true;
    this.history = [];
    this.loop();
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    try { this.source?.disconnect(); this.hp?.disconnect(); } catch {}
    this.stream = null;
    setAudioSession('playback');
  }

  loop = () => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    this.analyser.getFloatTimeDomainData(this.buf);

    let rms = 0;
    for (let i = 0; i < this.buf.length; i++) rms += this.buf[i] * this.buf[i];
    rms = Math.sqrt(rms / this.buf.length);

    if (rms < 0.006) return this.noSignal();
    const r = yin(this.buf, this.sampleRate);
    if (!r || r.confidence < 0.8) return this.noSignal();

    // median smoothing; reset when the pitch jumps (new note)
    const last = this.history[this.history.length - 1];
    if (last && Math.abs(1200 * Math.log2(r.freq / last)) > 80) this.history = [];
    this.history.push(r.freq);
    if (this.history.length > 7) this.history.shift();
    const sorted = [...this.history].sort((a, b) => a - b);
    const freq = sorted[sorted.length >> 1];
    this.silentFrames = 0;
    this.onResult({ freq, rms, confidence: r.confidence });
  };

  noSignal() {
    if (++this.silentFrames === 45) { // ~0.75 s of silence
      this.history = [];
      this.onResult(null);
    }
  }
}
