\version "2.24.0"
#(set-default-paper-size "a4")
\paper { indent = 0 ragged-last = ##t markup-system-spacing.padding = #2 score-markup-spacing.padding = #3 system-system-spacing.padding = #3 print-page-number = ##f }
\header { title = "Warm-up Kirameki" subtitle = "Latihan posisi & teknik untuk Kirameki · F♯ mayor" subsubtitle = "Angka di atas not = jari. Di bawah not, saat tangan pindah: senar · posisi (A · III = senar A, posisi III)." tagline = ##f }
\layout { \context { \Score \override BarNumber.break-visibility = #end-of-line-invisible } \context { \Staff \override TextScript.font-size = #-1.5 } }
\pointAndClickTypes #'note-event
\markup \column { \vspace #1 \bold \large "1. Nada panjang · Posisi I" \small \italic "Gesekan penuh dan pelan. Dengarkan setiap nada: F♯ mayor, dasar intonasi seluruh lagu." }
\noPageBreak
\score { {
  \clef treble \key fis \major \time 4/4
  \set Score.currentBarNumber = #1
  \tempo 4 = 72
  fis'2-2 _\markup "D · I"
  gis'2-3
  ais'2-4
  b'2-1
  cis''2-2
  dis''2-3
  eis''2-4
  fis''2-1
  eis''2-4
  dis''2-3
  cis''2-2
  b'2-1
  ais'2-4
  gis'2-3
  fis'2-2
  r2
  \bar "||"
} \layout { } }
\markup \column { \vspace #1 \bold \large "2. Jari 1 rendah · D♯ ↔ E♯ di senar D" \small \italic "Jari 1 digeser ½ nada tanpa pindah senar. Persiapan birama 35, 55, 88." }
\noPageBreak
\score { {
  \clef treble \key fis \major \time 4/4
  \set Score.currentBarNumber = #9
  dis'4-1 _\markup "D · I"
  eis'4-1
  fis'4-2
  eis'4-1
  dis'4-1
  eis'4-1
  fis'4-2
  eis'4-1
  dis'8-1
  eis'8-1
  fis'8-2
  gis'8-3
  fis'8-2
  eis'8-1
  dis'4-1
  dis'8-1
  eis'8-1
  fis'8-2
  eis'8-1
  dis'2-1
  \bar "||"
} \layout { } }
\markup \column { \vspace #1 \bold \large "3. Tangga nada · Posisi III" \small \italic "Posisi yang paling sering dipakai di Kirameki (± 90 not). Ibu jari ikut pindah." }
\noPageBreak
\score { {
  \clef treble \key fis \major \time 4/4
  \set Score.currentBarNumber = #13
  fis'4-4 _\markup "G · III"
  gis'4-1
  ais'4-2
  b'4-3
  cis''4-4
  dis''4-1
  eis''4-2
  fis''4-3
  ais''4-1
  b''4-2
  cis'''4-3
  dis'''4-4
  cis'''4-3
  b''4-2
  ais''4-1
  fis''4-3
  eis''4-2
  dis''4-1
  cis''4-4
  b'4-3
  ais'4-2
  gis'4-1
  fis'4-4
  r4
  \bar "||"
} \layout { } }
\markup \column { \vspace #1 \bold \large "4. Tangga nada · Posisi V" \small \italic "Untuk bagian tinggi (birama 41–45, 61, 67, 75, 99). Telapak tangan menyentuh badan biola." }
\noPageBreak
\score { {
  \clef treble \key fis \major \time 4/4
  \set Score.currentBarNumber = #19
  b'4-1 _\markup "D · V"
  cis''4-2
  dis''4-3
  eis''4-4
  fis''4-1
  gis''4-2
  ais''4-3
  b''4-4
  cis'''4-1
  dis'''4-2
  eis'''4-3
  fis'''4-4
  eis'''4-3
  dis'''4-2
  cis'''4-1
  b''4-4
  ais''4-3
  gis''4-2
  fis''4-1
  eis''4-4
  dis''4-3
  cis''4-2
  b'4-1
  r4
  \bar "||"
} \layout { } }
\markup \column { \vspace #1 \bold \large "5. Pindah posisi I ↔ III · jari pemandu" \small \italic "Geser jari 1 tanpa diangkat, ringan, tekanan dikurangi saat bergeser. Birama 23, 40, 82, 88–89." }
\noPageBreak
\score { {
  \clef treble \key fis \major \time 4/4
  \set Score.currentBarNumber = #25
  eis'4-1 _\markup "D · I"
  fis'4-2
  eis'4-1
  gis'4-1 _\markup "D · III"
  ais'4-2
  gis'4-1
  eis'2-1 _\markup "D · I"
  b'4-1
  cis''4-2
  b'4-1
  dis''4-1 _\markup "A · III"
  eis''4-2
  dis''4-1
  b'2-1 _\markup "A · I"
  fis''4-1
  gis''4-2
  fis''4-1
  ais''4-1 _\markup "E · III"
  b''4-2
  ais''4-1
  fis''2-1 _\markup "E · I"
  \bar "||"
} \layout { } }
\markup \column { \vspace #1 \bold \large "6. Pindah posisi III ↔ V" \small \italic "Perpindahan paling sering di lagu ini (15 kali): birama 41, 45, 52, 61, 67, 78–79, 102–103." }
\noPageBreak
\score { {
  \clef treble \key fis \major \time 4/4
  \set Score.currentBarNumber = #31
  gis'4-1 _\markup "D · III"
  ais'4-2
  gis'4-1
  b'4-1 _\markup "D · V"
  cis''4-2
  b'4-1
  gis'2-1 _\markup "D · III"
  dis''4-1
  eis''4-2
  dis''4-1
  fis''4-1 _\markup "A · V"
  gis''4-2
  fis''4-1
  dis''2-1 _\markup "A · III"
  ais''4-1
  b''4-2
  ais''4-1
  cis'''4-1 _\markup "E · V"
  dis'''4-2
  cis'''4-1
  ais''2-1 _\markup "E · III"
  dis''8-1
  eis''8-2
  fis''8-3
  gis''8-4
  fis''8-1 _\markup "A · V"
  gis''8-2
  ais''8-3
  b''8-4
  b''8-4
  ais''8-3
  gis''8-2
  fis''8-1
  gis''8-4 _\markup "A · III"
  fis''8-3
  eis''8-2
  dis''8-1
  \bar "||"
} \layout { } }
\markup \column { \vspace #1 \bold \large "7. Pindah jauh I ↔ V" \small \italic "Lompat jauh: lepaskan tekanan, biarkan lengan yang membawa tangan. Birama 31, 34, 70, 92." }
\noPageBreak
\score { {
  \clef treble \key fis \major \time 4/4
  \set Score.currentBarNumber = #39
  eis'4-1 _\markup "D · I"
  fis'4-2
  eis'4-1
  b'4-1 _\markup "D · V"
  cis''4-2
  b'4-1
  eis'2-1 _\markup "D · I"
  b'4-1
  cis''4-2
  b'4-1
  fis''4-1 _\markup "A · V"
  gis''4-2
  fis''4-1
  b'2-1 _\markup "A · I"
  fis''4-1
  gis''4-2
  fis''4-1
  cis'''4-1 _\markup "E · V"
  dis'''4-2
  cis'''4-1
  fis''2-1 _\markup "E · I"
  \bar "||"
} \layout { } }
\markup \column { \vspace #1 \bold \large "8. Tangga nada F♯ mayor 2 oktaf" \small \italic "Seluruh wilayah nada lagu (F♯4–F♯6). Naik pindah di G♯, turun pindah di E♯." }
\noPageBreak
\score { {
  \clef treble \key fis \major \time 4/4
  \set Score.currentBarNumber = #45
  fis'4-4 _\markup "G · III"
  gis'4-1
  ais'4-2
  b'4-3
  cis''4-4
  dis''4-1
  eis''4-2
  fis''4-3
  gis''4-2 _\markup "A · V"
  ais''4-3
  b''4-4
  cis'''4-1
  dis'''4-2
  eis'''4-3
  fis'''4-4
  eis'''4-3
  dis'''4-2
  cis'''4-1
  b''4-4
  ais''4-3
  gis''4-2
  fis''4-1
  eis''4-2 _\markup "A · III"
  dis''4-1
  cis''4-4
  b'4-3
  ais'4-2
  gis'4-1
  fis'2.-4
  r4
  \bar "||"
} \layout { } }
\markup \column { \vspace #1 \bold \large "9. Arpeggio akor lagu · F♯ – B – C♯ – D♯m" \small \italic "Lompatan nada di Kirameki selalu mengikuti akor ini: pindah senar untuk lompatan, bukan untuk langkah." }
\noPageBreak
\score { {
  \clef treble \key fis \major \time 4/4
  \set Score.currentBarNumber = #53
  fis'8-4 _\markup "G · III"
  ais'8-2
  cis''8-4
  fis''8-3
  cis''8-4
  ais'8-2
  fis'4-4
  b'8-3
  dis''8-1
  fis''8-3
  cis'''8-3
  fis''8-3
  dis''8-1
  b'4-3
  cis''8-4
  eis''8-2
  gis''8-4
  dis'''8-4
  gis''8-4
  eis''8-2
  cis''4-4
  dis''8-3 _\markup "D · V"
  fis''8-1
  ais''8-3
  dis'''8-2
  ais''8-3
  fis''8-1
  dis''4-3
  fis'1-4 _\markup "G · III"
  \bar "||"
} \layout { } }
\markup \column { \vspace #1 \bold \large "10. Seperenambelas sambil pindah posisi" \small \italic "Mulai ♩ = 50, naikkan pelan-pelan dengan tombol Ulang. Pindah di jari 4 → 3, tepat di ketukan. Birama 86 dan 90." }
\noPageBreak
\score { {
  \clef treble \key fis \major \time 4/4
  \set Score.currentBarNumber = #58
  ais'16-2 _\markup "D · III"
  gis'16-1
  ais'16-2
  b'16-3
  cis''16-4
  b'16-3
  cis''16-4
  dis''16-3 _\markup "D · V"
  eis''16-4
  dis''16-3
  cis''16-2
  b'16-1
  ais'16-2 _\markup "D · III"
  gis'16-1
  gis'8-1
  r2
  eis''16-2 _\markup "A · III"
  dis''16-1
  eis''16-2
  fis''16-3
  gis''16-4
  fis''16-3
  gis''16-4
  ais''16-3 _\markup "A · V"
  b''16-4
  ais''16-3
  gis''16-2
  fis''16-1
  eis''16-2 _\markup "A · III"
  dis''16-1
  dis''8-1
  r2
  \bar "|."
} \layout { } }
