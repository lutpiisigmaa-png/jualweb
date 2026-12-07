# Laporan Pemeriksaan Markaz Supabase Edition

## Pemeriksaan yang sudah dilakukan

- `node --check supabase-client.js` — LULUS.
- `node --check config.js` — LULUS.
- `node --check app.js` — LULUS.
- `node --check motion.js` — LULUS.
- `npm run check` — LULUS.
- Pemeriksaan statis bahwa impor `app.js` tersedia pada `config.js` — LULUS.
- Pencarian referensi runtime `localStorage`, IndexedDB, Google Apps Script, Google Sheets, dan `student-sheets.js` pada kode aplikasi utama — tidak ditemukan.

## Belum dapat diverifikasi dari sesi ini

- SQL 06A–06C belum dijalankan langsung pada project Supabase.
- Belum ada koneksi browser langsung ke project untuk menguji Auth, RLS, Storage, dan CRUD.
- Belum diuji login Google karena provider/redirect harus diaktifkan pada Supabase dan Google Cloud.
- Belum diuji unggahan video live dan batas ukuran file pada paket project.
- Belum dilakukan uji end-to-end untuk seluruh role.

## Sebelum dipakai operasional

1. Jalankan SQL 06A, 06B, dan 06C berurutan.
2. Buat akun eksekutif pertama menggunakan 06D.
3. Aktifkan konfigurasi Google OAuth bila diperlukan.
4. Uji registrasi santri, verifikasi admin, login, pendaftaran program, absensi guru, materi/video, KTA, dan pengumuman.
5. Pastikan kebijakan RLS di Supabase sesuai kebutuhan lembaga.

Paket ini tidak mengklaim pengujian live Supabase berhasil sebelum langkah tersebut dilakukan.


## Optimasi performa tambahan

- Halaman login/registrasi tidak lagi memuat snapshot database penuh saat pertama dibuka.
- Bootstrap login/registrasi hanya memeriksa sesi dan mengambil satu profil akun jika sesi sudah ada.
- Ditambahkan server lokal Windows untuk mencegah website dibuka dengan skema `file://`.
- Ditambahkan peringatan visual pada seluruh halaman bila pengguna membuka HTML secara langsung.

Pengujian performa jaringan nyata tetap memerlukan website dijalankan melalui server dan project Supabase yang aktif.
