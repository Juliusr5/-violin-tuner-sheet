// Interactive violin fingerboard: every note on every string, hand positions 1–7,
// and movable-do (solmisasi relatif, “Do = G”) with the finger pattern for each key.
import { noteName, isAccidental, midiToFreq, playTone } from './audio.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const STRINGS = [
  { name: 'G', midi: 55, letter: 4 },
  { name: 'D', midi: 62, letter: 1 },
  { name: 'A', midi: 69, letter: 5 },
  { name: 'E', midi: 76, letter: 2 },
];
const MAX_SEMI = 24;                     // two octaves above each open string
const MAJOR = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24];
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

// Major keys: tonic pitch class, tonic letter, key signature (+ sharps / − flats)
export const KEYS = {
  C:  { pc: 0,  letter: 0, sig: 0,  label: 'C' },
  G:  { pc: 7,  letter: 4, sig: 1,  label: 'G' },
  D:  { pc: 2,  letter: 1, sig: 2,  label: 'D' },
  A:  { pc: 9,  letter: 5, sig: 3,  label: 'A' },
  E:  { pc: 4,  letter: 2, sig: 4,  label: 'E' },
  B:  { pc: 11, letter: 6, sig: 5,  label: 'B' },
  Fs: { pc: 6,  letter: 3, sig: 6,  label: 'F♯' },
  F:  { pc: 5,  letter: 3, sig: -1, label: 'F' },
  Bb: { pc: 10, letter: 6, sig: -2, label: 'B♭' },
  Eb: { pc: 3,  letter: 2, sig: -3, label: 'E♭' },
  Ab: { pc: 8,  letter: 5, sig: -4, label: 'A♭' },
  Db: { pc: 1,  letter: 1, sig: -5, label: 'D♭' },
};
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];  // B E A D G C F

const SOLF_REL = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'];
const SOLF_UP = ['Di', 'Ri', null, 'Fi', 'Sel', 'Li', null];   // raised degree
const SOLF_DOWN = [null, 'Ra', 'Me', null, 'Se', 'Le', 'Sa'];  // lowered degree
const ACC = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' };

/** Alteration (−1/0/+1) that the key signature puts on a letter. */
function keyAlter(key, letter) {
  if (key.sig > 0) return SHARP_ORDER.slice(0, key.sig).includes(letter) ? 1 : 0;
  if (key.sig < 0) return FLAT_ORDER.slice(0, -key.sig).includes(letter) ? -1 : 0;
  return 0;
}

/**
 * Spell a midi note inside a key.
 * → { letter, alter, octave, degree (0–6), chroma: 0 | +1 (raised) | −1 (lowered) }
 */
export function spellInKey(midi, key) {
  const rel = ((midi - key.pc) % 12 + 12) % 12;
  let degree = MAJOR.slice(0, 7).indexOf(rel), chroma = 0;
  if (degree < 0) {
    // usual chromatic spelling: ♯4 (Fi) and ♭7 (Sa) in every key; sharp keys raise (Di, Ri, Sel),
    // flat keys lower (Ra, Me, Le)
    const flat = rel === 10 || (rel !== 6 && key.sig < 0);
    if (flat) { degree = MAJOR.slice(0, 7).indexOf((rel + 1) % 12); chroma = -1; }
    else { degree = MAJOR.slice(0, 7).indexOf(rel - 1); chroma = 1; }
  }
  const letter = (key.letter + degree) % 7;
  // octave from the letter, so B♯/C♭ land in the right octave
  let octave = Math.floor(midi / 12) - 1;
  let alter = midi - ((octave + 1) * 12 + LETTER_PC[letter]);
  if (alter > 6) { alter -= 12; octave += 1; }
  if (alter < -6) { alter += 12; octave -= 1; }
  return { letter, alter, octave, degree, chroma };
}

function spellPlain(midi, accidental) {
  const pc = midi % 12;
  const letter = (accidental === 'flat' ? [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6] : [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6])[pc];
  return { letter, alter: pc - LETTER_PC[letter], octave: Math.floor(midi / 12) - 1 };
}

/** Position map without a key: based on the major scale of each open string. */
export function positionMap(pos) {
  const fingers = new Map(); // semitone → finger
  const lo = MAJOR[pos] - 1, hi = MAJOR[pos + 3];
  for (let s = lo; s <= hi; s++) {
    let best = 1, bestDist = Infinity;
    for (let f = 1; f <= 4; f++) {
      const dist = Math.abs(MAJOR[pos + f - 1] - s);
      // halfway between two fingers: “low 2” between 1 and 2, otherwise the lower finger stretches up
      if (dist < bestDist || (dist === bestDist && f === 2)) { best = f; bestDist = dist; }
    }
    fingers.set(s, best);
  }
  return { lo, hi, fingers };
}

/**
 * Position map in a key, per string. In position p, finger f plays the note whose letter is
 * (p + f − 1) letters above the open string, with the key's sharps/flats.
 */
export function keyPositionMap(pos, key, str) {
  const fingers = new Map();
  const openStep = Math.floor(str.midi / 12) * 7 + str.letter; // diatonic index (octave-relative)
  const semis = [];
  for (let f = 1; f <= 4; f++) {
    const step = openStep + pos + f - 1;
    const letter = step % 7;
    const midi = Math.floor(step / 7) * 12 + LETTER_PC[letter] + keyAlter(key, letter);
    const s = midi - str.midi;
    semis.push(s);
    fingers.set(s, f);
  }
  let lo = semis[0];
  // 1st position: scale notes between the open string and finger 1 are played with a “low 1”
  // (e.g. G♯ on the G string in E major, D♯ on the D string in F♯ major)
  if (pos === 1) {
    for (let s = semis[0] - 1; s >= 1; s--) {
      if (MAJOR.slice(0, 7).includes(((str.midi + s - key.pc) % 12 + 12) % 12)) { fingers.set(s, 1); lo = s; }
    }
  }
  return { lo, hi: semis[3], fingers, semis };
}

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

const W = 340, NUT_Y = 56, STRING_X = [90, 160, 230, 300], R = 12;
// blend of real string-length spacing and even spacing so high notes stay tappable
const semiY = (n) => NUT_Y + 0.5 * 1000 * (1 - Math.pow(2, -n / 12)) + 0.5 * 34 * n;

export class Fingerboard {
  constructor({ svg, staff, info, detail, desc, getA4 }) {
    Object.assign(this, { svg, staff, info, detail, desc, getA4 });
    this.position = 1;
    this.naming = 'rel';
    this.accidental = 'sharp';
    this.key = 'C';            // 'none' = chromatic, no Do
    this.selected = null;
  }

  set(opts) { Object.assign(this, opts); this.render(); }

  get keyObj() { return this.key === 'none' ? null : KEYS[this.key]; }

  /** Letter name (with octave) spelled correctly for the current key. */
  letterName(midi, octave = true) {
    const k = this.keyObj;
    const sp = k ? spellInKey(midi, k) : spellPlain(midi, this.accidental);
    return LETTERS[sp.letter] + ACC[sp.alter] + (octave ? sp.octave : '');
  }

  /** Relative solfège / number for the current key (Do = tonic). */
  relName(midi, kind = 'rel') {
    const sp = spellInKey(midi, this.keyObj || KEYS.C);
    if (kind === 'angka') return String(sp.degree + 1) + (sp.chroma > 0 ? '♯' : sp.chroma < 0 ? '♭' : '');
    if (sp.chroma > 0) return SOLF_UP[sp.degree];
    if (sp.chroma < 0) return SOLF_DOWN[sp.degree];
    return SOLF_REL[sp.degree];
  }

  inScale(midi) {
    const k = this.keyObj;
    return !k || MAJOR.slice(0, 7).includes(((midi - k.pc) % 12 + 12) % 12);
  }

  label(midi, octave = false) {
    switch (this.naming) {
      case 'rel': case 'angka': return this.relName(midi, this.naming);
      case 'solfege': return noteName(midi, { naming: 'solfege', accidental: this.keyObj ? (this.keyObj.sig < 0 ? 'flat' : 'sharp') : this.accidental, octave });
      default: return this.letterName(midi, octave);
    }
  }

  posFor(si) {
    if (!this.position) return null;
    return this.keyObj ? keyPositionMap(this.position, this.keyObj, STRINGS[si]) : positionMap(this.position);
  }

  render() {
    const svg = this.svg;
    svg.innerHTML = '';
    const H = semiY(MAX_SEMI) + 30;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    el('path', { d: `M 62 ${NUT_Y} L 328 ${NUT_Y} L 334 ${H - 8} L 56 ${H - 8} Z`, fill: '#1d1814', stroke: '#3a3029' }, svg);
    el('rect', { x: 58, y: NUT_Y - 4, width: 274, height: 7, rx: 2, fill: '#e9dccb' }, svg); // nut

    const maps = STRINGS.map((_, si) => this.posFor(si));

    // position band (covers every string's reach)
    if (this.position) {
      const lo = Math.min(...maps.map((m) => m.lo)), hi = Math.max(...maps.map((m) => m.hi));
      const y1 = semiY(lo) - 17, y2 = semiY(hi) + 17;
      el('rect', { x: 60, y: y1, width: 272, height: y2 - y1, rx: 10, fill: 'rgba(216,154,82,.13)', stroke: 'rgba(216,154,82,.55)', 'stroke-dasharray': '4 4' }, svg);
    }
    for (let p = 1; p <= 7; p++) {
      const t = el('text', { x: 26, y: semiY(MAJOR[p]) + 4, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: this.position === p ? '#d89a52' : '#6d6056' }, svg);
      t.textContent = ROMAN[p];
    }
    el('text', { x: 26, y: 18, 'text-anchor': 'middle', 'font-size': 9, fill: '#6d6056' }, svg).textContent = 'POSISI';

    STRING_X.forEach((x, i) => {
      el('line', { x1: x, y1: NUT_Y, x2: x + (i - 1.5) * 4, y2: H - 8, stroke: '#b9a58f', 'stroke-width': 2.4 - i * 0.45, opacity: .8 }, svg);
    });

    const k = this.keyObj;
    STRINGS.forEach((str, si) => {
      const pos = maps[si];
      for (let s = 0; s <= MAX_SEMI; s++) {
        const midi = str.midi + s;
        const x = STRING_X[si] + (s ? (si - 1.5) * 4 * (semiY(s) - NUT_Y) / (H - 8 - NUT_Y) : 0);
        const y = s === 0 ? NUT_Y - 26 : semiY(s);
        const scale = this.inScale(midi);
        const finger = pos && s > 0 ? pos.fingers.get(s) : undefined;
        // with a key: only scale notes; in a position: only the notes the hand reaches
        let visible = k ? scale : true;
        if (pos && s > 0) visible = visible && (k ? finger !== undefined : s >= pos.lo && s <= pos.hi);
        const isDo = k && ((midi - k.pc) % 12 + 12) % 12 === 0;

        const g = el('g', { class: 'note-g' + (visible ? '' : ' dim') + (this.selected === midi + ':' + si ? ' sel' : '') }, svg);
        g.dataset.midi = midi; g.dataset.string = si; g.dataset.semi = s;
        const fill = isDo ? '#4cc38a' : s === 0 ? '#d89a52' : (k ? !scale : isAccidental(midi)) ? '#8a7a6c' : '#f4ece4';
        el('circle', { class: 'n', cx: x, cy: y, r: R, fill }, g);
        const text = this.label(midi);
        el('text', {
          x, y: y + 3.6, 'text-anchor': 'middle', 'font-size': text.length > 3 ? 7 : text.length > 2 ? 8 : 10,
          'font-weight': 700, fill: '#1b130b', 'pointer-events': 'none',
        }, g).textContent = text;
        if (finger !== undefined && visible) {
          el('circle', { cx: x + R + 3, cy: y - R + 3, r: 6.5, fill: '#d89a52', stroke: '#1d1814', 'stroke-width': 1.5, 'pointer-events': 'none' }, g);
          el('text', { x: x + R + 3, y: y - R + 6, 'text-anchor': 'middle', 'font-size': 9, 'font-weight': 800, fill: '#1b130b', 'pointer-events': 'none' }, g).textContent = finger;
        }
      }
      el('text', { x: STRING_X[si], y: 14, 'text-anchor': 'middle', 'font-size': 13, 'font-weight': 700, fill: '#a8998b' }, svg)
        .textContent = this.letterName(str.midi);
    });

    svg.onclick = (e) => {
      const g = e.target.closest('.note-g');
      if (g) this.select(+g.dataset.midi, +g.dataset.string, +g.dataset.semi);
    };

    this.renderDesc(maps);
    if (!this.selected) drawStaff(this.staff, null, this.keyObj);
  }

  select(midi, si, semi) {
    this.selected = midi + ':' + si;
    this.svg.querySelectorAll('.note-g.sel').forEach((n) => n.classList.remove('sel'));
    this.svg.querySelector(`.note-g[data-midi="${midi}"][data-string="${si}"]`)?.classList.add('sel');
    const freq = midiToFreq(midi, this.getA4());
    playTone(freq, 1.2, 0.22);

    const k = this.keyObj;
    const letter = this.letterName(midi);
    this.info.textContent = k
      ? `${this.relName(midi)} (${this.relName(midi, 'angka')}) · ${letter}`
      : `${letter}${this.naming === 'solfege' ? ' · ' + this.label(midi) : ''}`;

    const pos = this.posFor(si);
    let fingerTxt;
    if (semi === 0) fingerTxt = 'senar lepas (0)';
    else if (pos) fingerTxt = pos.fingers.has(semi) && (!k || this.inScale(midi))
      ? `jari ${pos.fingers.get(semi)} di posisi ${this.position}` : 'di luar posisi ini';
    else fingerTxt = `${semi} semitone dari senar lepas`;
    const keyTxt = k ? `Do = ${k.label}${this.inScale(midi) ? '' : ' (bukan nada tangga nada)'} · ` : '';
    this.detail.textContent = `${keyTxt}Senar ${STRINGS[si].name} · ${fingerTxt} · ${freq.toFixed(1)} Hz`;
    drawStaff(this.staff, midi, k, this.accidental);
  }

  renderDesc(maps) {
    const k = this.keyObj;
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    let html = '';
    if (k) {
      const scale = MAJOR.slice(0, 8).map((s) => this.letterName(60 + k.pc + s, false));
      const sig = k.sig === 0 ? 'tanpa kres/mol' : k.sig > 0 ? `${k.sig} kres (♯)` : `${-k.sig} mol (♭)`;
      html += `<b>Do = ${k.label}</b> (${sig}): ${scale.map((n, i) => `${esc(n)}=${SOLF_REL[i % 7]}`).join(' · ')}<br>`;
    }
    if (!this.position) {
      html += k
        ? 'Semua nada tangga nada di papan jari. Lingkaran hijau = Do. Pilih posisi untuk melihat nomor jari.'
        : 'Semua not biola dari senar lepas G3 sampai E7 (2 oktaf per senar). Angka romawi di kiri = tempat jari 1 tiap posisi.';
      this.desc.innerHTML = html;
      return;
    }
    if (k) {
      html += `<b>Pola jari posisi ${this.position}</b> (‿ = jari rapat/setengah nada, – = renggang/satu nada):`;
      html += '<ul class="pattern">';
      STRINGS.forEach((str, si) => {
        const m = maps[si];
        let row = '';
        for (let f = 1; f <= 4; f++) {
          const note = this.label(str.midi + m.semis[f - 1]);
          if (f > 1) row += m.semis[f - 1] - m.semis[f - 2] === 1 ? ' ‿ ' : ' – ';
          row += `<span class="pf">${f}</span>${esc(note)}`;
        }
        const low1 = this.position === 1 && m.lo === 1 && m.semis[0] === 2
          ? ` <i>(+ ${esc(this.label(str.midi + 1))} pakai jari 1 rendah)</i>` : '';
        const high = m.semis[3] - m.semis[0] > 5 ? ' <i>(jari 4 direntangkan)</i>' : '';
        row += low1 + high;
        html += `<li><b>${STRINGS[si].name}:</b> ${row}</li>`;
      });
      html += '</ul>';
    } else {
      const notes = [1, 2, 3, 4].map((f) => `${f}=${esc(this.label(69 + MAJOR[this.position + f - 1]))}`).join(', ');
      html += `Posisi ${this.position}: jari 1 di nada ke-${this.position + 1} dari tangga nada senar. Contoh senar A → ${notes}. ` +
        'Kotak oranye = jangkauan tangan; jari bisa geser “low/high” setengah nada. Pilih “Do =” untuk pola jari sesuai nada dasar.';
    }
    this.desc.innerHTML = html;
  }
}

/** Treble staff with key signature and one note. Notes above E6 are drawn an octave lower with “8va”. */
export function drawStaff(svg, midi, key = null, accidental = 'sharp') {
  svg.innerHTML = '';
  const BOTTOM = 66, HS = 4;
  const yOf = (s) => BOTTOM - (s - 30) * HS;   // diatonic index, E4 = 30

  for (let i = 0; i < 5; i++) el('line', { x1: 6, x2: 144, y1: BOTTOM - i * 8, y2: BOTTOM - i * 8, stroke: 'currentColor', 'stroke-width': 1 }, svg);
  el('text', { x: 6, y: 72, 'font-size': 46, fill: 'currentColor', 'font-family': '"Apple Symbols","Noto Music","Bravura","Segoe UI Symbol",serif' }, svg).textContent = '𝄞';

  // key signature
  if (key && key.sig) {
    const sharpSteps = [38, 35, 39, 36, 33, 37, 34], flatSteps = [34, 37, 33, 36, 32, 35, 31];
    const n = Math.abs(key.sig);
    for (let i = 0; i < n; i++) {
      const st = key.sig > 0 ? sharpSteps[i] : flatSteps[i];
      el('text', { x: 36 + i * 7, y: yOf(st) + (key.sig > 0 ? 4 : 3), 'font-size': 13, 'text-anchor': 'middle', fill: 'currentColor' }, svg)
        .textContent = key.sig > 0 ? '♯' : '♭';
    }
  }
  if (midi == null) return;

  let m = midi, ottava = false;
  if (m > 88) { m -= 12; ottava = true; }
  const sp = key ? spellInKey(m, key) : spellPlain(m, accidental);
  const step = (sp.octave) * 7 + sp.letter;
  const x = 112;

  for (let s = 28; s >= step; s -= 2) el('line', { x1: x - 11, x2: x + 11, y1: yOf(s), y2: yOf(s), stroke: 'currentColor' }, svg);
  for (let s = 40; s <= step; s += 2) el('line', { x1: x - 11, x2: x + 11, y1: yOf(s), y2: yOf(s), stroke: 'currentColor' }, svg);

  const y = yOf(step);
  el('ellipse', { cx: x, cy: y, rx: 5.6, ry: 4.1, transform: `rotate(-20 ${x} ${y})`, fill: 'currentColor' }, svg);
  if (step < 34) el('line', { x1: x + 5.2, x2: x + 5.2, y1: y - 1, y2: y - 28, stroke: 'currentColor', 'stroke-width': 1.3 }, svg);
  else el('line', { x1: x - 5.2, x2: x - 5.2, y1: y + 1, y2: y + 28, stroke: 'currentColor', 'stroke-width': 1.3 }, svg);

  // accidental only when it differs from the key signature
  const sigAlter = key ? keyAlter(key, sp.letter) : 0;
  if (sp.alter !== sigAlter) {
    el('text', { x: x - 16, y: y + 5, 'font-size': 15, 'text-anchor': 'middle', fill: 'currentColor' }, svg)
      .textContent = sp.alter === 0 ? '♮' : ACC[sp.alter];
  }
  if (ottava) {
    el('text', { x: x + 8, y: 10, 'font-size': 10, 'font-style': 'italic', 'font-weight': 700, fill: 'currentColor' }, svg).textContent = '8va';
  }
}
