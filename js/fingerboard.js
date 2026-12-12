// Interactive violin fingerboard: every note on every string, plus hand positions 1–7.
import { noteName, isAccidental, midiToFreq, playTone } from './audio.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const STRINGS = [
  { name: 'G', midi: 55 },
  { name: 'D', midi: 62 },
  { name: 'A', midi: 69 },
  { name: 'E', midi: 76 },
];
const MAX_SEMI = 24;                     // two octaves above each open string
const MAJOR = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24];
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

const W = 340, NUT_Y = 56, STRING_X = [90, 160, 230, 300], R = 12;
// blend of real string-length spacing and even spacing so high notes stay tappable
const semiY = (n) => NUT_Y + 0.5 * 1000 * (1 - Math.pow(2, -n / 12)) + 0.5 * 34 * n;

/** Semitone range and finger numbers for a hand position (based on the major scale of each string). */
export function positionMap(pos) {
  const fingers = new Map(); // semitone → finger
  const lo = MAJOR[pos] - 1, hi = MAJOR[pos + 3];
  for (let s = lo; s <= hi; s++) {
    let best = 1, bestDist = Infinity;
    for (let f = 1; f <= 4; f++) {
      const dist = Math.abs(MAJOR[pos + f - 1] - s);
      // a note halfway between two fingers: “low 2” between 1 and 2,
      // otherwise the lower finger stretches up (“high 2”, “high 3”)
      if (dist < bestDist || (dist === bestDist && f === 2)) { best = f; bestDist = dist; }
    }
    fingers.set(s, best);
  }
  return { lo, hi, fingers };
}

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

export class Fingerboard {
  constructor({ svg, staff, info, detail, desc, getA4 }) {
    Object.assign(this, { svg, staff, info, detail, desc, getA4 });
    this.position = 1;
    this.naming = 'letter';
    this.accidental = 'sharp';
    this.selected = null;
    this.render();
  }

  set(opts) { Object.assign(this, opts); this.render(); }

  label(midi, octave = false) {
    return noteName(midi, { naming: this.naming, accidental: this.accidental, octave });
  }

  render() {
    const svg = this.svg;
    svg.innerHTML = '';
    const H = semiY(MAX_SEMI) + 30;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    // fingerboard wood (slightly tapered)
    el('path', {
      d: `M 62 ${NUT_Y} L 328 ${NUT_Y} L 334 ${H - 8} L 56 ${H - 8} Z`,
      fill: '#1d1814', stroke: '#3a3029',
    }, svg);
    el('rect', { x: 58, y: NUT_Y - 4, width: 274, height: 7, rx: 2, fill: '#e9dccb' }, svg); // nut

    const pos = this.position ? positionMap(this.position) : null;

    // position band + roman numerals
    if (pos) {
      const y1 = semiY(pos.lo) - 17, y2 = semiY(pos.hi) + 17;
      el('rect', { x: 60, y: y1, width: 272, height: y2 - y1, rx: 10, fill: 'rgba(216,154,82,.13)', stroke: 'rgba(216,154,82,.55)', 'stroke-dasharray': '4 4' }, svg);
    }
    for (let p = 1; p <= 7; p++) {
      const y = semiY(MAJOR[p]);
      const t = el('text', {
        x: 26, y: y + 4, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700,
        fill: this.position === p ? '#d89a52' : '#6d6056',
      }, svg);
      t.textContent = ROMAN[p];
    }
    const head = el('text', { x: 26, y: 18, 'text-anchor': 'middle', 'font-size': 9, fill: '#6d6056' }, svg);
    head.textContent = 'POSISI';

    // strings
    STRING_X.forEach((x, i) => {
      el('line', { x1: x, y1: NUT_Y, x2: x + (i - 1.5) * 4, y2: H - 8, stroke: '#b9a58f', 'stroke-width': 2.4 - i * 0.45, opacity: .8 }, svg);
    });

    // notes
    STRINGS.forEach((str, si) => {
      for (let s = 0; s <= MAX_SEMI; s++) {
        const midi = str.midi + s;
        const x = STRING_X[si] + (s ? (si - 1.5) * 4 * (semiY(s) - NUT_Y) / (H - 8 - NUT_Y) : 0);
        const y = s === 0 ? NUT_Y - 26 : semiY(s);
        const inPos = !pos || s === 0 || (s >= pos.lo && s <= pos.hi);
        const g = el('g', { class: 'note-g' + (inPos ? '' : ' dim') + (this.selected === midi + ':' + si ? ' sel' : '') }, svg);
        g.dataset.midi = midi;
        g.dataset.string = si;
        g.dataset.semi = s;
        const acc = isAccidental(midi);
        el('circle', { class: 'n', cx: x, cy: y, r: R, fill: s === 0 ? '#d89a52' : acc ? '#8a7a6c' : '#f4ece4' }, g);
        const t = el('text', {
          x, y: y + 3.6, 'text-anchor': 'middle', 'font-size': this.label(midi).length > 3 ? 7 : this.label(midi).length > 2 ? 8 : 10,
          'font-weight': 700, fill: '#1b130b', 'pointer-events': 'none',
        }, g);
        t.textContent = this.label(midi);
        if (pos && s > 0 && inPos) {
          const f = pos.fingers.get(s);
          el('circle', { cx: x + R + 3, cy: y - R + 3, r: 6.5, fill: '#d89a52', stroke: '#1d1814', 'stroke-width': 1.5, 'pointer-events': 'none' }, g);
          const ft = el('text', { x: x + R + 3, y: y - R + 6, 'text-anchor': 'middle', 'font-size': 9, 'font-weight': 800, fill: '#1b130b', 'pointer-events': 'none' }, g);
          ft.textContent = f;
        }
      }
      const lbl = el('text', { x: STRING_X[si], y: 14, 'text-anchor': 'middle', 'font-size': 13, 'font-weight': 700, fill: '#a8998b' }, svg);
      lbl.textContent = this.label(str.midi, true);
    });

    svg.onclick = (e) => {
      const g = e.target.closest('.note-g');
      if (!g) return;
      this.select(+g.dataset.midi, +g.dataset.string, +g.dataset.semi);
    };

    this.renderDesc(pos);
  }

  select(midi, si, semi) {
    this.selected = midi + ':' + si;
    this.svg.querySelectorAll('.note-g.sel').forEach((n) => n.classList.remove('sel'));
    this.svg.querySelector(`.note-g[data-midi="${midi}"][data-string="${si}"]`)?.classList.add('sel');
    const freq = midiToFreq(midi, this.getA4());
    playTone(freq, 1.2, 0.22);

    const alt = this.label(midi, true);
    const other = isAccidental(midi)
      ? ' / ' + noteName(midi, { naming: this.naming, accidental: this.accidental === 'sharp' ? 'flat' : 'sharp' })
      : '';
    this.info.textContent = alt + other;
    let fingerTxt;
    if (semi === 0) fingerTxt = 'senar lepas (0)';
    else if (this.position) {
      const pos = positionMap(this.position);
      fingerTxt = semi >= pos.lo && semi <= pos.hi ? `jari ${pos.fingers.get(semi)} di posisi ${this.position}` : 'di luar posisi ini';
    } else fingerTxt = `${semi} semitone dari senar lepas`;
    this.detail.textContent = `Senar ${STRINGS[si].name} · ${fingerTxt} · ${freq.toFixed(1)} Hz`;
    drawStaff(this.staff, midi, this.accidental);
  }

  renderDesc(pos) {
    if (!pos) {
      this.desc.textContent = 'Semua not biola dari senar lepas G3 sampai E7 (2 oktaf per senar). Angka romawi di kiri menunjukkan tempat jari 1 untuk tiap posisi.';
      return;
    }
    const ex = STRINGS[2]; // A string as example
    const notes = [1, 2, 3, 4].map((f) => `${f}=${this.label(ex.midi + MAJOR[this.position + f - 1])}`).join(', ');
    this.desc.textContent =
      `Posisi ${this.position}: jari 1 berada di nada ke-${this.position + 1} dari tangga nada senar. ` +
      `Contoh di senar A → ${notes}. Kotak oranye = jangkauan tangan; jari bisa geser “low/high” setengah nada. ` +
      `Jari 4 biasanya sama dengan senar lepas berikutnya (di posisi 1).`;
  }
}

/** Draw one note on a treble staff. Notes above E6 are drawn an octave lower with “8va”. */
export function drawStaff(svg, midi, accidental = 'sharp') {
  svg.innerHTML = '';
  const LETTER_SHARP = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
  const LETTER_FLAT  = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];
  let m = midi, ottava = false;
  if (m > 88) { m -= 12; ottava = true; }
  const pc = m % 12;
  const letter = (accidental === 'flat' ? LETTER_FLAT : LETTER_SHARP)[pc];
  const step = (Math.floor(m / 12) - 1) * 7 + letter;   // diatonic index, E4 = 30
  const BOTTOM = 66, HS = 4;
  const yOf = (s) => BOTTOM - (s - 30) * HS;

  for (let i = 0; i < 5; i++) el('line', { x1: 8, x2: 142, y1: BOTTOM - i * 8, y2: BOTTOM - i * 8, stroke: 'currentColor', 'stroke-width': 1 }, svg);
  const clef = el('text', { x: 10, y: 72, 'font-size': 46, fill: 'currentColor', 'font-family': '"Apple Symbols","Noto Music","Bravura","Segoe UI Symbol",serif' }, svg);
  clef.textContent = '𝄞';

  const x = 92;
  for (let s = 28; s >= step; s -= 2) el('line', { x1: x - 11, x2: x + 11, y1: yOf(s), y2: yOf(s), stroke: 'currentColor' }, svg);
  for (let s = 40; s <= step; s += 2) el('line', { x1: x - 11, x2: x + 11, y1: yOf(s), y2: yOf(s), stroke: 'currentColor' }, svg);

  const y = yOf(step);
  el('ellipse', { cx: x, cy: y, rx: 5.6, ry: 4.1, transform: `rotate(-20 ${x} ${y})`, fill: 'currentColor' }, svg);
  // stem: up if below middle line (B4 = step 34)
  if (step < 34) el('line', { x1: x + 5.2, x2: x + 5.2, y1: y - 1, y2: y - 28, stroke: 'currentColor', 'stroke-width': 1.3 }, svg);
  else el('line', { x1: x - 5.2, x2: x - 5.2, y1: y + 1, y2: y + 28, stroke: 'currentColor', 'stroke-width': 1.3 }, svg);

  if (isAccidental(m)) {
    const a = el('text', { x: x - 18, y: y + 5, 'font-size': 16, 'text-anchor': 'middle', fill: 'currentColor' }, svg);
    a.textContent = accidental === 'flat' ? '♭' : '♯';
  }
  if (ottava) {
    const o = el('text', { x: x + 8, y: 10, 'font-size': 10, 'font-style': 'italic', 'font-weight': 700, fill: 'currentColor' }, svg);
    o.textContent = '8va';
  }
}
