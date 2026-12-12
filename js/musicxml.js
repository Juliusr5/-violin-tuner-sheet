// MusicXML (uncompressed .musicxml / .xml) → Alung lesson format.
// Lesson: { format:'alung-lesson', title, tempo, key, measures:[{n,t,beats}], parts:{ violin:[], vocal:[], piano:[] } }
// Note times (t) and durations (d) are in quarter-note beats from the start of the song.

const STEP_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// circle of fifths → our key ids (major); minor keys map to their relative major
const FIFTHS = { '-5': 'Db', '-4': 'Ab', '-3': 'Eb', '-2': 'Bb', '-1': 'F', 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'Fs', 7: 'Db' };

const txt = (el, sel) => el.querySelector(sel)?.textContent?.trim();

function classify(name) {
  const n = (name || '').toLowerCase();
  if (/viol(in|ino)|biola|vln|fiddle/.test(n)) return 'violin';
  if (/voice|vocal|vok|sopran|alto|tenor|melod|lead|singer|vox/.test(n)) return 'vocal';
  return 'piano';
}

export function parseMusicXML(xmlText, fallbackTitle = 'Lagu') {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('File MusicXML tidak valid');
  if (doc.documentElement.nodeName === 'score-timewise') throw new Error('MusicXML “timewise” belum didukung, export ulang sebagai partwise');

  const title = txt(doc, 'work > work-title') || txt(doc, 'movement-title') || fallbackTitle;
  const names = {};
  doc.querySelectorAll('part-list > score-part').forEach((sp) => {
    names[sp.getAttribute('id')] = txt(sp, 'part-name') || txt(sp, 'part-abbreviation') || '';
  });
  const partEls = [...doc.querySelectorAll('score > part, score-partwise > part')];
  if (!partEls.length) throw new Error('Tidak ada part di MusicXML');

  // pick the violin part: by name, otherwise the first part
  let roles = partEls.map((p) => classify(names[p.getAttribute('id')]));
  if (!roles.includes('violin')) roles[0] = 'violin';
  else roles = roles.map((r, i) => (r === 'violin' && roles.indexOf('violin') !== i ? 'piano' : r));

  let tempo = null, keyId = null;
  const parts = { violin: [], vocal: [], piano: [] };
  let measures = [];

  partEls.forEach((partEl, pi) => {
    const role = roles[pi];
    let divisions = 1, beats = 4, t = 0;
    const mlist = [];
    const lastOnset = {}; // voice → onset of previous note (for <chord/>)
    const openTies = {};  // midi → note object waiting for tie stop
    partEl.querySelectorAll(':scope > measure').forEach((mEl, mi) => {
      const mStart = t;
      let cursor = 0, maxCursor = 0;
      for (const el of mEl.children) {
        switch (el.nodeName) {
          case 'attributes': {
            const dv = txt(el, 'divisions'); if (dv) divisions = +dv;
            const b = txt(el, 'time > beats'), bt = txt(el, 'time > beat-type');
            if (b && bt) beats = (+b.split('+').reduce((a, x) => a + +x, 0)) * 4 / +bt;
            const f = txt(el, 'key > fifths');
            if (f != null && keyId == null && role === 'violin') {
              const mode = txt(el, 'key > mode');
              const ff = +f;
              keyId = FIFTHS[ff] ?? 'C';
              if (mode === 'minor') keyId = FIFTHS[ff] ?? 'C'; // relative major shares the signature
            }
            break;
          }
          case 'direction': case 'sound': {
            const s = el.nodeName === 'sound' ? el : el.querySelector('sound');
            if (s?.getAttribute('tempo') && tempo == null) tempo = +s.getAttribute('tempo');
            const pm = el.querySelector('metronome per-minute');
            if (pm && tempo == null) tempo = +pm.textContent;
            break;
          }
          case 'backup': cursor -= +txt(el, 'duration') / divisions; break;
          case 'forward': cursor += +txt(el, 'duration') / divisions; maxCursor = Math.max(maxCursor, cursor); break;
          case 'note': {
            if (el.querySelector('grace') || el.querySelector('cue')) break;
            const dur = (+txt(el, 'duration') || 0) / divisions;
            const isChord = !!el.querySelector('chord');
            const voice = txt(el, 'voice') || '1';
            const onset = isChord ? (lastOnset[voice] ?? cursor) : cursor;
            if (!isChord) { lastOnset[voice] = cursor; cursor += dur; maxCursor = Math.max(maxCursor, cursor); }
            if (el.querySelector('rest')) break;
            const step = txt(el, 'pitch > step');
            if (!step) break;
            const midi = (+txt(el, 'pitch > octave') + 1) * 12 + STEP_PC[step] + Math.round(+(txt(el, 'pitch > alter') || 0));
            const ties = [...el.querySelectorAll('tie')].map((x) => x.getAttribute('type'));
            const at = +(mStart + onset).toFixed(4);
            if (ties.includes('stop') && openTies[midi]) {
              // extend the earlier note instead of adding a new attack
              const prev = openTies[midi];
              prev.d = +(prev.d + dur).toFixed(4);
              if (!ties.includes('start')) delete openTies[midi];
              break;
            }
            const note = { t: at, d: +dur.toFixed(4), m: midi, n: mi + 1 };
            if (role === 'violin') {
              const fg = txt(el, 'technical fingering');
              if (fg != null && /^\d$/.test(fg)) note.f = +fg;
              const sn = txt(el, 'technical string');
              if (sn) note.s = 4 - +sn; // MusicXML: 1 = highest string (E)
              if (el.querySelector('technical up-bow')) note.b = 'up';
              if (el.querySelector('technical down-bow')) note.b = 'down';
            }
            if (ties.includes('start')) openTies[midi] = note;
            parts[role].push(note);
            break;
          }
        }
      }
      const len = Math.max(maxCursor, beats);
      mlist.push({ n: mi + 1, t: +mStart.toFixed(4), beats: +len.toFixed(4) });
      t = mStart + len;
    });
    if (pi === 0 || mlist.length > measures.length) measures = mlist;
  });

  for (const k in parts) parts[k].sort((a, b) => a.t - b.t || a.m - b.m);
  // keep only the top line of any violin double stops
  parts.violin = parts.violin.filter((n, i, a) => !(a[i + 1] && a[i + 1].t === n.t && a[i + 1].m > n.m));
  if (!parts.violin.length) throw new Error('Tidak ditemukan not biola di file ini');
  return { format: 'alung-lesson', version: 1, title, tempo: tempo || 90, key: keyId || 'C', measures, parts };
}
