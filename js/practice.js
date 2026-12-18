// Practice mode (“Latihan”): plays a lesson in tempo, follows the notes on the sheet,
// and shows which string / finger / position / bow to use on a horizontal fingerboard.
// “Mode Tunggu” listens through the microphone and only moves on when you play the right note.
import { getAudioContext, unlockAudio, resetAudio, midiToFreq, freqToMidi } from './audio.js';
import { KEYS, keyPositionMap, spellInKey } from './fingerboard.js';
import { openDoc } from './viewer.js';
import { Tuner } from './tuner.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const ACC = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' };
const SOLF = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'];
const SOLF_UP = ['Di', 'Ri', null, 'Fi', 'Sel', 'Li', null];
const SOLF_DOWN = [null, 'Ra', 'Me', null, 'Se', 'Le', 'Sa'];
const STRINGS = [
  { name: 'G', midi: 55, letter: 4 },
  { name: 'D', midi: 62, letter: 1 },
  { name: 'A', midi: 69, letter: 5 },
  { name: 'E', midi: 76, letter: 2 },
];
const ROMAN = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const MAX_SEMI = 17;

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

// ---------------------------------------------------------------------------
// String / finger / position for every violin note
// ---------------------------------------------------------------------------
// Where finger f lands nearest `semi` on a string: the position (1–7) for it, or null if unreachable
export function positionFor(key, si, semi, f) {
  if (f === 0) return semi === 0 ? 0 : null;
  let best = null, bd = 99;
  for (let p = 1; p <= 7; p++) {
    const m = keyPositionMap(p, key, STRINGS[si]);
    const d = m.fingers.get(semi) === f ? 0 : Math.abs(m.semis[f - 1] - semi);
    if (d < bd) { bd = d; best = p; }
  }
  return bd <= 1 ? best : null;
}

// fingering: { [noteIndex]: { s, f } } — the player's own choices, laid over the sheet's
// style: 'high' (balanced, default), 'min' (fewest string crossings) or 'sheet' (as printed)
export { highFinger };
// cons: per-measure wishes { measures: { [n]: { p?, s? } } } — the whole fingering is re-optimised
// around them, so the bars before and after adapt too
export function prepareViolin(lesson, fingering = {}, style = 'high', cons = {}) {
  const key = KEYS[lesson.key] || KEYS.C;
  const notes = lesson.parts.violin;
  if (notes.length && !notes[0].auto) autoFinger(notes, key);
  const W = style === 'min' ? FINGER_W_MIN : FINGER_W;
  const ck = (style === 'min' ? 'min' : 'high') + JSON.stringify(cons);
  if (notes.length && (!notes[0].high || lesson._consKey !== ck)) {
    if (!highFinger(notes, key, W, cons)) notes.forEach((n) => { n.high = n.auto; });
    Object.defineProperty(lesson, '_consKey', { value: ck, writable: true, configurable: true, enumerable: false });
  }
  let lastP = 1;
  notes.forEach((n, i) => {
    const o = fingering[i];
    n.base = style === 'sheet' ? n.auto : n.high;
    Object.assign(n, n.base);
    n.custom = false;
    if (o && STRINGS[o.s] && n.m - STRINGS[o.s].midi >= 0) {
      n.s = o.s; n.semi = n.m - STRINGS[o.s].midi; n.f = o.f;
      n.p = o.f === 0 ? lastP : (positionFor(key, o.s, n.semi, o.f) || n.p);
      n.custom = o.s !== n.base.s || o.f !== n.base.f;
    }
    if (n.f !== 0) lastP = n.p;
  });
  return notes;
}

// Fingering that lives in the upper positions (II/III…) and uses 1st position only when it
// clearly pays off: dynamic programming over (position, string, finger) per note, with costs
// for staying in 1st position, shifting, string crossings and sliding one finger.
export const FINGER_W = {
  pos: [0, 0, 0, 0, 0.2, 0.4, 1, 1.5], // staying in each position (I–IV equally fine, higher a bit harder)
  // the player prefers shifting to crossing strings: crossings are expensive, shifts cheap
  shiftBase: 2.5, shiftPer: 0.3,         // a shift, plus per position travelled
  fastShift: 10,                         // …more in the middle of quick notes
  cross: [30, 30, 25, 10],               // per string crossed, by interval: same note, ½, 1 (never), wider
  skip: 1.5,                             // jumping over a string
  slide1: 1.4, slide: 2,                 // same finger sliding to another note
}
// fewest string crossings: crossings cost even more, high positions are free
const FSTYLE_LABEL = { high: '🖐 Jari: Seimbang', min: '🖐 Jari: Minim senar', sheet: '🖐 Jari: Partitur' };
const FSTYLE_TOAST = {
  high: 'Jari Seimbang — saran Alung: posisi nyaman, tanpa pindah senar ½/1 nada',
  min: 'Jari Minim senar — pindah senar paling sedikit, lebih banyak posisi tinggi',
  sheet: 'Jari sesuai partitur asli',
};
export const FINGER_W_MIN = { ...FINGER_W, cross: [60, 60, 50, 40], pos: [0, 0, 0, 0, 0, 0, 0.5, 1] };
// cons: the player's wishes — { avoid: [string indexes], measures: { [n]: { p?, s? } } }.
// A wish that a note cannot satisfy is ignored for that note.
function highFinger(notes, key, W = FINGER_W, cons = {}) {
  const POS_COST = W.pos;
  // Violin fingering follows letter names: in position p, finger f plays the letter p+f−1 steps
  // above the open string, sharpened or flattened as the music says (E and E♯ are both "finger 1"
  // on the D string in 1st position). So the finger comes from the spelling, not from semitones.
  const opts = notes.map((n) => {
    const o = [];
    const sp = spellInKey(n.m, key);
    const noteStep = (sp.octave + 1) * 7 + sp.letter;
    STRINGS.forEach((st, si) => {
      const semi = n.m - st.midi;
      if (semi < 0 || semi > 26) return;
      const openStep = Math.floor(st.midi / 12) * 7 + st.letter;
      for (let p = 1; p <= 7; p++) {
        if (semi === 0) { o.push({ s: si, f: 0, p, semi, c: 0.8 + POS_COST[p] * 0.5 }); continue; }
        let f = noteStep - openStep - p + 1;
        if (f === 0 && p === 1) f = 1; // e.g. D♯ on the D string: a low 1st finger
        if (f < 1 || f > 4) continue;
        o.push({ s: si, f, p, semi, c: POS_COST[p] + (sp.chroma ? 0.15 : 0) + (f === 4 ? 0.3 : 0) });
      }
    });
    const want = cons.measures?.[n.n];
    let keep = o;
    if (cons.avoid?.length) { const k = keep.filter((c) => !cons.avoid.includes(c.s)); if (k.length) keep = k; }
    if (want?.s != null) { const k = keep.filter((c) => c.s === want.s); if (k.length) keep = k; }
    if (want?.p != null) { const k = keep.filter((c) => c.p === want.p || (c.f === 0 && keep.some((x) => x.p === want.p))); if (k.length) keep = k; }
    return keep;
  });
  if (opts.some((o) => !o.length)) return false;
  const cost = [], back = [];
  opts.forEach((o, i) => {
    const n = notes[i], prev = notes[i - 1];
    cost[i] = []; back[i] = [];
    o.forEach((b, bi) => {
      if (i === 0) { cost[i][bi] = b.c; back[i][bi] = -1; return; }
      const rest = n.t - (prev.t + prev.d) > 0.05;
      let best = Infinity, arg = 0;
      opts[i - 1].forEach((a, ai) => {
        let t = cost[i - 1][ai] + b.c;
        if (n.cont) { if (a.s !== b.s || a.f !== b.f || a.p !== b.p) t += 100; }
        else {
          // shifting is easiest after a rest or an open string, hardest in the middle of quick notes
          if (a.p !== b.p) t += (W.shiftBase + W.shiftPer * Math.abs(a.p - b.p)) * (rest ? 0.4 : 1) * (a.f === 0 || b.f === 0 ? 0.6 : 1) * (!rest && prev.d <= 0.5 ? (W.fastShift || 1) : 1);
          const ds = Math.abs(a.s - b.s), step = Math.abs(n.m - prev.m);
          // a half/whole step should stay on the string; crossing for it is clumsy
          t += ds * W.cross[Math.min(step, 3)] + (ds >= 2 ? W.skip : 0);
          if (a.f && a.f === b.f && a.s === b.s && a.semi !== b.semi && !rest) t += Math.abs(a.semi - b.semi) === 1 ? (W.slide1 ?? 0.5) : (W.slide ?? 1);
        }
        if (t < best) { best = t; arg = ai; }
      });
      cost[i][bi] = best; back[i][bi] = arg;
    });
  });
  const last = opts.length - 1;
  let k = cost[last].indexOf(Math.min(...cost[last]));
  for (let i = last; i >= 0; i--) {
    const c = opts[i][k];
    notes[i].high = { s: c.s, semi: c.semi, f: c.f, p: c.p };
    k = back[i][k];
  }
  return true;
}

function autoFinger(notes, key) {
  let pos = 1;
  notes.forEach((n, i) => {
    if (n.p) pos = n.p;
    n.p = pos;
    n.cont = i > 0 && notes[i - 1].tie && notes[i - 1].m === n.m; // tied continuation (no new bow)
    let best = null;
    const cands = STRINGS.map((s, si) => ({ si, semi: n.m - s.midi })).filter((c) => c.semi >= 0 && c.semi <= 24);
    if (n.s != null) best = cands.find((c) => c.si === n.s);
    if (!best && n.f === 0) best = cands.find((c) => c.semi === 0);
    if (!best && n.f != null && n.f > 0) {
      // the written finger tells the string: pick the string where that finger, in this position,
      // lands closest to the note (a finger can stretch at most a whole step low/high)
      let bd = 99;
      for (const c of cands) {
        if (c.semi === 0) continue;
        const m = keyPositionMap(pos, key, STRINGS[c.si]);
        const home = m.semis[n.f - 1];
        const d = Math.abs(c.semi - home);
        if (d < bd || (d === bd && best && c.semi < best.semi)) { bd = d; best = c; }
      }
      if (bd > 2) best = null;
    }
    if (!best) { // inside the reach of the current position
      best = cands.filter((c) => {
        const m = keyPositionMap(pos, key, STRINGS[c.si]);
        return c.semi === 0 ? pos === 1 : c.semi >= m.lo - 1 && c.semi <= m.hi + 1;
      }).sort((a, b) => b.si - a.si)[0];
    }
    if (!best) best = cands.filter((c) => c.semi <= 7).sort((a, b) => b.si - a.si)[0] || cands[cands.length - 1];
    n.s = best ? best.si : 0;
    n.semi = best ? best.semi : 0;
    if (n.f == null) {
      if (n.semi === 0) n.f = 0;
      else {
        const m = keyPositionMap(pos, key, STRINGS[n.s]);
        let f = m.fingers.get(n.semi);
        if (f == null) { // nearest finger
          let bd = 99;
          for (const [s, ff] of m.fingers) if (Math.abs(s - n.semi) < bd) { bd = Math.abs(s - n.semi); f = ff; }
        }
        n.f = f;
      }
    }
    n.auto = { s: n.s, semi: n.semi, f: n.f, p: n.p };
  });
}

// ---------------------------------------------------------------------------
// Tiny synthesiser for guide melody / piano / vocal
// ---------------------------------------------------------------------------
// Recorded instruments (tonejs-instruments, MIT): piano = Salamander Grand, every minor third;
// violin = sustained bowed notes on G/A/C/E, with small tuning corrections in cents
const SAMPLE_SETS = { piano: { dir: 'vendor/piano', list: [] }, violin: { dir: 'vendor/violin', list: [] } };
for (let o = 1; o <= 7; o++) for (const [n, pc] of [['C', 0], ['Ds', 3], ['Fs', 6], ['A', 9]]) SAMPLE_SETS.piano.list.push({ name: n + o, midi: 12 * (o + 1) + pc, cents: 0 });
SAMPLE_SETS.piano.list.push({ name: 'C8', midi: 108, cents: 0 });
for (const [name, midi, cents] of [['G3', 55, -1], ['A3', 57, -1], ['C4', 60, -2], ['E4', 64, 0], ['G4', 67, -5], ['A4', 69, 3],
  ['C5', 72, 8], ['E5', 76, 7], ['G5', 79, 5], ['A5', 81, -5], ['C6', 84, -16], ['E6', 88, 13], ['G6', 91, 14], ['A6', 93, 7], ['C7', 96, 7]]) {
  SAMPLE_SETS.violin.list.push({ name, midi, cents });
}
const sampleBytes = {}; // set → Promise<Map name→ArrayBuffer>, shared across audio contexts
function fetchSamples(set) {
  if (!sampleBytes[set]) {
    const { dir, list } = SAMPLE_SETS[set];
    sampleBytes[set] = Promise.all(list.map(async (sm) => {
      const r = await fetch(`${dir}/${sm.name}.mp3`);
      if (!r.ok) throw new Error(set + ' ' + sm.name);
      return [sm.name, await r.arrayBuffer()];
    })).then((e) => new Map(e)).catch((e) => { sampleBytes[set] = null; throw e; });
  }
  return sampleBytes[set];
}
const fetchPiano = () => Promise.all([fetchSamples('piano'), fetchSamples('violin')]);

class Synth {
  constructor() {
    this.active = new Set();
    this.vol = { violin: 0.9, piano: 0.75, vocal: 0.6, click: 0.8 };
  }
  ensure() {
    const ac = getAudioContext();
    if (this.ac !== ac) {
      this.ac = ac;
      this.master = ac.createGain();
      this.master.gain.value = 0.9;
      const comp = ac.createDynamicsCompressor();
      this.master.connect(comp).connect(ac.destination);
      this.banks = {};
      for (const set of Object.keys(SAMPLE_SETS)) this.loadBank(ac, set);
    }
    return ac;
  }
  async loadBank(ac, set) {
    try {
      const bytes = await fetchSamples(set);
      const list = await Promise.all(SAMPLE_SETS[set].list.map(async (sm) => ({ ...sm, buf: await ac.decodeAudioData(bytes.get(sm.name).slice(0)) })));
      if (this.ac === ac) this.banks[set] = list;
    } catch (e) { console.warn(set + ' samples', e); }
  }
  pick(set, midi) {
    const bank = this.banks[set];
    let best = bank[0];
    for (const sm of bank) if (Math.abs(sm.midi - midi) < Math.abs(best.midi - midi)) best = sm;
    return { sm: best, rate: Math.pow(2, (midi - best.midi) / 12 - best.cents / 1200) };
  }
  samplePiano(ac, midi, when, dur, v) {
    const { sm: best, rate } = this.pick('piano', midi);
    const src = ac.createBufferSource();
    src.buffer = best.buf;
    src.playbackRate.value = rate;
    const g = ac.createGain();
    const peak = 0.55 * v * (midi < 48 ? 0.85 : midi > 84 ? 1.15 : 1);
    // short notes ring a little (like a held key), then the damper falls
    const hold = Math.max(dur, 0.18);
    const end = when + hold;
    const rel = midi < 48 ? 0.35 : 0.22;
    g.gain.setValueAtTime(peak, when);
    g.gain.setValueAtTime(peak, end);
    g.gain.setTargetAtTime(0.0001, end, rel / 3);
    src.connect(g).connect(this.master);
    src.start(when);
    src.stop(Math.min(end + rel * 2, when + best.buf.duration / src.playbackRate.value));
    this.track([g, src], end);
  }
  // a bowed note: the recording's own attack, held as long as the note, then a quick bow lift.
  // Notes longer than the recording are continued by cross-fading into its sustained middle.
  sampleViolin(ac, midi, when, dur, v) {
    const { sm, rate } = this.pick('violin', midi);
    const peak = 0.6 * v;
    const end = when + dur;
    const len = (sm.buf.duration - 0.7) / rate; // usable seconds before the recording's fade
    const nodes = [];
    let t = when, offset = 0, first = true;
    while (t < end) {
      const segEnd = Math.min(end, t + len - offset / rate);
      const g = ac.createGain();
      const src = ac.createBufferSource();
      src.buffer = sm.buf; src.playbackRate.value = rate;
      const fadeIn = first ? 0.012 : 0.35;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + fadeIn);
      if (segEnd < end) { // cross-fade into the next segment
        g.gain.setValueAtTime(peak, segEnd - 0.35);
        g.gain.linearRampToValueAtTime(0.0001, segEnd);
      } else {
        g.gain.setValueAtTime(peak, end);
        g.gain.setTargetAtTime(0.0001, end, 0.035);
      }
      src.connect(g).connect(this.master);
      src.start(t, offset);
      src.stop(segEnd < end ? segEnd + 0.02 : end + 0.25);
      nodes.push(g, src);
      if (segEnd >= end) break;
      t = segEnd - 0.35; offset = 1.5; first = false;
    }
    this.track(nodes, end);
  }
  track(nodes, end) {
    const item = { nodes, end };
    this.active.add(item);
    setTimeout(() => this.active.delete(item), Math.max(0, (end - this.ac.currentTime) * 1000) + 300);
  }
  note(part, midi, when, dur) {
    const ac = this.ensure();
    const f = midiToFreq(midi);
    const g = ac.createGain();
    const end = when + dur;
    g.connect(this.master);
    const nodes = [g];
    const v = this.vol[part];
    if (part === 'piano' && this.banks.piano) { g.disconnect(); this.samplePiano(ac, midi, when, dur, v); return; }
    if (part === 'violin' && this.banks.violin) { g.disconnect(); this.sampleViolin(ac, midi, when, dur, v); return; }
    if (part === 'piano') {
      const peak = 0.16 * v * (midi < 48 ? 1.2 : 1);
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(peak, when + 0.006);
      g.gain.exponentialRampToValueAtTime(peak * 0.25, when + Math.min(1.4, dur + 0.6));
      g.gain.setValueAtTime(peak * 0.25, Math.max(when + 0.01, end - 0.01));
      g.gain.exponentialRampToValueAtTime(0.0001, end + 0.12);
      for (const [type, mult, amp] of [['triangle', 1, 1], ['sine', 2, 0.35], ['sine', 3, 0.12]]) {
        const o = ac.createOscillator();
        o.type = type; o.frequency.value = f * mult;
        const og = ac.createGain(); og.gain.value = amp;
        o.connect(og).connect(g);
        o.start(when); o.stop(end + 0.15);
        nodes.push(o);
      }
    } else {
      const violin = part === 'violin';
      const peak = (violin ? 0.13 : 0.12) * v;
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = violin ? 3200 : 1600; lp.Q.value = violin ? 1.2 : 0.5;
      lp.connect(g);
      const o = ac.createOscillator();
      o.type = violin ? 'sawtooth' : 'triangle';
      o.frequency.value = f;
      // delayed vibrato
      const lfo = ac.createOscillator(); lfo.frequency.value = violin ? 5.6 : 5;
      const lg = ac.createGain(); lg.gain.setValueAtTime(0, when);
      lg.gain.linearRampToValueAtTime(f * (violin ? 0.006 : 0.004), when + Math.min(0.45, dur * 0.6));
      lfo.connect(lg).connect(o.frequency);
      o.connect(lp);
      const att = violin ? 0.06 : 0.05;
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(peak, when + Math.min(att, dur / 2));
      g.gain.setValueAtTime(peak, Math.max(when + att, end - 0.06));
      g.gain.linearRampToValueAtTime(0.0001, end + 0.04);
      o.start(when); o.stop(end + 0.08); lfo.start(when); lfo.stop(end + 0.08);
      nodes.push(o, lfo);
    }
    this.track(nodes, end);
  }
  click(when, accent) {
    const ac = this.ensure();
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(accent ? 1500 : 1000, when);
    g.gain.setValueAtTime(0.35 * this.vol.click, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    o.connect(g).connect(this.master);
    o.start(when); o.stop(when + 0.06);
  }
  stopAll() {
    const now = this.ac?.currentTime || 0;
    for (const item of this.active) {
      for (const n of item.nodes) {
        try {
          if (n instanceof GainNode) { n.gain.cancelScheduledValues(now); n.gain.setTargetAtTime(0.0001, now, 0.02); }
          else n.stop(now + 0.08);
        } catch {}
      }
    }
    this.active.clear();
  }
}

// ---------------------------------------------------------------------------
// Practice view
// ---------------------------------------------------------------------------
export class Practice {
  constructor(root, { toast, getA4, onClose, onSaveFingering }) {
    this.root = root;
    this.onSaveFingering = onSaveFingering;
    this.toast = toast;
    this.getA4 = getA4;
    this.onClose = onClose;
    this.synth = new Synth();
    this.q = (s) => root.querySelector(s);
    this.playing = false;
    this.opts = { violin: true, piano: true, vocal: false, click: false, countin: false, wait: false, loop: false, naming: 'rel' };
    this.rate = 1;
    this.bind();
  }

  // ---------- open / close ----------
  async open(sheet) {
    fetchPiano().then(() => this.synth.ensure()).catch(() => {});
    const lesson = sheet.lesson;
    this.sheet = sheet;
    this.lesson = lesson;
    this.key = KEYS[lesson.key] || KEYS.C;
    this.fingering = { ...(sheet.fingering || {}) };
    this.measureFingering = { ...(sheet.measureFingering || {}) };
    this.q('#pr-edit').hidden = true;
    this.shownKey = null; this.shownScale = null; // the old page canvases are gone
    this.violin = prepareViolin(lesson, this.fingering, this.style(), this.cons());
    this.measures = lesson.measures; this._fullSpan = null;
    this.parts = lesson.parts;
    this.endBeat = this.measures.length
      ? this.measures[this.measures.length - 1].t + this.measures[this.measures.length - 1].beats
      : Math.max(...this.violin.map((n) => n.t + n.d));
    const saved = JSON.parse(localStorage.getItem('alung-practice-' + sheet.id) || '{}');
    Object.assign(this.opts, saved.opts || {});
    this.opts.wait = false;
    delete this.opts.sheetfinger; delete this.opts.fstyle;
    this.violin = prepareViolin(lesson, this.fingering, this.style(), this.cons());
    this.rate = saved.rate || 1;
    this.loopA = saved.loopA || 1;
    this.loopB = saved.loopB || Math.min(4, this.measures.length);
    this.loopCfg = saved.loopCfg || null;
    this.q('#pr-loopbox').hidden = true;
    this.beat = this.measures[Math.max(0, (saved.measure || 1) - 1)]?.t || 0;
    this.idx = -1;

    this.q('#pr-title').textContent = lesson.title || sheet.name;
    this.q('#pr-seek').max = this.measures.length;
    this.root.hidden = false;
    document.body.style.overflow = 'hidden';
    this.syncChips();
    this.updateTempo();

    this.hasCoords = !!(sheet.data && this.violin[0]?.pg != null && this.measures[0]?.sy);
    this.q('#pr-strip').toggleAttribute('hidden', this.hasCoords); // SVG has no .hidden property
    this.q('#pr-pagewrap').hidden = !this.hasCoords;
    this.pageCache = new Map();
    if (this.hasCoords) {
      try { this.doc = await openDoc(sheet.data); } catch (e) { console.error(e); this.hasCoords = false; }
    }
    if (!this.hasCoords) {
      this.q('#pr-strip').removeAttribute('hidden');
      this.q('#pr-pagewrap').hidden = true;
      this.buildStrip();
    } else this.stripNotes = this.stripG = null;
    this.drawBoardBase();
    this.seek(this.beat, true);
  }

  close() {
    this.pause();
    this.stopWait();
    this.saveState();
    this.root.hidden = true;
    document.body.style.overflow = '';
    this.doc?.destroy(); this.doc = null;
    for (const c of this.pageCache?.values() || []) { if (c.canvas) c.canvas.width = c.canvas.height = 0; }
    this.pageCache = new Map();
    this.shownKey = null;
    this.q('#pr-page').replaceChildren();
    this.q('#pr-edit').hidden = true;
    this.onClose?.();
  }

  saveState() {
    if (!this.sheet) return;
    const { wait, ...opts } = this.opts;
    localStorage.setItem('alung-practice-' + this.sheet.id, JSON.stringify({
      opts, rate: this.rate, loopA: this.loopA, loopB: this.loopB, loopCfg: this.loopCfg, measure: this.measureAt(this.beat).n,
    }));
  }

  // ---------- helpers ----------
  get bpm() { return Math.round(this.lesson.tempo * this.rate); }
  get spb() { return 60 / (this.lesson.tempo * this.rate); }

  measureIndexAt(beat) {
    const ms = this.measures;
    let lo = 0, hi = ms.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ms[mid].t <= beat + 1e-6) lo = mid; else hi = mid - 1; }
    return lo;
  }
  measureAt(beat) { return this.measures[this.measureIndexAt(beat)] || { n: 1, t: 0, beats: 4 }; }

  noteIndexAt(beat) {
    const v = this.violin;
    let lo = -1, hi = v.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (v[mid].t <= beat + 1e-6) lo = mid; else hi = mid - 1; }
    return lo;
  }

  nameOf(n) {
    const sp = spellInKey(n.m, this.key);
    const letter = LETTERS[sp.letter] + ACC[sp.alter] + sp.octave;
    const solf = sp.chroma > 0 ? SOLF_UP[sp.degree] : sp.chroma < 0 ? SOLF_DOWN[sp.degree] : SOLF[sp.degree];
    const angka = sp.degree + 1 + (sp.chroma > 0 ? '♯' : sp.chroma < 0 ? '♭' : '');
    return { letter, solf, angka };
  }

  // ---------- transport ----------
  play() {
    if (this.playing) return;
    if (this.opts.wait) return this.startWait();
    this.release = unlockAudio();
    const ac = this.synth.ensure();
    if (this.beat >= this.endBeat - 0.01) this.beat = 0;
    if (this.opts.loop) {
      const a = this.measures[this.loopA - 1], b = this.measures[this.loopB - 1];
      if (a && b && (this.beat < a.t || this.beat >= b.t + b.beats)) this.beat = a.t;
    }
    // start at a note onset or measure start
    const m = this.measureAt(this.beat);
    if (this.beat - m.t < 0.05) this.beat = m.t;
    this.playing = true;
    const countBeats = 0; // no count-in: playback starts right away
    this.skipCount = false;
    this.countBeats = countBeats;
    this.countSpb = 0.5;
    const startAt = ac.currentTime + 0.12;
    for (let i = 0; i < countBeats; i++) this.synth.click(startAt + i * this.countSpb, i === 0);
    this.t0 = startAt + countBeats * this.countSpb;
    this.clock = { ct: ac.currentTime, at: performance.now() };
    this.b0 = this.beat;
    this.schedBeat = this.beat;
    this.counting = true;
    this.ptr = {};
    for (const p of ['violin', 'piano', 'vocal']) {
      const arr = p === 'violin' ? this.violin : this.parts[p] || [];
      let i = 0; while (i < arr.length && arr[i].t < this.beat - 1e-6) i++;
      this.ptr[p] = i;
    }
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
    this.raf = requestAnimationFrame(this.tick);
    this.q('#pr-play').textContent = '⏸';
    this.q('#pr-play').classList.add('on');
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    this.synth.stopAll();
    this.release?.(); this.release = null;
    this.q('#pr-play').textContent = '▶';
    this.q('#pr-play').classList.remove('on');
    this.q('#pr-count').hidden = true;
    this.saveState();
  }

  toggle() { this.playing || this.waiting ? (this.waiting ? this.stopWait() : this.pause()) : this.play(); }

  timeOf(beat) { return this.t0 + (beat - this.b0) * this.spb; }
  beatNow() { return this.b0 + Math.max(0, getAudioContext().currentTime - this.t0) / this.spb; }

  schedule() {
    const ac = getAudioContext();
    const horizon = ac.currentTime + 0.25;
    const hb = this.b0 + (horizon - this.t0) / this.spb;
    let limit = this.endBeat;
    if (this.opts.loop) {
      const b = this.measures[this.loopB - 1];
      if (b) limit = Math.min(limit, b.t + b.beats);
    }
    const upto = Math.min(hb, limit);
    for (const p of ['violin', 'piano', 'vocal']) {
      if (!this.opts[p]) { // keep pointer moving so toggling on mid-song works
        const arr = p === 'violin' ? this.violin : this.parts[p] || [];
        while (this.ptr[p] < arr.length && arr[this.ptr[p]].t < upto) this.ptr[p]++;
        continue;
      }
      const arr = p === 'violin' ? this.violin : this.parts[p] || [];
      while (this.ptr[p] < arr.length && arr[this.ptr[p]].t < upto) {
        const n = arr[this.ptr[p]++];
        if (p === 'violin' && n.cont) continue;
        let d = n.d;
        // merge tied continuation into one sustained note
        if (p === 'violin') { let j = this.ptr[p]; let prev = n; while (prev.tie && arr[j] && arr[j].m === n.m) { d += arr[j].d; prev = arr[j]; j++; } }
        const when = this.timeOf(n.t);
        if (when < ac.currentTime - 0.02) continue;
        this.synth.note(p, n.m, when, Math.max(0.05, d * this.spb * (p === 'piano' ? 1 : 0.97)));
      }
    }
    if (this.opts.click) {
      let b = Math.ceil(this.schedBeat - 1e-6);
      while (b < upto) {
        const m = this.measureAt(b);
        const rel = b - m.t;
        if (Math.abs(rel - Math.round(rel)) < 1e-6 && this.timeOf(b) >= ac.currentTime - 0.01) this.synth.click(this.timeOf(b), Math.round(rel) === 0);
        b += 1;
      }
    }
    this.schedBeat = Math.max(this.schedBeat, upto);
  }

  tick = () => {
    if (!this.playing) return;
    this.raf = requestAnimationFrame(this.tick);
    const ac = getAudioContext();
    // watchdog: the audio clock must move; if it is frozen (iOS after switching apps) start over
    if (ac.currentTime !== this.clock.ct) this.clock = { ct: ac.currentTime, at: performance.now() };
    else if (performance.now() - this.clock.at > 800) {
      this.pause();
      resetAudio();
      this.toast('Audio sempat terputus — ketuk ▶ sekali lagi', 3500);
      return;
    }
    const count = this.q('#pr-count');
    if (ac.currentTime < this.t0 && this.countBeats) {
      const left = Math.min(this.countBeats, Math.ceil((this.t0 - ac.currentTime) / this.countSpb));
      count.hidden = false; count.textContent = left;
      return;
    }
    count.hidden = true;
    const beat = this.beatNow();
    let limit = this.endBeat;
    if (this.opts.loop) {
      const b = this.measures[this.loopB - 1];
      if (b) limit = Math.min(limit, b.t + b.beats);
    }
    if (beat >= limit) {
      if (this.opts.loop) {
        const a = this.measures[this.loopA - 1];
        this.pause();
        this.beat = a ? a.t : 0;
        this.nextRound();
        this.skipCount = true; // straight into the next round, no 4-3-2-1
        this.play();
        return;
      }
      this.pause();
      this.seek(0, true);
      this.toast('Selesai! 🎉');
      return;
    }
    this.beat = beat;
    this.render(beat);
  };

  seek(beat, force = false) {
    this.beat = Math.max(0, Math.min(beat, this.endBeat - 0.001));
    if (this.playing) { this.pause(); this.play(); return; }
    this.render(this.beat, force);
  }

  seekMeasure(n) {
    n = Math.max(1, Math.min(this.measures.length, n));
    const m = this.measures[n - 1];
    if (this.waiting) {
      const i = this.violin.findIndex((v) => v.t >= m.t - 1e-6);
      this.waitIdx = i < 0 ? this.violin.length - 1 : i;
      this.beat = this.violin[this.waitIdx].t;
      this.render(this.beat, true);
      return;
    }
    this.seek(m.t, true);
  }

  // ---------- render current state ----------
  render(beat, force = false) {
    const mi = this.measureIndexAt(beat);
    const m = this.measures[mi];
    this.q('#pr-measure').textContent = `${m.n} / ${this.measures.length}`;
    this.q('#pr-seek').value = m.n;
    let idx = this.noteIndexAt(beat);
    // inside a rest: show the upcoming note as “next”
    const cur = idx >= 0 ? this.violin[idx] : null;
    const sounding = cur && beat < cur.t + cur.d + 1e-6 ? cur : null;
    if (idx !== this.idx || force || !!sounding !== this.sounding) {
      this.idx = idx;
      this.sounding = !!sounding;
      const next = this.violin[idx + 1];
      this.showNote(sounding, next);
      this.drawBoard(sounding, next);
      this.updateStripHighlight(idx);
      if (!this.q('#pr-edit').hidden) this.renderEdit();
    }
    if (this.hasCoords) this.moveCursor(beat, m, sounding);
    else this.moveStrip(beat);
  }

  showNote(n, next) {
    const big = this.q('#pr-note'), meta = this.q('#pr-meta'), nx = this.q('#pr-next');
    if (!n) {
      big.innerHTML = '<span class="muted">istirahat</span>';
      meta.innerHTML = '';
    } else {
      const nm = this.nameOf(n);
      const rel = this.opts.naming === 'angka' ? nm.angka : nm.solf;
      big.innerHTML = `${nm.letter.replace(/(\d)$/, '<sub>$1</sub>')} <small>${rel}</small>`;
      const finger = n.f === 0 ? 'senar lepas' : `jari <b>${n.f}</b>`;
      const bow = n.cont ? '<span class="bowtag">⌒ lanjut (tie)</span>' : n.b === 'down' ? '<span class="bowtag">⊓ turun</span>' : n.b === 'up' ? '<span class="bowtag">V naik</span>' : '';
      meta.innerHTML = `<span class="strtag s${n.s}">Senar ${STRINGS[n.s].name}</span> ${finger} · Pos. ${ROMAN[n.p]} ${bow}${n.custom ? ' <span class="bowtag mine">✎ jarimu</span>' : ''}`;
    }
    if (next) {
      const nm = this.nameOf(next);
      nx.innerHTML = `Berikutnya: <b>${nm.letter}</b> · ${STRINGS[next.s].name} · ${next.f === 0 ? 'lepas' : 'jari ' + next.f}${next.p !== (n?.p ?? next.p) ? ` · <b class="warn">pindah ke Pos. ${ROMAN[next.p]}</b>` : ''}`;
    } else nx.textContent = '';
  }

  // ---------- horizontal fingerboard ----------
  bx(semi) { return 34 + 318 * (1 - Math.pow(2, -semi / 12)) / (1 - Math.pow(2, -(MAX_SEMI + 0.6) / 12)); }
  by(si) { return 18 + (3 - si) * 24; }

  drawBoardBase() {
    const svg = this.q('#pr-board');
    svg.innerHTML = '';
    svg.setAttribute('viewBox', '0 0 360 108');
    el('rect', { x: 34, y: 6, width: 322, height: 96, rx: 6, fill: '#1d1814', stroke: '#3a3029' }, svg);
    this.bandLayer = el('g', {}, svg);
    // semitone guides at common finger spots
    for (let s = 1; s <= MAX_SEMI; s++) {
      el('line', { x1: this.bx(s), x2: this.bx(s), y1: 8, y2: 100, stroke: '#2b231d', 'stroke-width': 1 }, svg);
    }
    el('rect', { x: 31, y: 4, width: 5, height: 100, rx: 2, fill: '#e9dccb' }, svg);
    STRINGS.forEach((s, si) => {
      const y = this.by(si);
      el('line', { x1: 34, x2: 356, y1: y, y2: y, stroke: '#b9a58f', 'stroke-width': 1 + (3 - si) * 0.4, opacity: .85 }, svg);
      el('text', { x: 12, y: y + 4, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 700, fill: '#a8998b' }, svg).textContent = s.name;
    });
    this.dotLayer = el('g', {}, svg);
  }

  drawBoard(n, next) {
    const band = this.bandLayer, dots = this.dotLayer;
    band.innerHTML = ''; dots.innerHTML = '';
    const ref = n || next;
    if (!ref) return;
    const pos = ref.p;
    // position band + ghost dots for the 4 fingers on every string
    let lo = 99, hi = 0;
    STRINGS.forEach((s, si) => {
      const m = keyPositionMap(pos, this.key, s);
      lo = Math.min(lo, m.lo); hi = Math.max(hi, m.hi);
      for (const [semi, f] of m.fingers) {
        if (semi > MAX_SEMI) continue;
        const x = this.bx(semi) - 6;
        el('circle', { cx: x, cy: this.by(si), r: 6.5, fill: 'none', stroke: '#6d6056', 'stroke-width': 1 }, dots);
        el('text', { x, y: this.by(si) + 3, 'text-anchor': 'middle', 'font-size': 7, fill: '#8a7a6c' }, dots).textContent = f;
      }
    });
    const x1 = this.bx(Math.max(0, lo - 1)) + 2, x2 = Math.min(356, this.bx(Math.min(MAX_SEMI, hi)) + 4);
    el('rect', { x: x1, y: 7, width: Math.max(8, x2 - x1), height: 94, rx: 6, fill: 'rgba(216,154,82,.12)' }, band);
    el('text', { x: x1 + 3, y: 106, 'font-size': 7, fill: '#d89a52' }, band).textContent = 'Pos. ' + ROMAN[pos];

    const put = (note, cls) => {
      const x = note.semi === 0 ? 22 : this.bx(note.semi) - 6;
      const y = this.by(note.s);
      if (cls === 'next') {
        el('circle', { cx: x, cy: y, r: 9, fill: 'none', stroke: '#e8dccb', 'stroke-width': 1.6, 'stroke-dasharray': '3 2' }, dots);
        return;
      }
      el('circle', { cx: x, cy: y, r: 14, fill: 'rgba(76,195,138,.25)', class: 'pr-glow' }, dots);
      el('circle', { cx: x, cy: y, r: 10, fill: '#4cc38a', stroke: '#fff', 'stroke-width': 1.5 }, dots);
      el('text', { x, y: y + 4.2, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 800, fill: '#0d1f16' }, dots)
        .textContent = note.f === 0 ? '0' : note.f;
      // highlight the string being played
      el('line', { x1: 34, x2: 356, y1: y, y2: y, stroke: '#4cc38a', 'stroke-width': 2, opacity: .55 }, dots);
    };
    if (next && (!n || next.t !== n.t)) put(next, 'next');
    if (n) put(n, 'cur');
  }

  // ---------- sheet (PDF) follow ----------
  async pageCanvas(pg, scale) {
    const hit = this.pageCache.get(pg);
    if (hit && hit.scale === scale) return hit;
    if (hit?.pending && hit.scale === scale) return hit.pending;
    const pending = (async () => {
      const page = await this.doc.getPage(pg + 1);
      const vp1 = page.getViewport({ scale: 1 });
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      let rs = scale * dpr;
      const px = vp1.width * rs * vp1.height * rs;
      if (px > 6e6) rs *= Math.sqrt(6e6 / px); // iOS has a small total canvas budget
      const vp = page.getViewport({ scale: rs });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas memory');
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const entry = { canvas, scale, vp1 };
      this.pageCache.set(pg, entry);
      // keep at most 3 pages in memory
      if (this.pageCache.size > 3) {
        for (const [k, e] of this.pageCache) {
          if (k !== pg && Math.abs(k - pg) > 1 && e.canvas) { e.canvas.width = e.canvas.height = 0; this.pageCache.delete(k); break; }
        }
      }
      return entry;
    })();
    this.pageCache.set(pg, { scale, pending });
    pending.catch(() => { if (this.pageCache.get(pg)?.pending === pending) this.pageCache.delete(pg); });
    return pending;
  }

  fullSpan() { // width of the widest line of music in the piece
    if (this._fullSpan) return this._fullSpan;
    const by = new Map();
    for (const x of this.measures) {
      const r = by.get(x.sys) || [Infinity, -Infinity];
      by.set(x.sys, [Math.min(r[0], x.x0), Math.max(r[1], x.x1)]);
    }
    this._fullSpan = Math.max(...[...by.values()].map(([a, b]) => b - a + 28));
    return this._fullSpan;
  }

  async showSystem(m) {
    const key = m.pg + ':' + m.sys;
    const wrap = this.q('#pr-pagewrap');
    const W = wrap.clientWidth;
    const sysMeasures = this.measures.filter((x) => x.sys === m.sys);
    const xa = Math.min(...sysMeasures.map((x) => x.x0)) - 22;
    const xb = Math.max(...sysMeasures.map((x) => x.x1)) + 6;
    // a short line (e.g. the last bar of an exercise) keeps the size of a full line, and on a
    // wide screen the music does not blow up: at most ~2.2 px per point
    const span = Math.max(xb - xa, this.fullSpan());
    const scale = Math.min(W / span, 2.2) * (this.zoom || 1);
    if (this.shownKey === key && this.shownScale === scale && this.q('#pr-page canvas')?.width) return;
    this.shownKey = key; this.shownScale = scale;
    let entry;
    try { entry = await this.pageCanvas(m.pg, scale); } catch (e) {
      // out of canvas memory (iOS): drop every other page and try once more
      console.warn('page render', e);
      for (const [k, c] of this.pageCache) if (k !== m.pg && c.canvas) { c.canvas.width = c.canvas.height = 0; this.pageCache.delete(k); }
      try { entry = await this.pageCanvas(m.pg, scale); } catch { this.shownKey = null; return; }
    }
    if (this.shownKey !== key) return;
    if (!entry.canvas.width) { this.pageCache.delete(m.pg); this.shownKey = null; return; }
    const page = this.q('#pr-page');
    const H = entry.vp1.height;
    if (page.firstChild !== entry.canvas) {
      page.replaceChildren(entry.canvas, this.buildOverlay(m.pg, entry), this.q('#pr-cursor') || this.makeCursor());
    }
    entry.canvas.style.width = entry.vp1.width * scale + 'px';
    entry.canvas.style.height = H * scale + 'px';
    const ov = this.q('#pr-overlay');
    if (ov) { ov.style.width = entry.canvas.style.width; ov.style.height = entry.canvas.style.height; }
    this.shownPg = m.pg; this.shownEntry = entry;
    this.pageScale = scale; this.pageH = H;
    const top = (H - (m.sy[1] + 48)) * scale;
    this.offX = xa * scale - Math.max(0, (W - span * scale) / 2); this.offY = top;
    page.style.transform = `translate(${-this.offX}px, ${-this.offY}px)`;
    // prefetch the next page
    const nextM = this.measures.find((x) => x.pg === m.pg + 1);
    if (nextM) setTimeout(() => this.pageCanvas(nextM.pg, scale), 400);
  }

  // Cover the fingerings / "Pos." printed in the PDF and write the app's own fingering instead
  buildOverlay(pg, entry) {
    const W = entry.vp1.width, H = entry.vp1.height;
    const svg = el('svg', { id: 'pr-overlay', viewBox: `0 0 ${W} ${H}`, class: 'pr-overlay' });
    const marks = this.lesson.marks;
    if (!marks) return svg; // older lesson file: nothing known about the printed marks
    // playing the printed fingering: leave the print alone, only re-mark the notes whose
    // finger differs from it (notes changed in the music, or the player's own edits)
    const asPrinted = this.style() === 'sheet';
    const differs = (n) => n.custom || (n.pf != null && n.pf !== n.f);
    let fm = marks.fing.filter((k) => k[0] === pg), pm = marks.pos.filter((k) => k[0] === pg);
    if (asPrinted) pm = [];
    // a fingering digit's box is a full em (≈11 pt) but the ink is only ≈6 pt tall: cover just
    // the ink, or the bow mark sitting right above it gets cut
    const cover = ([, x0, y0, x1, y1]) => {
      const top = Math.min(y1, y0 + 6.1);
      el('rect', { x: x0 - 0.5, y: H - top, width: x1 - x0 + 1, height: top - y0 + 0.6, fill: '#fff' }, svg);
    };
    if (!asPrinted) fm.forEach(cover);
    for (const [, x0, y0, x1, y1] of pm) {
      el('rect', { x: x0 - 0.8, y: H - y1 - 0.8, width: x1 - x0 + 1.6, height: y1 - y0 + 1.6, fill: '#fff' }, svg);
    }
    // pair each printed fingering with the nearest note of its own staff (one note per mark)
    const owner = new Map();
    for (const k of fm) {
      const cx = (k[1] + k[3]) / 2;
      let best = null, bd = 6;
      for (const n of this.violin) {
        if (n.pg !== pg || k[2] < n.st[0] - 30 || k[2] > n.st[1] + 45) continue;
        const d = Math.abs(n.x - cx);
        if (d < bd) { bd = d; best = n; }
      }
      if (best && !owner.has(best)) owner.set(best, k);
    }
    if (asPrinted) {
      // a changed note that moves the hand: say where it goes (and where it goes back to)
      const printedPos = marks.pos.filter((k) => k[0] === pg);
      const labelled = new Set();
      let prev = null;
      for (const n of this.violin) {
        if (n.f === 0 || n.cont) continue;
        if (n.pg === pg && !labelled.has(n)) {
          // a printed "Pos." over a changed note: replace it
          const k = differs(n) && printedPos.find((k) => Math.abs(k[1] - n.x) < 20 && k[2] > n.st[1] - 2 && k[2] < n.st[1] + 45);
          if (k) {
            el('rect', { x: k[1] - 0.8, y: H - k[4] - 0.8, width: k[3] - k[1] + 1.6, height: k[4] - k[2] + 1.6, fill: '#fff' }, svg);
            el('text', { x: k[1], y: H - k[2], class: 'ov-p mine' }, svg).textContent = 'Pos. ' + ROMAN[n.p];
            labelled.add(n);
          } else if (prev && n.p !== prev.p && (differs(n) || differs(prev))) {
            const py = Math.min(n.st[0], n.y - 4) - 9;
            el('text', { x: n.x - 5, y: H - py, class: 'ov-p mine' }, svg).textContent = 'Pos. ' + ROMAN[n.p];
            labelled.add(n);
          }
        }
        prev = n;
      }
      for (const n of this.violin) {
        if (n.pg !== pg || n.cont || !differs(n)) continue;
        const orig = owner.get(n);
        if (orig) cover(orig);
        const fy = orig ? orig[2] + 1.2 : Math.max(n.st[1], n.y + 3) + 4;
        el('text', { x: n.x, y: H - fy, class: 'ov-f mine', 'text-anchor': 'middle' }, svg).textContent = n.f;
      }
      return svg;
    }
    let prevP = null;
    this.violin.forEach((n, i) => {
      if (n.pg !== pg) { if (n.f !== 0) prevP = n.p; return; }
      const top = Math.max(n.st[1], n.y + 3);
      // put the number where the sheet had one for this note, else just above the staff / note
      const orig = owner.get(n);
      const fy = orig ? orig[2] + 1.2 : top + 4;
      if (!n.cont) {
        el('text', { x: n.x, y: H - fy, class: 'ov-f' + (n.custom ? ' mine' : ''), 'text-anchor': 'middle' }, svg).textContent = n.f;
      }
      if (n.f !== 0 && n.p !== prevP) {
        // below the staff: above it sit bow marks, fingerings and tempo marks
        const py = Math.min(n.st[0], n.y - 4) - 9;
        el('text', { x: n.x - 5, y: H - py, class: 'ov-p' }, svg).textContent = 'Pos. ' + ROMAN[n.p];
      }
      if (n.f !== 0) prevP = n.p;
    });
    return svg;
  }
  refreshOverlay() {
    const old = this.q('#pr-overlay');
    if (!old || this.shownPg == null || !this.shownEntry) return;
    const ov = this.buildOverlay(this.shownPg, this.shownEntry);
    ov.style.width = old.style.width; ov.style.height = old.style.height;
    old.replaceWith(ov);
  }

  makeCursor() {
    const c = document.createElement('div');
    c.id = 'pr-cursor';
    c.innerHTML = '<div class="pr-line"></div><div class="pr-box"></div>';
    return c;
  }

  moveCursor(beat, m, sounding) {
    this.showSystem(m);
    const cur = this.q('#pr-cursor');
    if (!cur || !this.pageScale) return;
    const s = this.pageScale, H = this.pageH;
    const line = cur.querySelector('.pr-line'), box = cur.querySelector('.pr-box');
    // x of the play line: interpolate between violin notes in this measure, else linear
    const inM = this.violin.filter((v) => v.n === m.n);
    let x;
    if (inM.length) {
      const pts = [{ t: m.t, x: m.x0 + 8 }, ...inM.map((v) => ({ t: v.t, x: v.x })), { t: m.t + m.beats, x: m.x1 - 2 }];
      let k = 0; while (k < pts.length - 2 && pts[k + 1].t <= beat) k++;
      const a = pts[k], b = pts[k + 1];
      x = a.x + (b.x - a.x) * Math.min(1, Math.max(0, (beat - a.t) / Math.max(1e-6, b.t - a.t)));
    } else x = m.x0 + (m.x1 - m.x0) * ((beat - m.t) / m.beats);
    line.style.left = x * s + 'px';
    line.style.top = (H - m.sy[1] - 4) * s + 'px';
    line.style.height = (m.sy[1] - m.sy[0] + 8) * s + 'px';
    if (sounding && sounding.pg === m.pg) {
      box.hidden = false;
      box.style.left = (sounding.x - 7) * s + 'px';
      box.style.top = (H - sounding.st[1] - 12) * s + 'px';
      box.style.width = 14 * s + 'px';
      box.style.height = (sounding.st[1] - sounding.st[0] + 24) * s + 'px';
    } else box.hidden = true;
    // zoomed: keep the line in view horizontally
    if ((this.zoom || 1) > 1) {
      const wrap = this.q('#pr-pagewrap');
      const want = x * s - wrap.clientWidth * 0.35;
      this.offX = Math.max(0, want);
      this.q('#pr-page').style.transform = `translate(${-this.offX}px, ${-this.offY}px)`;
    }
  }

  // ---------- fallback note strip (no PDF coordinates, e.g. MusicXML) ----------
  buildStrip() {
    const svg = this.q('#pr-strip');
    svg.innerHTML = '';
    const PX = 46;
    this.stripPX = PX;
    const H = 150, BOTTOM = 100, HS = 5;
    const yOf = (step) => BOTTOM - (step - 30) * HS;
    svg.setAttribute('height', H);
    const g = el('g', {}, svg);
    this.stripG = g;
    const width = this.endBeat * PX + 400;
    for (let i = 0; i < 5; i++) el('line', { x1: 0, x2: width, y1: BOTTOM - i * 10, y2: BOTTOM - i * 10, stroke: '#6d6056' }, g);
    for (const m of this.measures) {
      el('line', { x1: 60 + m.t * PX - 8, x2: 60 + m.t * PX - 8, y1: BOTTOM - 40, y2: BOTTOM, stroke: '#6d6056' }, g);
      el('text', { x: 60 + m.t * PX - 6, y: BOTTOM - 46, 'font-size': 9, fill: '#6d6056' }, g).textContent = m.n;
    }
    this.stripNotes = this.violin.map((n) => {
      const sp = spellInKey(n.m, this.key);
      const step = sp.octave * 7 + sp.letter;
      const x = 60 + n.t * PX, y = yOf(step);
      const ng = el('g', { class: 'sn' }, g);
      for (let s = 28; s >= step; s -= 2) el('line', { x1: x - 9, x2: x + 9, y1: yOf(s), y2: yOf(s), stroke: '#6d6056' }, ng);
      for (let s = 40; s <= step; s += 2) el('line', { x1: x - 9, x2: x + 9, y1: yOf(s), y2: yOf(s), stroke: '#6d6056' }, ng);
      el('rect', { x: x - 6, y: y - 4, width: Math.max(10, n.d * PX - 6), height: 8, rx: 4, fill: '#4a3f36', class: 'dur' }, ng);
      el('ellipse', { cx: x, cy: y, rx: 6, ry: 4.5, fill: '#f4ece4', class: 'head' }, ng);
      if (sp.alter !== 0 && sp.chroma !== 0) el('text', { x: x - 14, y: y + 4, 'font-size': 12, fill: '#f4ece4' }, ng).textContent = ACC[sp.alter];
      el('text', { x, y: 22, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 700, fill: '#d89a52' }, ng).textContent = n.f;
      return ng;
    });
    el('line', { x1: 0, x2: 0, y1: 30, y2: 140, stroke: '#4cc38a', 'stroke-width': 2, class: 'playhead' }, svg);
  }
  moveStrip(beat) {
    if (!this.stripG) return;
    const W = this.q('#pr-sheet').clientWidth;
    const head = W * 0.3;
    this.stripG.setAttribute('transform', `translate(${head - 60 - beat * this.stripPX},0)`);
    const ph = this.q('#pr-strip .playhead');
    ph.setAttribute('x1', head); ph.setAttribute('x2', head);
  }
  updateStripHighlight(idx) {
    if (!this.stripNotes) return;
    this.stripNotes.forEach((g, i) => g.classList.toggle('on', i === idx));
  }

  // ---------- wait mode (listen to the violin) ----------
  async startWait() {
    this.pause();
    this.waitIdx = Math.max(0, this.violin.findIndex((v) => v.t >= this.beat - 1e-6));
    while (this.violin[this.waitIdx]?.cont) this.waitIdx++;
    this.tuner = this.tuner || new Tuner((r) => this.onHear(r));
    try {
      await this.tuner.start();
    } catch (e) {
      this.toast('Mikrofon tidak bisa dibuka');
      return;
    }
    this.waiting = true;
    this.hold = 0; this.lastAdvance = performance.now(); this.heardGap = true;
    this.q('#pr-wait').hidden = false;
    this.q('#pr-play').textContent = '⏸'; this.q('#pr-play').classList.add('on');
    this.showWaitTarget();
  }

  stopWait() {
    if (!this.waiting) return;
    this.waiting = false;
    this.tuner?.stop();
    this.q('#pr-wait').hidden = true;
    this.q('#pr-play').textContent = '▶'; this.q('#pr-play').classList.remove('on');
  }

  showWaitTarget() {
    const n = this.violin[this.waitIdx];
    if (!n) { this.stopWait(); this.toast('Selesai! Hebat 🎉'); return; }
    this.beat = n.t;
    this.render(n.t + 1e-4, true);
    this.q('#pr-heard').textContent = 'Mainkan not yang hijau…';
    this.q('#pr-meter-needle').style.left = '50%';
  }

  onHear(r) {
    if (!this.waiting) return;
    const n = this.violin[this.waitIdx];
    if (!n) return;
    const meter = this.q('#pr-meter-needle'), heard = this.q('#pr-heard');
    if (!r) { this.hold = 0; this.heardGap = true; heard.textContent = 'Mainkan not yang hijau…'; return; }
    const midi = freqToMidi(r.freq, this.getA4());
    const diff = (midi - n.m) * 100; // cents
    const near = Math.round(midi);
    const nm = this.nameOf({ m: near });
    meter.style.left = 50 + Math.max(-50, Math.min(50, diff / 2)) + '%';
    const ok = Math.abs(diff) < 45;
    const want = this.nameOf(n).letter;
    heard.innerHTML = ok ? `<b class="ok">✓ ${nm.letter}</b>`
      : Math.abs(diff) >= 60 ? `Terdengar <b>${nm.letter}</b> — cari <b>${want}</b> (${diff > 0 ? 'turunkan' : 'naikkan'})`
      : `${want} sedikit ${diff > 0 ? 'tinggi' : 'rendah'} (${diff > 0 ? '+' : ''}${Math.round(diff)} sen)`;
    if (!ok) { this.hold = 0; this.heardGap = true; return; }
    // same pitch as the previous note: wait for a new bow stroke (short gap) or a moment
    const prev = this.violin[this.waitIdx - 1];
    const samePrev = prev && prev.m === n.m;
    if (samePrev && !this.heardGap && performance.now() - this.lastAdvance < 450) return;
    if (++this.hold >= 4) {
      this.hold = 0; this.heardGap = false; this.lastAdvance = performance.now();
      this.waitIdx++;
      while (this.violin[this.waitIdx]?.cont) this.waitIdx++;
      if (this.opts.loop) {
        const b = this.measures[this.loopB - 1];
        const nx = this.violin[this.waitIdx];
        if (!nx || (b && nx.t >= b.t + b.beats)) {
          const a = this.measures[this.loopA - 1];
          this.waitIdx = Math.max(0, this.violin.findIndex((v) => v.t >= a.t - 1e-6));
        }
      }
      this.showWaitTarget();
    }
  }

  // ---------- controls ----------
  updateTempo() {
    this.q('#pr-bpm').textContent = this.bpm;
    this.q('#pr-ratepct').textContent = Math.round(this.rate * 100) + '%';
    this.root.querySelectorAll('#pr-presets button').forEach((b) => b.classList.toggle('on', Math.abs(+b.dataset.rate - this.rate) < 0.005));
  }
  setRate(r) {
    this.rate = Math.max(0.3, Math.min(1.5, r));
    this.updateTempo();
    if (this.playing) { // keep position, re-anchor the clock (no new count-in)
      const b = this.beatNow();
      this.pause(); this.beat = Math.max(0, b); this.skipCount = true; this.play();
    }
    this.saveState();
  }

  syncChips() {
    this.root.querySelectorAll('[data-opt]').forEach((c) => c.classList.toggle('on', !!this.opts[c.dataset.opt]));
    const fs = this.q('[data-opt="sheetfinger"]');
    if (fs) { fs.textContent = FSTYLE_LABEL[this.style()]; fs.classList.toggle('on', this.style() !== 'high'); }
    const arrow = this.loopCfg?.mode === 'up' ? ' ↗' : this.loopCfg?.mode === 'down' ? ' ↘' : '';
    this.q('#pr-loop-label').textContent = this.opts.loop ? `🔁 ${this.loopA}–${this.loopB}${arrow}` : '🔁 Ulang';
    this.q('#pr-naming').textContent = this.opts.naming === 'angka' ? '1 2 3' : 'Do Re Mi';
  }

  // ---------- loop practice (tempo fixed, rising or falling each round; nothing is listened to) ----------
  openLoop() {
    const q = this.q, T = this.lesson.tempo;
    const cfg = this.loopCfg || { mode: 'fixed', start: Math.round(T * 0.6), end: T, step: 4 };
    const cur = this.measureAt(this.beat).n;
    q('#lp-a').value = this.opts.loop ? this.loopA : cur;
    q('#lp-b').value = this.opts.loop ? this.loopB : Math.min(this.measures.length, cur + 3);
    q('#lp-start').value = cfg.start; q('#lp-end').value = cfg.end; q('#lp-step').value = cfg.step;
    this.lpMode = cfg.mode;
    this.syncLoopBox();
    q('#pr-edit').hidden = true;
    q('#pr-loopbox').hidden = false;
  }
  syncLoopBox() {
    const q = this.q, T = this.lesson.tempo;
    q('#pr-loopbox').classList.toggle('fixed', this.lpMode === 'fixed');
    this.root.querySelectorAll('#lp-mode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === this.lpMode));
    const a = +q('#lp-a').value, b = +q('#lp-b').value;
    const st = +q('#lp-start').value, en = +q('#lp-end').value, step = Math.max(1, +q('#lp-step').value || 1);
    let info;
    if (this.lpMode === 'fixed') info = `Birama ${a}–${b} diulang terus di ♩ = ${this.bpm} (ubah dengan − / + di bawah).`;
    else {
      const rounds = Math.ceil(Math.abs(en - st) / step) + 1;
      info = `Putaran 1 di ♩ = ${st}, lalu ${this.lpMode === 'up' ? 'naik' : 'turun'} ${step} tiap putaran sampai ♩ = ${en} (±${rounds} putaran), lalu tetap di situ. Tempo asli ${T}.`;
    }
    q('#lp-info').textContent = info;
  }
  startLoop() {
    const q = this.q, T = this.lesson.tempo, M = this.measures.length;
    const lo = Math.ceil(T * 0.3), hi = Math.floor(T * 1.5), clampB = (x) => Math.max(lo, Math.min(hi, Math.round(x) || T));
    let a = Math.max(1, Math.min(M, +q('#lp-a').value || 1)), b = Math.max(1, Math.min(M, +q('#lp-b').value || a));
    if (b < a) [a, b] = [b, a];
    const cfg = { mode: this.lpMode, start: clampB(+q('#lp-start').value), end: clampB(+q('#lp-end').value), step: Math.max(1, Math.round(+q('#lp-step').value) || 4) };
    if (cfg.mode === 'up' && cfg.end < cfg.start) [cfg.start, cfg.end] = [cfg.end, cfg.start];
    if (cfg.mode === 'down' && cfg.end > cfg.start) [cfg.start, cfg.end] = [cfg.end, cfg.start];
    this.loopA = a; this.loopB = b; this.loopCfg = cfg; this.opts.loop = true; this.round = 1;
    if (this.playing) this.pause();
    if (cfg.mode !== 'fixed') { this.rate = cfg.start / T; this.updateTempo(); }
    q('#pr-loopbox').hidden = true;
    this.syncChips(); this.saveState();
    this.seekMeasure(a);
    if (!this.waiting) this.play();
    if (cfg.mode !== 'fixed') this.toast(`Putaran 1 · ♩ = ${cfg.start}`);
  }
  nextRound() {
    const cfg = this.loopCfg;
    this.round = (this.round || 1) + 1;
    if (!cfg || cfg.mode === 'fixed') return;
    const T = this.lesson.tempo, bpm = this.bpm;
    const next = cfg.mode === 'up' ? Math.min(cfg.end, bpm + cfg.step) : Math.max(cfg.end, bpm - cfg.step);
    this.rate = next / T; this.updateTempo(); this.saveState();
    this.toast(next === cfg.end && bpm === cfg.end ? `Putaran ${this.round} · ♩ = ${next}` : `Putaran ${this.round} · ♩ = ${next}${next === cfg.end ? ' (target)' : ''}`);
  }

  // ---------- fingering editor ----------
  openEdit() {
    if (this.playing) this.pause();
    this.q('#pr-loopbox').hidden = true;
    let i = this.sounding ? this.idx : this.idx + 1;
    this.editIdx = Math.max(0, Math.min(this.violin.length - 1, i));
    this.q('#pr-edit').hidden = false;
    this.q('#pe-all').checked = false;
    this.gotoNote(this.editIdx);
  }
  gotoNote(i) {
    i = Math.max(0, Math.min(this.violin.length - 1, i));
    this.editIdx = i;
    const n = this.violin[i];
    if (this.waiting) { this.waitIdx = i; this.beat = n.t; this.render(n.t, true); }
    else this.seek(n.t, true);
    this.renderEdit();
  }
  renderEdit() {
    const n = this.violin[this.editIdx];
    if (!n) return;
    const nm = this.nameOf(n);
    this.q('#pe-title').innerHTML = `${nm.letter} <small>not ${this.editIdx + 1} dari ${this.violin.length} · birama ${n.n}${n.custom ? ' · ✎ jarimu' : ''}</small>`;
    this.renderMeasureWish(n);
    const same = this.violin.filter((v) => v.m === n.m).length;
    this.q('#pe-all-label').textContent = `Semua ${nm.letter} di lagu ini (${same}×)`;
    const strs = this.q('#pe-str'); strs.replaceChildren();
    STRINGS.forEach((st, si) => {
      const semi = n.m - st.midi;
      const ok = semi === 0 || (semi > 0 && [1, 2, 3, 4].some((f) => positionFor(this.key, si, semi, f)));
      const b = document.createElement('button');
      b.innerHTML = `${st.name}<small>${semi === 0 ? 'lepas' : ok ? '&nbsp;' : '—'}</small>`;
      b.disabled = !ok; b.classList.toggle('on', n.s === si);
      b.addEventListener('click', () => this.pickString(si));
      strs.append(b);
    });
    const fs = this.q('#pe-fing'); fs.replaceChildren();
    for (let f = 0; f <= 4; f++) {
      const p = f === 0 ? (n.semi === 0 ? 0 : null) : (n.semi > 0 ? positionFor(this.key, n.s, n.semi, f) : null);
      const b = document.createElement('button');
      b.innerHTML = `${f === 0 ? '0' : f}<small>${f === 0 ? 'lepas' : p ? 'Pos. ' + ROMAN[p] : '—'}</small>`;
      b.disabled = p == null; b.classList.toggle('on', n.f === f);
      b.addEventListener('click', () => this.applyFingering(n.s, f));
      fs.append(b);
    }
  }
  renderMeasureWish(n) {
    const w = this.measureFingering[n.n] || {};
    this.q('#pe-mtitle').innerHTML = `Seluruh <b>birama ${n.n}</b> — jari lain ikut menyesuaikan${w.p || w.s != null ? ' · <b>✎ pilihanmu</b>' : ''}`;
    const mk = (box, items, cur, set) => {
      box.replaceChildren();
      for (const [val, label] of items) {
        const b = document.createElement('button');
        b.textContent = label; b.classList.toggle('on', cur === val);
        b.addEventListener('click', () => set(val));
        box.append(b);
      }
    };
    const setWish = (k, val) => {
      const cur = { ...(this.measureFingering[n.n] || {}) };
      if (val == null) delete cur[k]; else cur[k] = val;
      if (cur.p == null && cur.s == null) delete this.measureFingering[n.n]; else this.measureFingering[n.n] = cur;
      this.afterFingering();
    };
    mk(this.q('#pe-mpos'), [[null, 'Auto'], ...[1, 2, 3, 4, 5, 6, 7].map((p) => [p, ROMAN[p]])], w.p ?? null, (v) => setWish('p', v));
    mk(this.q('#pe-mstr'), [[null, 'Auto'], ...STRINGS.map((st, si) => [si, st.name])], w.s ?? null, (v) => setWish('s', v));
  }
  pickString(si) {
    const n = this.violin[this.editIdx];
    const semi = n.m - STRINGS[si].midi;
    if (semi === 0) return this.applyFingering(si, 0);
    let best = null, bd = 99;
    for (let f = 1; f <= 4; f++) {
      const p = positionFor(this.key, si, semi, f);
      if (p && Math.abs(p - n.p) < bd) { bd = Math.abs(p - n.p); best = f; }
    }
    if (best) this.applyFingering(si, best);
  }
  editTargets() {
    const n = this.violin[this.editIdx];
    return this.q('#pe-all').checked ? this.violin.map((v, i) => (v.m === n.m ? i : -1)).filter((i) => i >= 0) : [this.editIdx];
  }
  applyFingering(s, f) {
    for (const i of this.editTargets()) {
      const a = this.violin[i].base;
      if (a.s === s && a.f === f) delete this.fingering[i]; else this.fingering[i] = { s, f };
    }
    this.afterFingering();
  }
  // one fingering, the most comfortable one; exercise books print exactly what to play
  style() { return this.lesson?.fingering === 'sheet' ? 'sheet' : 'high'; }
  cons() { return { measures: this.measureFingering || {} }; }
  afterFingering() {
    this.violin = prepareViolin(this.lesson, this.fingering, this.style(), this.cons());
    this.sheet.fingering = { ...this.fingering };
    this.sheet.measureFingering = { ...this.measureFingering };
    this.onSaveFingering?.(this.sheet.id, { fingering: this.sheet.fingering, measureFingering: this.sheet.measureFingering });
    this.render(this.beat, true);
    this.renderEdit();
    this.refreshOverlay();
  }

  bind() {
    const q = this.q;
    q('#lp-go').addEventListener('click', () => this.startLoop());
    q('#lp-off').addEventListener('click', () => { this.opts.loop = false; q('#pr-loopbox').hidden = true; this.syncChips(); this.saveState(); });
    q('#lp-here').addEventListener('click', () => { const n = this.measureAt(this.beat).n; q('#lp-a').value = n; q('#lp-b').value = Math.min(this.measures.length, n + 3); this.syncLoopBox(); });
    this.root.querySelectorAll('#lp-mode button').forEach((b) => b.addEventListener('click', () => {
      this.lpMode = b.dataset.mode;
      const T = this.lesson.tempo;
      if (this.lpMode === 'up') { q('#lp-start').value = Math.round(T * 0.6); q('#lp-end').value = T; }
      if (this.lpMode === 'down') { q('#lp-start').value = T; q('#lp-end').value = Math.round(T * 0.6); }
      this.syncLoopBox();
    }));
    for (const id of ['#lp-a', '#lp-b', '#lp-start', '#lp-end', '#lp-step']) q(id).addEventListener('input', () => this.syncLoopBox());
    q('#pr-editbtn').addEventListener('click', () => (q('#pr-edit').hidden ? this.openEdit() : (q('#pr-edit').hidden = true)));
    q('#pe-done').addEventListener('click', () => { q('#pr-edit').hidden = true; });
    q('#pe-prev').addEventListener('click', () => this.gotoNote(this.editIdx - 1));
    q('#pe-next').addEventListener('click', () => this.gotoNote(this.editIdx + 1));
    q('#pe-all').addEventListener('change', () => this.renderEdit());
    q('#pe-reset').addEventListener('click', () => { for (const i of this.editTargets()) delete this.fingering[i]; this.afterFingering(); });
    q('#pr-close').addEventListener('click', () => this.close());
    q('#pr-play').addEventListener('click', () => this.toggle());
    q('#pr-restart').addEventListener('click', () => {
      const target = this.opts.loop ? this.loopA : 1;
      if (this.waiting) { this.seekMeasure(target); return; }
      this.seekMeasure(target);
    });
    q('#pr-mprev').addEventListener('click', () => this.seekMeasure(this.measureAt(this.beat).n - 1));
    q('#pr-mnext').addEventListener('click', () => this.seekMeasure(this.measureAt(this.beat).n + 1));
    q('#pr-seek').addEventListener('input', (e) => this.seekMeasure(+e.target.value));
    q('#pr-measure').addEventListener('click', () => {
      const v = prompt('Mulai dari birama:', this.measureAt(this.beat).n);
      if (v && +v) this.seekMeasure(+v);
    });
    // tempo: ±1 BPM (hold to repeat), tap the number to type it, or a preset
    const setBpm = (bpm) => this.setRate(Math.round(bpm) / this.lesson.tempo);
    const hold = (btn, dir) => {
      let t1, t2;
      const stop = () => { clearTimeout(t1); clearInterval(t2); };
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        setBpm(this.bpm + dir);
        t1 = setTimeout(() => { t2 = setInterval(() => setBpm(this.bpm + dir), 90); }, 450);
      });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
    };
    hold(q('#pr-slower'), -1);
    hold(q('#pr-faster'), +1);
    q('#pr-bpmbtn').addEventListener('click', () => {
      const lo = Math.ceil(this.lesson.tempo * 0.3), hi = Math.floor(this.lesson.tempo * 1.5);
      const v = prompt(`Tempo (♩ per menit, ${lo}–${hi}). Asli: ${this.lesson.tempo}`, this.bpm);
      const n = v && parseInt(v, 10);
      if (n) setBpm(Math.max(lo, Math.min(hi, n)));
    });
    this.root.querySelectorAll('#pr-presets button').forEach((b) => b.addEventListener('click', () => this.setRate(+b.dataset.rate)));
    q('#pr-zoom').addEventListener('click', () => {
      this.zoom = (this.zoom || 1) >= 2 ? 1 : (this.zoom || 1) + 0.5;
      q('#pr-zoom').textContent = this.zoom === 1 ? '🔍' : '🔍' + this.zoom + '×';
      this.shownKey = null;
      this.render(this.beat, true);
    });
    q('#pr-naming').addEventListener('click', () => {
      this.opts.naming = this.opts.naming === 'angka' ? 'rel' : 'angka';
      this.syncChips(); this.render(this.beat, true); this.saveState();
    });
    this.root.querySelectorAll('[data-opt]').forEach((chip) => chip.addEventListener('click', () => {
      const k = chip.dataset.opt;
      if (k === 'loop') {
        if (this.q('#pr-loopbox').hidden) this.openLoop(); else this.q('#pr-loopbox').hidden = true;
        return;
      } else if (k === 'sheetfinger') {
        const order = ['high', 'min', 'sheet'];
        this.opts.fstyle = order[(order.indexOf(this.style()) + 1) % 3];
        this.violin = prepareViolin(this.lesson, this.fingering, this.style(), this.cons());
        this.render(this.beat, true);
        this.refreshOverlay();
        if (!this.q('#pr-edit').hidden) this.renderEdit();
        this.toast?.(FSTYLE_TOAST[this.style()]);
        this.syncChips(); this.saveState();
      } else if (k === 'wait') {
        this.opts.wait = !this.opts.wait;
        if (this.opts.wait) { this.pause(); this.startWait(); } else this.stopWait();
      } else {
        this.opts[k] = !this.opts[k];
        if (!this.opts[k] && this.playing) { this.pause(); this.play(); }
      }
      this.syncChips();
      this.saveState();
    }));
    window.addEventListener('resize', () => { if (!this.root.hidden) { this.shownKey = null; this.render(this.beat, true); } });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden || this.root.hidden) return;
      this.pause();
      this.stopWait();
      this.synth.stopAll();
      this.syncChips();
    });
  }
}
