// Sample-accurate metronome using the Web Audio "look-ahead" scheduling pattern.
import { getAudioContext, unlockAudio } from './audio.js';

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.12;

export class Metronome {
  constructor(onBeat) {
    this.onBeat = onBeat;      // ({ beat, sub, time }) → visual callback
    this.bpm = 90;
    this.beatsPerBar = 4;
    this.subdivision = 1;
    this.sound = 'click';
    this.volume = 0.8;
    this.running = false;
    this.queue = [];
  }

  start() {
    if (this.running) return;
    this.release = unlockAudio();
    const ac = getAudioContext();
    this.running = true;
    this.beat = 0;
    this.sub = 0;
    this.nextTime = ac.currentTime + 0.08;
    this.timer = setInterval(this.scheduler, LOOKAHEAD_MS);
    this.draw();
  }

  stop() {
    this.running = false;
    this.release?.();
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    this.queue = [];
    this.onBeat(null);
  }

  toggle() { this.running ? this.stop() : this.start(); return this.running; }

  scheduler = () => {
    const ac = getAudioContext();
    while (this.nextTime < ac.currentTime + SCHEDULE_AHEAD) {
      this.click(this.nextTime, this.beat, this.sub);
      this.queue.push({ beat: this.beat, sub: this.sub, time: this.nextTime });
      this.nextTime += 60 / this.bpm / this.subdivision;
      if (++this.sub >= this.subdivision) {
        this.sub = 0;
        this.beat = (this.beat + 1) % this.beatsPerBar;
      }
    }
  };

  click(time, beat, sub) {
    const ac = getAudioContext();
    const accent = sub === 0 && beat === 0 && this.beatsPerBar > 1;
    const main = sub === 0;
    const vol = this.volume * (accent ? 1 : main ? 0.7 : 0.4);
    if (vol <= 0) return;

    const g = ac.createGain();
    g.connect(ac.destination);
    if (this.sound === 'beep') {
      const o = ac.createOscillator();
      o.type = 'square';
      o.frequency.value = accent ? 1760 : main ? 1320 : 990;
      g.gain.setValueAtTime(vol * 0.25, time);
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);
      o.connect(g); o.start(time); o.stop(time + 0.07);
    } else if (this.sound === 'wood') {
      const o = ac.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(accent ? 1100 : main ? 800 : 600, time);
      o.frequency.exponentialRampToValueAtTime(accent ? 700 : 450, time + 0.04);
      g.gain.setValueAtTime(vol, time);
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.08);
      o.connect(g); o.start(time); o.stop(time + 0.09);
    } else {
      // noise burst through a band-pass = crisp click
      const len = Math.floor(ac.sampleRate * 0.03);
      const buffer = ac.createBuffer(1, len, ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
      const src = ac.createBufferSource();
      src.buffer = buffer;
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = accent ? 3200 : main ? 2200 : 1600;
      bp.Q.value = 1.2;
      g.gain.value = vol * 2.2;
      src.connect(bp).connect(g);
      src.start(time);
    }
  }

  draw = () => {
    if (!this.running) return;
    const now = getAudioContext().currentTime;
    while (this.queue.length && this.queue[0].time <= now) {
      this.onBeat(this.queue.shift());
    }
    this.raf = requestAnimationFrame(this.draw);
  };
}

export function tempoName(bpm) {
  if (bpm < 45) return 'Grave';
  if (bpm < 60) return 'Largo';
  if (bpm < 66) return 'Larghetto';
  if (bpm < 76) return 'Adagio';
  if (bpm < 108) return 'Andante';
  if (bpm < 120) return 'Moderato';
  if (bpm < 156) return 'Allegro';
  if (bpm < 176) return 'Vivace';
  if (bpm < 200) return 'Presto';
  return 'Prestissimo';
}

// Tap tempo helper: average of the last few intervals.
export class TapTempo {
  constructor() { this.taps = []; }
  tap() {
    const now = performance.now();
    if (this.taps.length && now - this.taps[this.taps.length - 1] > 2000) this.taps = [];
    this.taps.push(now);
    if (this.taps.length > 6) this.taps.shift();
    if (this.taps.length < 2) return null;
    const intervals = this.taps.slice(1).map((t, i) => t - this.taps[i]);
    const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    return Math.round(60000 / avg);
  }
}
