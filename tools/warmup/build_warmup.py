"""Build the "Warm-up Kirameki" exercise book for Alung Violin.

Writes a LilyPond score, engraves it to PDF, reads where every note landed on the page
(LilyPond's point-and-click links), and writes an .alung.json bundle (lesson + PDF) that the
app opens in Practice mode with the printed fingering.

    python3 tools/warmup/build_warmup.py vendor/lessons/warmup-kirameki.alung.json

Needs: lilypond (2.24), pypdf, pdfminer.six.
"""
import base64, json, os, re, subprocess, sys, tempfile
from pypdf import PdfReader
from pdfminer.high_level import extract_pages
from pdfminer.layout import LTLine

OUT = sys.argv[1] if len(sys.argv) > 1 else 'warmup-kirameki.alung.json'
TEMPO = 72

# ---------------- violin geometry in F♯ major ----------------
LETTERS = 'CDEFGAB'
LETTER_PC = [0, 2, 4, 5, 7, 9, 11]
SHARPS = set('FCGDAE')  # F♯ major: everything sharp but B
STRINGS = [('G', 3), ('D', 4), ('A', 4), ('E', 5)]  # open string letter, octave
SNAME = 'GDAE'
ROMAN = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII']


def note(s, p, f, low=False):
    """Note under finger f in position p on string s (letter-based fingering, like the app).
    low=True: the finger is pulled back a half step (D♯ on the D string in 1st position)."""
    ol, oo = STRINGS[s]
    step = p + f - 1 if f else 0
    if low:
        step -= 1
    li = LETTERS.index(ol) + step
    letter, octave = LETTERS[li % 7], oo + li // 7
    alter = 1 if letter in SHARPS else 0
    midi = (octave + 1) * 12 + LETTER_PC[LETTERS.index(letter)] + alter
    return {'letter': letter, 'octave': octave, 'alter': alter, 'm': midi, 's': s, 'p': p, 'f': f}


def lily_pitch(n):
    name = n['letter'].lower() + ('is' if n['alter'] else '')
    o = n['octave'] - 3
    return name + ("'" * o if o > 0 else ',' * (-o))


DUR = {4: '1', 3: '2.', 2: '2', 1.5: '4.', 1: '4', 0.5: '8', 0.25: '16'}

# ---------------- the exercises ----------------
# each: title, hint (what it prepares in Kirameki), list of (note, beats) or ('r', beats)
EX = []


def ex(title, hint, items):
    EX.append({'title': title, 'hint': hint, 'items': items})


def seq(s, p, fingers, d, low=()):
    return [(note(s, p, f, low=(i in low)), d) for i, f in enumerate(fingers)]


def at(s, p, f, d, low=False):
    return [(note(s, p, f, low), d)]


# 1. long tones, F♯ major in 1st position
up = [(1, 1, 2), (1, 1, 3), (1, 1, 4), (2, 1, 1), (2, 1, 2), (2, 1, 3), (2, 1, 4), (3, 1, 1)]
items = [(note(*t), 2) for t in up] + [(note(*t), 2) for t in reversed(up[:-1])] + [('r', 2)]
ex('1. Nada panjang · Posisi I',
   'Gesekan penuh dan pelan. Dengarkan setiap nada: F♯ mayor, dasar intonasi seluruh lagu.', items)

# 2. low first finger D♯ ↔ E♯ on the D string (bars 35, 55, 88)
items = []
for _ in range(2):
    items += [(note(1, 1, 1, True), 1), (note(1, 1, 1), 1), (note(1, 1, 2), 1), (note(1, 1, 1), 1)]
items += [(note(1, 1, 1, True), 0.5), (note(1, 1, 1), 0.5), (note(1, 1, 2), 0.5), (note(1, 1, 3), 0.5),
          (note(1, 1, 2), 0.5), (note(1, 1, 1), 0.5), (note(1, 1, 1, True), 1)]
items += [(note(1, 1, 1, True), 0.5), (note(1, 1, 1), 0.5), (note(1, 1, 2), 0.5), (note(1, 1, 1), 0.5),
          (note(1, 1, 1, True), 2)]
ex('2. Jari 1 rendah · D♯ ↔ E♯ di senar D',
   'Jari 1 digeser ½ nada tanpa pindah senar. Persiapan birama 35, 55, 88.', items)

# 3. scale in 3rd position
upn = [(0, 3, 4), (1, 3, 1), (1, 3, 2), (1, 3, 3), (1, 3, 4), (2, 3, 1), (2, 3, 2), (2, 3, 3), (3, 3, 1), (3, 3, 2), (3, 3, 3), (3, 3, 4)]
items = [(note(*t), 1) for t in upn] + [(note(*t), 1) for t in reversed(upn[:-1])] + [('r', 1)]
ex('3. Tangga nada · Posisi III',
   'Posisi yang paling sering dipakai di Kirameki (± 90 not). Ibu jari ikut pindah.', items)

# 4. scale in 5th position
upn = [(1, 5, 1), (1, 5, 2), (1, 5, 3), (1, 5, 4), (2, 5, 1), (2, 5, 2), (2, 5, 3), (2, 5, 4), (3, 5, 1), (3, 5, 2), (3, 5, 3), (3, 5, 4)]
items = [(note(*t), 1) for t in upn] + [(note(*t), 1) for t in reversed(upn[:-1])] + [('r', 1)]
ex('4. Tangga nada · Posisi V',
   'Untuk bagian tinggi (birama 41–45, 61, 67, 75, 99). Telapak tangan menyentuh badan biola.', items)


def guide(s, pa, pb):
    """guide-finger shift: 1 2 1 in position a, slide 1 to position b, 1 2 1, slide back"""
    return [(note(s, pa, 1), 1), (note(s, pa, 2), 1), (note(s, pa, 1), 1), (note(s, pb, 1), 1),
            (note(s, pb, 2), 1), (note(s, pb, 1), 1), (note(s, pa, 1), 2)]


# 5. shifts I ↔ III
items = guide(1, 1, 3) + guide(2, 1, 3) + guide(3, 1, 3)
ex('5. Pindah posisi I ↔ III · jari pemandu',
   'Geser jari 1 tanpa diangkat, ringan, tekanan dikurangi saat bergeser. Birama 23, 40, 82, 88–89.', items)

# 6. shifts III ↔ V (the most common shift in the piece)
items = guide(1, 3, 5) + guide(2, 3, 5) + guide(3, 3, 5)
items += seq(2, 3, [1, 2, 3, 4], 0.5) + seq(2, 5, [1, 2, 3, 4], 0.5) + seq(2, 5, [4, 3, 2, 1], 0.5) + seq(2, 3, [4, 3, 2, 1], 0.5)
ex('6. Pindah posisi III ↔ V',
   'Perpindahan paling sering di lagu ini (15 kali): birama 41, 45, 52, 61, 67, 78–79, 102–103.', items)

# 7. big shifts I ↔ V
items = guide(1, 1, 5) + guide(2, 1, 5) + guide(3, 1, 5)
ex('7. Pindah jauh I ↔ V',
   'Lompat jauh: lepaskan tekanan, biarkan lengan yang membawa tangan. Birama 31, 34, 70, 92.', items)

# 8. two-octave scale with the shift III → V as in the piece
upn = [(0, 3, 4), (1, 3, 1), (1, 3, 2), (1, 3, 3), (1, 3, 4), (2, 3, 1), (2, 3, 2), (2, 3, 3),
       (2, 5, 2), (2, 5, 3), (2, 5, 4), (3, 5, 1), (3, 5, 2), (3, 5, 3), (3, 5, 4)]
down = [(3, 5, 3), (3, 5, 2), (3, 5, 1), (2, 5, 4), (2, 5, 3), (2, 5, 2), (2, 5, 1),
        (2, 3, 2), (2, 3, 1), (1, 3, 4), (1, 3, 3), (1, 3, 2), (1, 3, 1)]
items = [(note(*t), 1) for t in upn + down] + [(note(0, 3, 4), 3)]
ex('8. Tangga nada F♯ mayor 2 oktaf',
   'Seluruh wilayah nada lagu (F♯4–F♯6). Naik pindah di G♯, turun pindah di E♯.', items)

# 9. arpeggios of the song's chords: F♯ – B – C♯ – D♯m
def arp(ns):
    a = [note(*t) for t in ns]
    return [(a[0], 0.5), (a[1], 0.5), (a[2], 0.5), (a[3], 0.5), (a[2], 0.5), (a[1], 0.5), (a[0], 1)]


items = arp([(0, 3, 4), (1, 3, 2), (1, 3, 4), (2, 3, 3)])          # F♯ A♯ C♯ F♯
items += arp([(1, 3, 3), (2, 3, 1), (2, 3, 3), (3, 3, 3)])         # B D♯ F♯ B
items += arp([(1, 3, 4), (2, 3, 2), (2, 3, 4), (3, 3, 4)])         # C♯ E♯ G♯ C♯
items += arp([(1, 5, 3), (2, 5, 1), (2, 5, 3), (3, 5, 2)])         # D♯ F♯ A♯ D♯
items += [(note(0, 3, 4), 4)]
ex('9. Arpeggio akor lagu · F♯ – B – C♯ – D♯m',
   'Lompatan nada di Kirameki selalu mengikuti akor ini: pindah senar untuk lompatan, bukan untuk langkah.', items)

# 10. sixteenth sequences with a shift inside (bars 86, 90)
items = seq(1, 3, [2, 1, 2, 3], 0.25) + seq(1, 3, [4, 3, 4], 0.25) + seq(1, 5, [3], 0.25)
items += seq(1, 5, [4, 3, 2, 1], 0.25) + seq(1, 3, [2], 0.25) + seq(1, 3, [1], 0.25) + [(note(1, 3, 1), 0.5)]
items += [('r', 2)]
items += seq(2, 3, [2, 1, 2, 3], 0.25) + seq(2, 3, [4, 3, 4], 0.25) + seq(2, 5, [3], 0.25)
items += seq(2, 5, [4, 3, 2, 1], 0.25) + seq(2, 3, [2], 0.25) + seq(2, 3, [1], 0.25) + [(note(2, 3, 1), 0.5)]
items += [('r', 2)]
ex('10. Seperenambelas sambil pindah posisi',
   'Mulai ♩ = 50, naikkan pelan-pelan dengan tombol Ulang. Pindah di jari 4 → 3, tepat di ketukan. Birama 86 dan 90.', items)

# ---------------- LilyPond source: one note per line ----------------
lines = []
lines.append(r'\version "2.24.0"')
lines.append(r'#(set-default-paper-size "a4")')
lines.append(r'\paper { indent = 0 ragged-last = ##t markup-system-spacing.padding = #2 score-markup-spacing.padding = #3 system-system-spacing.padding = #3 print-page-number = ##f }')
lines.append(r'\header { title = "Warm-up Kirameki" subtitle = "Latihan posisi & teknik untuk Kirameki · F♯ mayor" subsubtitle = "Angka di atas not = jari. Di bawah not, saat tangan pindah: senar · posisi (A · III = senar A, posisi III)." tagline = ##f }')
lines.append(r'\layout { \context { \Score \override BarNumber.break-visibility = #end-of-line-invisible } \context { \Staff \override TextScript.font-size = #-1.5 } }')
lines.append("\\pointAndClickTypes #'note-event")

note_lines = []   # (line number (1-based), note dict, beats, t)
t = 0.0
for ei, e in enumerate(EX):
    title = e['title'].replace('"', "'")
    hint = e['hint'].replace('"', "'")
    lines.append(r'\markup \column { \vspace #1 \bold \large "%s" \small \italic "%s" }' % (title, hint))
    lines.append(r'\noPageBreak')
    lines.append(r'\score { {')
    lines.append(r'  \clef treble \key fis \major \time 4/4')
    lines.append(r'  \set Score.currentBarNumber = #%d' % (int(t // 4) + 1))
    if ei == 0:
        lines.append(r'  \tempo 4 = %d' % TEMPO)
    prev = None
    for it, d in e['items']:
        if it == 'r':
            lines.append('  r' + DUR[d])
            t += d
            prev = None
            continue
        n = it
        tok = lily_pitch(n) + DUR[d] + '-' + str(n['f'])
        # label the string and position where the hand moves (and at the start)
        if prev is None or prev['p'] != n['p']:
            tok += r' _\markup "%s · %s"' % (SNAME[n['s']], ROMAN[n['p']])
        lines.append('  ' + tok)
        note_lines.append((len(lines), n, d, t))
        t += d
        prev = n
    rest = (-t) % 4
    if rest:
        for d in (2, 1, 0.5, 0.25):
            while rest >= d - 1e-9:
                lines.append('  r' + DUR[d]); t += d; rest -= d
    lines.append(r'  \bar "%s"' % ('|.' if ei == len(EX) - 1 else '||'))
    lines.append(r'} \layout { } }')
SRC = '\n'.join(lines) + '\n'
TOTAL = t

work = tempfile.mkdtemp()
ly = os.path.join(work, 'warmup.ly')
open(ly, 'w').write(SRC)
subprocess.run(['lilypond', '-dpoint-and-click', '-o', os.path.join(work, 'links'), ly], check=True, capture_output=True)
subprocess.run(['lilypond', '-dno-point-and-click', '-o', os.path.join(work, 'clean'), ly], check=True, capture_output=True)
PDF_LINKS, PDF_CLEAN = os.path.join(work, 'links.pdf'), os.path.join(work, 'clean.pdf')

# ---------------- where did every note land? ----------------
pos = {}  # line -> (page, x, y) of the note head centre
for pg, page in enumerate(PdfReader(PDF_LINKS).pages):
    for a in page.get('/Annots') or []:
        a = a.get_object()
        uri = a.get('/A', {}).get('/URI') if a.get('/A') else None
        if not uri or not str(uri).startswith('textedit://'):
            continue
        m = re.search(r':(\d+):(\d+):(\d+)$', str(uri))
        if not m:
            continue
        line, col = int(m.group(1)), int(m.group(2))
        if col != 2:
            continue  # the note itself starts at column 2 (after two spaces)
        x0, y0, x1, y1 = [float(v) for v in a['/Rect']]
        if line not in pos:
            pos[line] = (pg, (x0 + x1) / 2, (y0 + y1) / 2)

# staves and barlines per page
staves, bars = {}, {}
for pg, page in enumerate(extract_pages(PDF_CLEAN)):
    hs, vs = [], []
    def walk(o):
        for x in o:
            if isinstance(x, LTLine):
                if x.width > 100 and x.height < 0.01:
                    hs.append(x)
                elif x.width < 0.01 and x.height > 10:
                    vs.append(x)
            elif hasattr(x, '__iter__'):
                walk(x)
    walk(page)
    ys = sorted({round(l.y0, 2) for l in hs})
    st = []
    i = 0
    while i + 4 < len(ys):
        g = ys[i:i + 5]
        gaps = [g[k + 1] - g[k] for k in range(4)]
        if max(gaps) - min(gaps) < 0.2 and gaps[0] < 9:
            x0 = min(l.x0 for l in hs if abs(l.y0 - g[0]) < 0.05)
            x1 = max(l.x1 for l in hs if abs(l.y0 - g[0]) < 0.05)
            st.append((g[0], g[4], x0, x1)); i += 5
        else:
            i += 1
    staves[pg] = st
    bars[pg] = sorted(((l.x0 + l.x1) / 2, l.y0, l.y1) for l in vs)

if len(pos) != len(note_lines):
    missing = [ln for ln, *_ in note_lines if ln not in pos]
    raise SystemExit(f'positions found for {len(pos)} of {len(note_lines)} notes; missing lines {missing[:10]}')

violin, sysmap = [], {}
for ln, n, d, t0 in note_lines:
    pg, x, y = pos[ln]
    st = min(staves[pg], key=lambda s: 0 if s[0] - 6 <= y <= s[1] + 6 else min(abs(y - s[0]), abs(y - s[1])))
    key = (pg, round(st[1], 1))
    sysmap.setdefault(key, len(sysmap) + 1)
    violin.append({'t': round(t0, 4), 'd': d, 'm': n['m'], 'n': int(t0 // 4) + 1, 's': n['s'], 'f': n['f'], 'p': n['p'],
                   'pg': pg, 'x': round(x, 1), 'y': round(y, 1), 'st': [round(st[0], 1), round(st[1], 1)],
                   '_sys': sysmap[key], '_x0': st[2], '_x1': st[3]})

nbars = int(round(TOTAL / 4))
measures = []
for mi in range(nbars):
    inm = [v for v in violin if v['n'] == mi + 1]
    if inm:
        ref = inm[0]
    else:  # a bar of rests: take the previous note's system
        ref = [v for v in violin if v['n'] <= mi][-1]
    pg, sy = ref['pg'], ref['st']
    xs = [b[0] for b in bars[pg] if b[1] <= sy[0] + 1 and b[2] >= sy[1] - 1]
    first = min(v['x'] for v in inm) if inm else ref['x'] + 20
    last = max(v['x'] for v in inm) if inm else ref['x'] + 40
    left = [x for x in xs if x < first - 2]
    right = [x for x in xs if x > last + 2]
    x0 = max(left) if left else ref['_x0'] + 22  # first bar of a line: keep clef and key in view
    x1 = min(right) if right else ref['_x1']
    measures.append({'n': mi + 1, 't': mi * 4.0, 'beats': 4, 'pg': pg, 'x0': round(x0, 1), 'x1': round(x1, 1),
                     'sys': ref['_sys'], 'sy': sy})
for v in violin:
    v.pop('_sys'); v.pop('_x0'); v.pop('_x1')

reader = PdfReader(PDF_CLEAN)
box = reader.pages[0].mediabox
lesson = {
    'format': 'alung-lesson', 'version': 1, 'title': 'Warm-up Kirameki',
    'subtitle': 'Latihan posisi & teknik untuk Kirameki', 'tempo': TEMPO, 'key': 'Fs',
    'page': [float(box.width), float(box.height)], 'fingering': 'sheet',
    'measures': measures, 'parts': {'violin': violin, 'vocal': [], 'piano': []},
    'pdf': base64.b64encode(open(PDF_CLEAN, 'rb').read()).decode(),
}
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
json.dump(lesson, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
open(os.path.splitext(OUT)[0].replace('.alung', '') + '.ly', 'w').write(SRC)
print(f'{len(EX)} exercises, {len(violin)} notes, {nbars} bars, {len(reader.pages)} pages -> {OUT}')
