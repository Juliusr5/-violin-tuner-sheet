# Alung Violin 🎻

Aplikasi web (PWA) untuk biola yang bisa dipasang di iPhone seperti aplikasi biasa:

- **Tuner** — mendengarkan biola lewat mikrofon iPhone (algoritma YIN), mode Auto (deteksi senar G/D/A/E otomatis), pilih senar manual, atau Kromatik. Referensi A4 bisa diatur (430–450 Hz, mis. 442). Ada tombol nada referensi.
- **Metronom** — 30–240 BPM, birama 2/4 s.d. 12/8 dengan aksen, subdivisi (seperdelapan, triol, seperenambelas), 3 jenis suara, tap tempo.
- **Posisi Jari & Not** — papan jari interaktif: semua not di 4 senar (G3–E7), posisi 1–7 dengan nomor jari. Pilih **Do = C, G, D, A, E, B, F♯, F, B♭, E♭, A♭, D♭** (solmisasi relatif): papan jari menampilkan do-re-mi / angka 1 2 3 sesuai nada dasar, Do ditandai hijau, dan pola jari tiap senar (jari rapat/renggang). Ketuk not untuk mendengar nadanya dan melihatnya di paranada lengkap dengan tanda kunci.
- **Partitur** — upload PDF music sheet, disimpan di perangkat (IndexedDB) sehingga bisa dibuka offline. Dibaca **per halaman** seperti partitur asli: geser, ketuk pinggir kanan/kiri, atau pakai pedal page-turner Bluetooth; dua halaman berdampingan saat layar dimiringkan; ketuk tengah untuk layar penuh. Metronom lengkap (tempo, birama, ketukan, suara, tap) bisa dibuka langsung dari layar partitur. Ingat halaman terakhir, bisa ganti nama, hapus, dan bagikan.
- **Latihan (belajar lagu)** — play/pause sesuai tempo partitur: kursor hijau berjalan di partitur asli, papan jari menunjukkan senar, nomor jari, posisi, dan arah gesek untuk not yang sedang dimainkan (plus not berikutnya). Iringan piano/vokal, suara biola pemandu, klik, hitungan masuk, atur kecepatan (30–150%), ulang birama A–B, dan **Mode Tunggu**: aplikasi mendengarkan biola lewat mikrofon dan baru maju setelah not yang benar dimainkan. Data latihan diimpor dari **MusicXML** (export MuseScore) atau file `.alung.json`.

Tidak perlu server/backend — semua berjalan di browser. pdf.js disertakan di `vendor/pdfjs` (lisensi Apache-2.0). Di mode Latihan, penjarian otomatis meminimalkan pindah senar (tidak pernah pindah senar untuk ½ atau 1 nada; lebih baik pindah posisi); tombol "📄 Jari partitur" kembali ke penjarian partitur, dan tombol "✎ Ubah jari" mengatur senar dan jari tiap not sesuai keinginanmu (tersimpan di iPhone). Suara piano di mode Latihan memakai sampel Salamander Grand Piano (CC-BY 3.0, Alexander Holm) di `vendor/piano`; suara biola pemandu memakai rekaman biola dari tonejs-instruments (MIT) di `vendor/violin`.

## Pasang di iPhone

1. Aplikasi harus dibuka lewat **https://** (mikrofon tidak bisa dipakai di http biasa). Cara termudah: GitHub Pages (lihat di bawah).
2. Buka alamatnya di **Safari**.
3. Ketuk tombol **Bagikan** → **Tambahkan ke Layar Utama** (Add to Home Screen).
4. Buka **Alung Violin** dari layar utama, ke tab Tuner, tekan **Mulai**, lalu izinkan mikrofon.

Tips:
- Jika metronom/nada referensi tidak bersuara, matikan mode senyap (silent switch) atau naikkan volume.
- Partitur tersimpan di perangkat. Kalau aplikasi dihapus dari layar utama, partitur ikut terhapus.

## Hosting dengan GitHub Pages

Workflow `.github/workflows/pages.yml` otomatis mempublikasikan aplikasi setiap ada push ke `main`.

1. Repo → **Settings → Pages** → *Build and deployment* → Source: **GitHub Actions**.
2. Merge kode ke `main` (atau jalankan workflow secara manual dari tab Actions).
3. Alamatnya: `https://<username>.github.io/<nama-repo>/`.

Catatan: GitHub Pages untuk repo **private** butuh akun GitHub Pro. Alternatifnya, jadikan repo public, atau seret folder ini ke [Netlify Drop](https://app.netlify.com/drop) / Cloudflare Pages.

## Coba di komputer

```bash
python3 -m http.server 8000
# buka http://localhost:8000  (localhost boleh memakai mikrofon)
```

## Struktur

```
index.html            tampilan 4 tab
css/style.css
js/app.js             penghubung UI
js/audio.js           AudioContext bersama, nama not, nada referensi
js/tuner.js           deteksi nada (YIN)
js/metronome.js       metronom (Web Audio look-ahead scheduler)
js/fingerboard.js     papan jari, posisi, paranada
js/library.js         penyimpanan PDF (IndexedDB)
js/viewer.js          penampil PDF (pdf.js)
sw.js                 cache offline
```
