import { freqToMidi, midiToFreq, noteName, playTone } from './audio.js';
import { Tuner } from './tuner.js';
import { Metronome, TapTempo, tempoName } from './metronome.js';
import { Fingerboard } from './fingerboard.js';
import * as lib from './library.js';
import { PdfViewer, makeThumbnail } from './viewer.js';
import { Practice } from './practice.js';
import { parseMusicXML } from './musicxml.js';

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
  const want = tuner.running || metro.running || !$('#viewer').hidden || !$('#practice').hidden;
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
// The metronome has two control panels (its own tab and the sheet viewer) that stay in sync.
// copy option lists from the main tab into the viewer panel
$('#vm-beats').innerHTML = $('#beats-per-bar').innerHTML;
$('#vm-sub').innerHTML = $('#subdivision').innerHTML;
$('#vm-sound').innerHTML = $('#click-sound').innerHTML;

function buildDots() {
  for (const box of [$('#beat-dots'), $('#vm-dots')]) {
    box.innerHTML = '';
    for (let i = 0; i < metro.beatsPerBar; i++) {
      const d = document.createElement('div');
      d.className = 'beat' + (i === 0 && metro.beatsPerBar > 1 ? ' accent' : '');
      box.appendChild(d);
    }
  }
}
const metro = new Metronome((b) => {
  const boxes = [$('#beat-dots').children, $('#vm-dots').children];
  const pulse = $('#vm-pulse');
  if (!b) {
    boxes.forEach((all) => [...all].forEach((d) => d.classList.remove('on')));
    pulse.classList.remove('on', 'accent');
    return;
  }
  if (b.sub !== 0) return;
  const off = Math.min(120, 30000 / metro.bpm);
  boxes.forEach((all) => {
    [...all].forEach((d, i) => d.classList.toggle('on', i === b.beat));
    setTimeout(() => all[b.beat]?.classList.remove('on'), off);
  });
  pulse.classList.add('on');
  pulse.classList.toggle('accent', b.beat === 0 && metro.beatsPerBar > 1);
  setTimeout(() => pulse.classList.remove('on'), off);
});

function syncMetroUI() {
  $('#bpm-val').textContent = metro.bpm;
  $('#tempo-name').textContent = tempoName(metro.bpm);
  $('#bpm-slider').value = metro.bpm;
  $('#vm-bpm').textContent = metro.bpm;
  $('#vm-slider').value = metro.bpm;
  $('#beats-per-bar').value = $('#vm-beats').value = metro.beatsPerBar;
  $('#subdivision').value = $('#vm-sub').value = metro.subdivision;
  $('#click-sound').value = $('#vm-sound').value = metro.sound;
  $('#metro-toggle').textContent = metro.running ? '⏹ Berhenti' : '▶ Mulai';
  $('#vm-toggle').textContent = metro.running ? '⏹' : '▶';
  $('#viewer-metro').classList.toggle('on', metro.running);
  $('#viewer-metro-label').textContent = metro.bpm + ' BPM';
}

function setBpm(v) {
  metro.bpm = settings.bpm = Math.max(30, Math.min(240, Math.round(v))); save();
  syncMetroUI();
}
function setBeats(v) {
  metro.beatsPerBar = settings.beats = +v; metro.beat %= metro.beatsPerBar; save();
  buildDots(); syncMetroUI();
}
function setSub(v) { metro.subdivision = settings.sub = +v; metro.sub = 0; save(); syncMetroUI(); }
function setSound(v) { metro.sound = settings.sound = v; save(); syncMetroUI(); }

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
holdRepeat($('#vm-down'), () => setBpm(metro.bpm - 1));
holdRepeat($('#vm-up'), () => setBpm(metro.bpm + 1));
$('#bpm-slider').addEventListener('input', (e) => setBpm(+e.target.value));
$('#vm-slider').addEventListener('input', (e) => setBpm(+e.target.value));

$('#beats-per-bar').addEventListener('change', (e) => setBeats(e.target.value));
$('#vm-beats').addEventListener('change', (e) => setBeats(e.target.value));
$('#subdivision').addEventListener('change', (e) => setSub(e.target.value));
$('#vm-sub').addEventListener('change', (e) => setSub(e.target.value));
$('#click-sound').addEventListener('change', (e) => setSound(e.target.value));
$('#vm-sound').addEventListener('change', (e) => setSound(e.target.value));
$('#metro-vol').addEventListener('input', (e) => { settings.vol = +e.target.value; metro.volume = settings.vol / 100; save(); });

function toggleMetro() {
  metro.toggle();
  syncMetroUI();
  updateWakeLock();
}
$('#metro-toggle').addEventListener('click', toggleMetro);
$('#vm-toggle').addEventListener('click', toggleMetro);
// in the sheet viewer the chip opens/closes the metronome panel
$('#viewer-metro').addEventListener('click', () => {
  const panel = $('#vmetro');
  panel.hidden = !panel.hidden;
  requestAnimationFrame(() => viewer.doc && viewer.show(viewer.page, 0)); // refit page to new height
});

const tap = new TapTempo();
const onTap = () => { const bpm = tap.tap(); if (bpm) setBpm(bpm); };
$('#tap-tempo').addEventListener('click', onTap);
$('#vm-tap').addEventListener('click', onTap);

// restore
metro.beatsPerBar = settings.beats;
metro.subdivision = settings.sub;
metro.sound = settings.sound;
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
  updateLocked();
  const est = await lib.storageEstimate();
  const total = sheets.reduce((a, s) => a + s.size, 0);
  $('#storage-info').textContent = sheets.length
    ? `${sheets.length} partitur · ${lib.formatBytes(total)}` + (est?.quota ? ` · ruang tersedia ±${lib.formatBytes(est.quota - est.usage)}` : '')
    : '';
}

// ---------- built-in sheets, locked with a password ----------
// The repo is public, so the score ships encrypted (AES-GCM, key from the password via PBKDF2).
// The player types the password once; it stays on this device so later fixes install by themselves.
// open: no password (our own material, safe to publish) — installed by itself
const LOCKED = [
  { name: 'Kirameki', url: 'vendor/locked/kirameki.enc', v: 5 },
  { name: 'Warm-up Kirameki', url: 'vendor/lessons/warmup-kirameki.alung.json', v: 1, open: true },
];
const lockedState = () => { try { return JSON.parse(localStorage.getItem('alung-locked') || '{}'); } catch { return {}; } };
async function unlockBundle(entry, pw) {
  const res = await fetch(`${entry.url}?v=${entry.v}`);
  if (!res.ok) throw new Error('file tidak bisa diunduh (cek internet)');
  if (entry.open) {
    await importLesson(new File([await res.blob()], entry.name + '.alung.json', { type: 'application/json' }), null);
    const st = lockedState(); st[entry.name] = { v: entry.v };
    localStorage.setItem('alung-locked', JSON.stringify(st));
    return;
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (String.fromCharCode(...buf.slice(0, 4)) !== 'ALK1') throw new Error('file rusak');
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFKC').trim().toLowerCase()), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: buf.slice(4, 20), iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(20, 32) }, key, buf.slice(32)); }
  catch { const e = new Error('Kata sandi salah'); e.badPassword = true; throw e; }
  await importLesson(new File([plain], entry.name + '.alung.json', { type: 'application/json' }), null);
  const st = lockedState(); st[entry.name] = { pw, v: entry.v };
  localStorage.setItem('alung-locked', JSON.stringify(st));
}
async function openLocked(entry) {
  const saved = lockedState()[entry.name];
  const pw = entry.open ? '' : saved?.pw || prompt(`🔒 ${entry.name}\nMasukkan kata sandi:`);
  if (!pw && !entry.open) return;
  toast('Membuka ' + entry.name + '…');
  try { await unlockBundle(entry, pw); toast(entry.name + ' siap 🎓'); }
  catch (err) {
    if (err.badPassword && saved) { const st = lockedState(); delete st[entry.name]; localStorage.setItem('alung-locked', JSON.stringify(st)); }
    toast(err.message || String(err), 4000);
  }
  refreshList();
}
let lockedChecked = false;
async function updateLocked() { // a newer version of an unlocked sheet → install it quietly
  if (lockedChecked) return;
  lockedChecked = true;
  const st = lockedState();
  for (const e of LOCKED) {
    const saved = st[e.name];
    const have = sheets.some((s) => s.name === e.name);
    if (e.open && !saved && !have) { // first time: install it
      try { await unlockBundle(e, ''); toast(e.name + ' ditambahkan 🎓'); refreshList(); } catch (err) { console.warn(err); }
    } else if (saved && saved.v < e.v && have) {
      try { await unlockBundle(e, saved.pw); toast(e.name + ' diperbarui'); refreshList(); } catch (err) { console.warn(err); }
    }
  }
}

function renderList() {
  const q = $('#sheet-search').value.trim().toLowerCase();
  const list = $('#sheet-list');
  const shown = sheets.filter((s) => s.name.toLowerCase().includes(q));
  list.innerHTML = '';
  const ls = lockedState();
  const locked = LOCKED.filter((e) => (!sheets.some((s) => s.name === e.name) || (!ls[e.name] && !e.open)) && (!e.open || ls[e.name]) && e.name.toLowerCase().includes(q));
  $('#sheet-empty').hidden = sheets.length > 0 || locked.length > 0;
  for (const e of locked) {
    const li = document.createElement('li');
    li.className = 'sheet-item locked';
    const thumb = document.createElement('div');
    thumb.className = 'sheet-thumb'; thumb.textContent = e.open ? '🎼' : '🔒';
    const main = document.createElement('button');
    main.className = 'sheet-main';
    const name = document.createElement('div'); name.className = 'sheet-name'; name.textContent = e.name;
    const meta = document.createElement('div'); meta.className = 'sheet-meta';
    const have = sheets.some((s) => s.name === e.name);
    if (have) name.textContent = e.name + ' — versi terbaru';
    meta.textContent = ls[e.name] ? 'Ketuk untuk memasang lagi' : have ? 'Ketuk dan masukkan kata sandi untuk memperbarui' : 'Terkunci · ketuk dan masukkan kata sandi';
    main.append(name, meta);
    main.addEventListener('click', () => openLocked(e));
    thumb.addEventListener('click', () => openLocked(e));
    li.append(thumb, main);
    list.appendChild(li);
  }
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
    meta.textContent = [s.hasLesson ? '🎓 bisa latihan' : null, s.pages ? s.pages + ' hlm' : null, s.size ? lib.formatBytes(s.size) : null, new Date(s.added).toLocaleDateString('id-ID')].filter(Boolean).join(' · ');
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
    const learn = document.createElement('button');
    if (s.hasLesson) {
      learn.className = 'icon-btn sheet-learn'; learn.textContent = '🎓 Latihan';
      learn.addEventListener('click', () => openPractice(s.id));
    } else {
      learn.className = 'icon-btn'; learn.textContent = '🎓'; learn.title = 'Tambah data latihan (MusicXML / .alung.json)';
      learn.addEventListener('click', () => { lessonTarget = s.id; $('#lesson-input').click(); });
    }
    actions.append(learn, ren, del);
    li.append(thumb, main, actions);
    list.appendChild(li);
  }
}
$('#sheet-search').addEventListener('input', renderList);

// ---------- lesson files (.alung.json bundle / MusicXML) ----------
let lessonTarget = null;
const isLessonFile = (f) => /\.(json|alung|musicxml|xml)$/i.test(f.name) || /json|xml/.test(f.type);

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function readLesson(f) {
  const text = await f.text();
  if (/^\s*[{[]/.test(text)) {
    const json = JSON.parse(text);
    if (json.format !== 'alung-lesson' || !json.parts?.violin?.length) throw new Error('bukan file data latihan Alung');
    return json;
  }
  return parseMusicXML(text, f.name.replace(/\.(musicxml|xml)$/i, ''));
}

async function importLesson(f, targetId) {
  const lesson = await readLesson(f);
  const pdfB64 = lesson.pdf;
  delete lesson.pdf;
  if (targetId) {
    await lib.updateSheet(targetId, { lesson });
    return targetId;
  }
  // a bundle with its own PDF → new sheet with both
  if (pdfB64) {
    const bytes = b64ToBytes(pdfB64);
    const name = lesson.title || f.name.replace(/\.(alung\.json|json|alung)$/i, '');
    const pdfFile = new File([bytes], name + '.pdf', { type: 'application/pdf' });
    const existing = sheets.find((s) => s.name === name); // re-import updates the lesson, keeps the sheet
    if (existing) {
      const patch = { lesson };
      // the lesson asks to start over with its own fingering (once per resetFingering id)
      if (lesson.resetFingering && existing.resetId !== lesson.resetFingering) {
        Object.assign(patch, { fingering: {}, measureFingering: {}, resetId: lesson.resetFingering });
      }
      await lib.updateSheet(existing.id, patch);
      return existing.id;
    }
    const t = await makeThumbnail(bytes.buffer);
    const sheet = await lib.addSheet(pdfFile, t?.url, { name, lesson });
    if (t?.pages) await lib.updateSheet(sheet.id, { pages: t.pages });
    return sheet.id;
  }
  // lesson only: attach to a sheet with the same name, or create a lesson-only entry
  const same = sheets.find((s) => s.name.toLowerCase() === (lesson.title || '').toLowerCase());
  if (same) { await lib.updateSheet(same.id, { lesson }); return same.id; }
  const sheet = await lib.addSheet(null, null, { name: lesson.title || f.name, lesson });
  return sheet.id;
}

$('#lesson-input').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    await importLesson(f, lessonTarget);
    toast('Data latihan ditambahkan 🎓');
  } catch (err) {
    console.error(err);
    toast('Gagal membaca data latihan: ' + (err.message || err), 4500);
  }
  lessonTarget = null;
  refreshList();
});

$('#pdf-input').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  lib.requestPersistence();
  let ok = 0;
  // PDFs first, so a lesson file uploaded together can attach to its PDF
  files.sort((a, b) => isLessonFile(a) - isLessonFile(b));
  for (const f of files) {
    if (isLessonFile(f)) {
      try { await importLesson(f, null); ok++; toast('Data latihan ditambahkan 🎓'); }
      catch (err) { console.error(err); toast(`${f.name}: ${err.message || err}`, 4500); }
      sheets = await lib.listSheets();
      continue;
    }
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (!isPdf) { toast(`${f.name} bukan PDF / data latihan`); continue; }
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
    sheets = await lib.listSheets();
  }
  if (ok) toast(ok === 1 ? 'Tersimpan ✓' : `${ok} file tersimpan ✓`);
  refreshList();
});

// ---------- practice ----------
const practice = new Practice($('#practice'), {
  toast,
  getA4: () => settings.a4,
  onClose: () => { updateWakeLock(); refreshList(); },
  onSaveFingering: (id, patch) => lib.updateSheet(id, patch).catch((e) => console.warn(e)),
});
async function openPractice(id) {
  const sheet = await lib.getSheet(id);
  if (!sheet?.lesson) return toast('Belum ada data latihan');
  if (tuner.running) $('#tuner-toggle').click();
  if (metro.running) toggleMetro();
  await practice.open(sheet);
  updateWakeLock();
  lib.updateSheet(id, { opened: Date.now() });
}

// ---------- viewer ----------
let currentSheet = null;
let saveTimer = null;
const viewer = new PdfViewer($('#viewer-pages'), (page, total, shown) => {
  const last = page + shown - 1;
  $('#page-indicator').textContent = (shown > 1 && last !== page ? `${page}–${last}` : page) + ' / ' + total;
  $('#page-prev').disabled = page <= 1;
  $('#page-next').disabled = last >= total;
  if (currentSheet) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => lib.updateSheet(currentSheet.id, { lastPage: page }), 600);
  }
});
// tap in the middle of the page = full-screen (hide the bars); tap again to bring them back
viewer.onCenterTap = () => {
  $('#viewer').classList.toggle('immersive');
  requestAnimationFrame(() => viewer.show(viewer.page, 0));
};

async function openSheet(id) {
  const sheet = await lib.getSheet(id);
  if (!sheet) return toast('Partitur tidak ditemukan');
  if (!sheet.data) return openPractice(id);
  currentSheet = sheet;
  $('#viewer-learn').hidden = !sheet.lesson;
  $('#viewer-title').textContent = sheet.name;
  $('#page-indicator').textContent = 'Memuat…';
  $('#viewer').classList.remove('immersive');
  $('#viewer').hidden = false;
  document.body.style.overflow = 'hidden';
  updateWakeLock();
  try {
    await viewer.open(sheet.data, { page: sheet.lastPage || 1 });
    lib.updateSheet(id, { opened: Date.now() });
    if (!localStorage.getItem('alung-viewer-tip')) {
      toast('Geser atau ketuk pinggir kanan/kiri untuk ganti halaman', 3500);
      localStorage.setItem('alung-viewer-tip', '1');
    }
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
$('#viewer-learn').addEventListener('click', () => { const id = currentSheet?.id; closeViewer(); if (id) openPractice(id); });
$('#page-prev').addEventListener('click', () => viewer.prev());
$('#page-next').addEventListener('click', () => viewer.next());
$('#zoom-in').addEventListener('click', () => viewer.setZoom(viewer.zoom * 1.4));
$('#zoom-out').addEventListener('click', () => viewer.setZoom(viewer.zoom / 1.4));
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
  // updateViaCache 'none': always fetch sw.js fresh, so new versions are found right away
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch((e) => console.warn('SW', e));
  // a new version took over: reload (unless the user is busy reading or practising)
  let reloading = false;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !hadController) return;
    if ($('#practice').hidden && $('#viewer').hidden && !tuner.running && !metro.running) {
      reloading = true; location.reload();
    } else toast('Versi baru siap — tutup lalu buka lagi aplikasinya', 5000);
  });
}
