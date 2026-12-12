import { freqToMidi, midiToFreq, noteName, playTone, getAudioContext } from './audio.js';
import { Tuner } from './tuner.js';
import { Metronome, TapTempo, tempoName } from './metronome.js';
import { Fingerboard } from './fingerboard.js';
import * as lib from './library.js';
import { PdfViewer, makeThumbnail } from './viewer.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ---------- settings ----------
const settings = Object.assign(
  { a4: 440, target: 'auto', bpm: 90, beats: 4, sub: 1, sound: 'click', vol: 80, position: 1, naming: 'rel', accidental: 'sharp', key: 'C' },
  JSON.parse(localStorage.getItem('alung-settings') || '{}'),
);
const save = () => localStorage.setItem('alung-settings', JSON.stringify(settings));

function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------- screen wake lock (keeps screen on while tuning / metronome / reading) ----------
let wakeLock = null;
async function updateWakeLock() {
  const want = tuner.running || metro.running || !$('#viewer').hidden;
  try {
    if (want && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { /* not supported / denied */ }
}

// ---------- tabs ----------
$$('.tab').forEach((tab) => tab.addEventListener('click', () => {
  $$('.tab').forEach((t) => t.classList.toggle('active', t === tab));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === tab.dataset.view));
  window.scrollTo(0, 0);
}));

// =====================================================================
// TUNER
// =====================================================================
const STRING_MIDI = [55, 62, 69, 76];
const gauge = $('.gauge');
const needle = $('#needle');
let shownCents = 0;
let lastTarget = 69;

(function drawTicks() {
  const g = $('#gauge-ticks');
  for (let c = -50; c <= 50; c += 5) {
    const a = (c / 50) * 80 * Math.PI / 180;
    const major = c % 25 === 0;
    const r1 = 106, r2 = major ? 92 : 99;
    const x1 = 150 + r1 * Math.sin(a), y1 = 160 - r1 * Math.cos(a);
    const x2 = 150 + r2 * Math.sin(a), y2 = 160 - r2 * Math.cos(a);
    g.insertAdjacentHTML('beforeend',
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#a8998b" stroke-width="${major ? 2 : 1}" opacity="${major ? .9 : .5}"/>`);
  }
})();

function setNeedle(cents) {
  const clamped = Math.max(-50, Math.min(50, cents));
  needle.style.transform = `rotate(${(clamped / 50) * 80}deg)`;
}

function renderNoteName(midi) {
  const n = noteName(midi, { octave: false });
  const oct = Math.floor(midi / 12) - 1;
  return n.replace('♯', '<sup>♯</sup>') + `<sub>${oct}</sub>`;
}

function onPitch(r) {
  const readout = $('#readout'), hint = $('#tune-hint');
  if (!r) {
    $('#note-name').textContent = '–';
    $('#cents').textContent = 'Gesek senar dengan mantap…';
    $('#freq').innerHTML = '&nbsp;';
    hint.innerHTML = '&nbsp;';
    hint.className = 'hint';
    readout.className = 'readout';
    gauge.classList.remove('in-tune');
    shownCents = 0;
    setNeedle(0);
    return;
  }
  const midi = freqToMidi(r.freq, settings.a4);
  let target;
  if (settings.target === 'chromatic') target = Math.round(midi);
  else if (settings.target === 'auto') target = STRING_MIDI.reduce((a, b) => (Math.abs(b - midi) < Math.abs(a - midi) ? b : a));
  else target = +settings.target;
  lastTarget = target;

  const cents = (midi - target) * 100;
  shownCents += (cents - shownCents) * 0.35;
  setNeedle(shownCents);

  const abs = Math.abs(cents);
  const detected = Math.round(midi);
  $('#note-name').innerHTML = renderNoteName(target);
  $('#cents').textContent = (cents >= 0 ? '+' : '−') + Math.abs(cents).toFixed(0) + ' sen' +
    (detected !== target ? ` · terdengar ${noteName(detected)}` : '');
  $('#freq').textContent = `${r.freq.toFixed(1)} Hz (target ${midiToFreq(target, settings.a4).toFixed(1)} Hz)`;

  const inTune = abs < 5;
  readout.className = 'readout' + (inTune ? ' in-tune' : abs < 15 ? ' close' : '');
  gauge.classList.toggle('in-tune', inTune);
  if (inTune) { hint.textContent = '✓ Pas!'; hint.className = 'hint ok'; }
  else if (cents < 0) { hint.textContent = '↑ Terlalu rendah — kencangkan senar'; hint.className = 'hint up'; }
  else { hint.textContent = '↓ Terlalu tinggi — kendurkan senar'; hint.className = 'hint down'; }
}

const tuner = new Tuner(onPitch);

$('#tuner-toggle').addEventListener('click', async () => {
  const btn = $('#tuner-toggle');
  if (tuner.running) {
    tuner.stop();
    btn.textContent = '🎤 Mulai';
    onPitch(null);
    $('#cents').textContent = 'Tekan “Mulai” lalu gesek senar';
    $('#tuner-status').textContent = '';
  } else {
    try {
      await tuner.start();
      btn.textContent = '⏹ Berhenti';
      onPitch(null);
      $('#tuner-status').textContent = 'Mendengarkan… dekatkan iPhone ke biola.';
    } catch (e) {
      console.error(e);
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      $('#tuner-status').textContent = denied
        ? 'Izin mikrofon ditolak. Buka Pengaturan iPhone › Safari › Mikrofon, lalu izinkan.'
        : (e.message || 'Mikrofon tidak bisa dibuka.');
      toast('Mikrofon tidak bisa dibuka');
    }
  }
  updateWakeLock();
});

function setTarget(t) {
  settings.target = t; save();
  $$('.string-select .seg').forEach((b) => {
    const on = b.dataset.target === t;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', on);
  });
}
$$('.string-select .seg').forEach((b) => b.addEventListener('click', () => {
  setTarget(b.dataset.target);
  if (!tuner.running && STRING_MIDI.includes(+b.dataset.target)) {
    $('#note-name').innerHTML = renderNoteName(+b.dataset.target);
  }
}));
setTarget(settings.target);

function setA4(v) {
  settings.a4 = Math.max(430, Math.min(450, v)); save();
  $('#a4-val').textContent = settings.a4;
}
$('#a4-down').addEventListener('click', () => setA4(settings.a4 - 1));
$('#a4-up').addEventListener('click', () => setA4(settings.a4 + 1));
setA4(settings.a4);

$('#ref-tone').addEventListener('click', () => {
  const t = STRING_MIDI.includes(+settings.target) ? +settings.target : lastTarget;
  playTone(midiToFreq(t, settings.a4), 2.2, 0.3);
  toast('Nada ' + noteName(t) + ' (' + midiToFreq(t, settings.a4).toFixed(1) + ' Hz)');
});

// =====================================================================
// METRONOME
// =====================================================================
const dots = $('#beat-dots');
function buildDots() {
  dots.innerHTML = '';
  for (let i = 0; i < metro.beatsPerBar; i++) {
    const d = document.createElement('div');
    d.className = 'beat' + (i === 0 && metro.beatsPerBar > 1 ? ' accent' : '');
    dots.appendChild(d);
  }
}
const metro = new Metronome((b) => {
  const all = dots.children;
  if (!b) { [...all].forEach((d) => d.classList.remove('on')); return; }
  if (b.sub !== 0) return;
  [...all].forEach((d, i) => d.classList.toggle('on', i === b.beat));
  setTimeout(() => all[b.beat]?.classList.remove('on'), Math.min(120, 30000 / metro.bpm));
});

function setBpm(v) {
  metro.bpm = settings.bpm = Math.max(30, Math.min(240, Math.round(v))); save();
  $('#bpm-val').textContent = metro.bpm;
  $('#tempo-name').textContent = tempoName(metro.bpm);
  $('#bpm-slider').value = metro.bpm;
  $('#viewer-metro-label').textContent = metro.running ? metro.bpm + ' BPM' : 'Metronom';
}

// press-and-hold to change quickly
function holdRepeat(btn, fn) {
  let t1, t2;
  const stop = () => { clearTimeout(t1); clearInterval(t2); };
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    fn();
    t1 = setTimeout(() => { t2 = setInterval(fn, 70); }, 400);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, stop));
}
holdRepeat($('#bpm-down'), () => setBpm(metro.bpm - 1));
holdRepeat($('#bpm-up'), () => setBpm(metro.bpm + 1));
$('#bpm-slider').addEventListener('input', (e) => setBpm(+e.target.value));

$('#beats-per-bar').addEventListener('change', (e) => { metro.beatsPerBar = settings.beats = +e.target.value; metro.beat %= metro.beatsPerBar; save(); buildDots(); });
$('#subdivision').addEventListener('change', (e) => { metro.subdivision = settings.sub = +e.target.value; metro.sub = 0; save(); });
$('#click-sound').addEventListener('change', (e) => { metro.sound = settings.sound = e.target.value; save(); });
$('#metro-vol').addEventListener('input', (e) => { settings.vol = +e.target.value; metro.volume = settings.vol / 100; save(); });

function toggleMetro() {
  getAudioContext();
  const on = metro.toggle();
  $('#metro-toggle').textContent = on ? '⏹ Berhenti' : '▶ Mulai';
  $('#viewer-metro').classList.toggle('on', on);
  setBpm(metro.bpm);
  updateWakeLock();
}
$('#metro-toggle').addEventListener('click', toggleMetro);
$('#viewer-metro').addEventListener('click', toggleMetro);

const tap = new TapTempo();
$('#tap-tempo').addEventListener('click', () => {
  const bpm = tap.tap();
  if (bpm) setBpm(bpm);
});

// restore
$('#beats-per-bar').value = metro.beatsPerBar = settings.beats;
$('#subdivision').value = metro.subdivision = settings.sub;
$('#click-sound').value = metro.sound = settings.sound;
$('#metro-vol').value = settings.vol; metro.volume = settings.vol / 100;
buildDots();
setBpm(settings.bpm);

// =====================================================================
// FINGERBOARD
// =====================================================================
const board = new Fingerboard({
  svg: $('#fingerboard'),
  staff: $('#staff'),
  info: $('#bi-note'),
  detail: $('#bi-detail'),
  desc: $('#position-desc'),
  getA4: () => settings.a4,
});
$('#key-select').value = settings.key;
$('#position-select').value = settings.position;
$('#naming-select').value = settings.naming;
$('#accidental-select').value = settings.accidental;
const syncAccidental = () => { $('#accidental-wrap').hidden = settings.key !== 'none'; };
syncAccidental();
board.set({ key: settings.key, position: +settings.position, naming: settings.naming, accidental: settings.accidental });
$('#key-select').addEventListener('change', (e) => { settings.key = e.target.value; save(); syncAccidental(); board.set({ key: settings.key }); });
$('#position-select').addEventListener('change', (e) => { settings.position = +e.target.value; save(); board.set({ position: settings.position }); });
$('#naming-select').addEventListener('change', (e) => { settings.naming = e.target.value; save(); board.set({ naming: settings.naming }); });
$('#accidental-select').addEventListener('change', (e) => { settings.accidental = e.target.value; save(); board.set({ accidental: settings.accidental }); });

// =====================================================================
// SHEET LIBRARY
// =====================================================================
const MAX_FILE = 200 * 1024 * 1024;
let sheets = [];

async function refreshList() {
  try {
    sheets = await lib.listSheets();
  } catch (e) {
    console.error(e);
    toast('Penyimpanan tidak tersedia (mode Private?)');
    sheets = [];
  }
  renderList();
  const est = await lib.storageEstimate();
  const total = sheets.reduce((a, s) => a + s.size, 0);
  $('#storage-info').textContent = sheets.length
    ? `${sheets.length} partitur · ${lib.formatBytes(total)}` + (est?.quota ? ` · ruang tersedia ±${lib.formatBytes(est.quota - est.usage)}` : '')
    : '';
}

function renderList() {
  const q = $('#sheet-search').value.trim().toLowerCase();
  const list = $('#sheet-list');
  const shown = sheets.filter((s) => s.name.toLowerCase().includes(q));
  list.innerHTML = '';
  $('#sheet-empty').hidden = sheets.length > 0;
  $('#sheet-search').hidden = sheets.length < 4;
  for (const s of shown) {
    const li = document.createElement('li');
    li.className = 'sheet-item';
    const thumb = document.createElement('div');
    thumb.className = 'sheet-thumb';
    if (s.thumb) thumb.style.backgroundImage = `url(${s.thumb})`; else thumb.textContent = '🎼';
    const main = document.createElement('button');
    main.className = 'sheet-main';
    const name = document.createElement('div');
    name.className = 'sheet-name';
    name.textContent = s.name;
    const meta = document.createElement('div');
    meta.className = 'sheet-meta';
    meta.textContent = [s.pages ? s.pages + ' hlm' : null, lib.formatBytes(s.size), new Date(s.added).toLocaleDateString('id-ID')].filter(Boolean).join(' · ');
    main.append(name, meta);
    main.addEventListener('click', () => openSheet(s.id));
    thumb.addEventListener('click', () => openSheet(s.id));
    const actions = document.createElement('div');
    actions.className = 'sheet-actions';
    const ren = document.createElement('button');
    ren.className = 'icon-btn'; ren.textContent = '✎'; ren.setAttribute('aria-label', 'Ganti nama');
    ren.addEventListener('click', async () => {
      const n = prompt('Nama partitur:', s.name);
      if (n && n.trim()) { await lib.updateSheet(s.id, { name: n.trim() }); refreshList(); }
    });
    const del = document.createElement('button');
    del.className = 'icon-btn'; del.textContent = '🗑'; del.setAttribute('aria-label', 'Hapus');
    del.addEventListener('click', async () => {
      if (confirm(`Hapus “${s.name}” dari aplikasi?`)) { await lib.deleteSheet(s.id); toast('Partitur dihapus'); refreshList(); }
    });
    actions.append(ren, del);
    li.append(thumb, main, actions);
    list.appendChild(li);
  }
}
$('#sheet-search').addEventListener('input', renderList);

$('#pdf-input').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  lib.requestPersistence();
  let ok = 0;
  for (const f of files) {
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (!isPdf) { toast(`${f.name} bukan PDF`); continue; }
    if (f.size > MAX_FILE) { toast(`${f.name} terlalu besar (maks 200 MB)`); continue; }
    toast(`Menyimpan ${f.name}…`, 10000);
    try {
      const t = await makeThumbnail(await f.arrayBuffer());
      const sheet = await lib.addSheet(f, t?.url);
      if (t?.pages) await lib.updateSheet(sheet.id, { pages: t.pages });
      ok++;
    } catch (err) {
      console.error(err);
      toast(`Gagal menyimpan ${f.name}: ${err.message || err}`, 4000);
    }
  }
  if (ok) toast(ok === 1 ? 'Partitur tersimpan ✓' : `${ok} partitur tersimpan ✓`);
  refreshList();
});

// ---------- viewer ----------
let currentSheet = null;
let saveTimer = null;
const viewer = new PdfViewer($('#viewer-pages'), (page, total) => {
  $('#page-indicator').textContent = `Halaman ${page} / ${total}`;
  if (currentSheet) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => lib.updateSheet(currentSheet.id, { lastPage: page }), 600);
  }
});

async function openSheet(id) {
  const sheet = await lib.getSheet(id);
  if (!sheet) return toast('Partitur tidak ditemukan');
  currentSheet = sheet;
  $('#viewer-title').textContent = sheet.name;
  $('#page-indicator').textContent = 'Memuat…';
  $('#viewer').hidden = false;
  document.body.style.overflow = 'hidden';
  updateWakeLock();
  try {
    await viewer.open(sheet.data, { page: sheet.lastPage || 1, zoom: sheet.zoom || 1 });
    lib.updateSheet(id, { opened: Date.now() });
  } catch (e) {
    console.error(e);
    toast('PDF tidak bisa dibuka');
    closeViewer();
  }
}

function closeViewer() {
  viewer.close();
  $('#viewer').hidden = true;
  document.body.style.overflow = '';
  currentSheet = null;
  updateWakeLock();
  refreshList();
}
$('#viewer-close').addEventListener('click', closeViewer);
$('#zoom-in').addEventListener('click', () => { const z = viewer.setZoom(viewer.zoom * 1.25); currentSheet && lib.updateSheet(currentSheet.id, { zoom: z }); });
$('#zoom-out').addEventListener('click', () => { const z = viewer.setZoom(viewer.zoom / 1.25); currentSheet && lib.updateSheet(currentSheet.id, { zoom: z }); });
$('#viewer-share').addEventListener('click', async () => {
  if (!currentSheet) return;
  const file = new File([currentSheet.data], currentSheet.name + '.pdf', { type: 'application/pdf' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: currentSheet.name });
      return;
    }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

// =====================================================================
// lifecycle
// =====================================================================
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') updateWakeLock();
  else if (tuner.running) $('#tuner-toggle').click(); // release the mic in the background
});

refreshList();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}
