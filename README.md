# Markaz At-Ta'allum — Supabase Edition

Versi ini mempertahankan tampilan dan alur dashboard website Markaz lama, tetapi memindahkan sumber data aplikasi ke Supabase.

## Cara menjalankan website di Windows (penting)

Jangan klik `index.html`, `login.html`, atau file HTML lain langsung dari File Explorer. Browser akan membuka alamat `file://` dan memblokir pemuatan JavaScript ES Modules.

1. Ekstrak seluruh ZIP ke satu folder.
2. Klik dua kali `Mulai-Markaz.bat`.
3. Browser akan membuka `http://127.0.0.1:8088`.
4. Biarkan jendela server tetap terbuka selama website digunakan.
5. Untuk menghentikan server, tekan `Ctrl+C` pada jendela server.

Launcher menggunakan Node.js jika tersedia, lalu mencoba Python sebagai alternatif. Jika keduanya belum terpasang, pasang salah satunya terlebih dahulu.

## Yang berubah

- Database aplikasi: Supabase PostgreSQL dengan nama tabel dan kolom Bahasa Indonesia.
- Autentikasi: Supabase Auth (email/password). Login Google telah dinonaktifkan sesuai keputusan pemilik.
- Penyimpanan video: Supabase Storage bucket privat `berkas-markaz`.
- Video besar: unggah resumable menggunakan TUS.
- Dashboard: santri, guru, admin, dan eksekutif membaca sumber data Supabase yang sama.
- Jadwal, absensi, materi, pengumuman, KTA, mutaba'ah, program, paket, dan penugasan tidak lagi bergantung pada Google Sheets.
- Tidak ada seed akun demo atau database lokal aplikasi.
- Data lama tidak diimpor; database baru dimulai kosong.

## Struktur berkas utama

- `supabase-client.js` — URL dan Publishable Key Supabase.
- `config.js` — adapter data, pemetaan nama tabel/kolom, Auth, Storage, dan sinkronisasi.
- `app.js` — logika website dan seluruh dashboard.
- `index.html`, `login.html`, `register.html`, `student-dash.html`, `teacher-dash.html`, `admin-dash.html`, `executive-dash.html` — halaman website.
- `styles.css`, `motion.js` — tampilan dan animasi.
- `sql/` — SQL tambahan yang dibutuhkan integrasi aplikasi.

## Pemasangan database tambahan

SQL struktur dan penamaan 01–05 sebelumnya sudah dijalankan. **Jangan jalankan ulang SQL 01–05.**

Jalankan file tambahan ini satu per satu di Supabase SQL Editor:

1. `sql/06A_profil_otomatis_auth.sql`
2. `sql/06B_hak_akses_integrasi_dashboard.sql`
3. `sql/06C_akses_berkas_materi.sql`
4. `sql/07_perbaikan_auth_dan_modul_keuangan.sql` — perbaikan detail santri pada trigger Auth & tabel modul keuangan (`markaz_tagihan`, `markaz_pembayaran`).
5. `sql/08_penyesuaian_kolom_acuan_dan_katalog_master.sql` — penambahan kolom operasional sesuai acuan spreadsheet (`nomor_wa_ortu`, `jenis_ujian`, `tanggal`, `nilai` 0–100, `metode_absen`) sekaligus pengisian katalog resmi 10 Program & 25 Maddah Markaz.

### Edge Functions (`supabase/functions/`)

- `buat-akun-markaz`: pembuatan akun staf (`admin`, `teacher`, `executive`) & santri via Admin API serta sinkronisasi status aktif/nonaktif.
- `webhook-pembayaran-kris`: kerangka webhook payment gateway KRIS/QRIS (membutuhkan secret `KRIS_MERCHANT_ID`, `KRIS_API_KEY`, dan `KRIS_WEBHOOK_SECRET`).

File 06D adalah template aktivasi akun eksekutif pertama, bukan bagian dari tiga SQL di atas. Edit emailnya terlebih dahulu sebelum dijalankan.

## Aktivasi eksekutif pertama

Karena database baru tidak memiliki akun demo:

1. Deploy website.
2. Buka `register.html` dan daftarkan akun pertama menggunakan data lengkap.
3. Jika konfirmasi email Supabase aktif, konfirmasi email tersebut.
4. Buka `sql/06D_aktivasi_eksekutif_pertama.sql`.
5. Ganti `EMAIL_PENDAFTAR` dengan email akun pertama.
6. Jalankan SQL tersebut di SQL Editor.
7. Login melalui `login.html`.

Akun pertama akan menjadi `executive` dengan kode `EXE-01`. Jangan berikan akses eksekutif kepada akun yang tidak dipercaya.

## Pengaturan Supabase Auth

Di Supabase Dashboard:

- Pastikan Email provider aktif.
- Atur Site URL ke domain website yang digunakan.
- Tambahkan URL `login.html` pada Redirect URLs.
- Untuk Google OAuth, aktifkan Google provider dan masukkan Client ID/Secret dari Google Cloud. Tambahkan URL callback Supabase yang ditampilkan pada pengaturan provider ke Google Cloud.
- Google OAuth tersedia untuk akun yang sudah terhubung. Pendaftaran santri baru sebaiknya menggunakan formulir lengkap agar data paspor dan keluarga tercatat.

## Pembuatan akun guru

1. Eksekutif membuat profil guru dari dashboard.
2. Profil baru berstatus menunggu undangan.
3. Buka Supabase Dashboard → Authentication → Users → Invite User.
4. Undang alamat email yang sama dengan profil guru.
5. Trigger SQL 06A akan menghubungkan akun Auth ke profil guru dan mengaktifkannya setelah akun Auth dibuat.
6. Eksekutif mengatur penugasan dan jadwal guru.

Akun admin tambahan dapat dibuat melalui proses provisioning terkontrol oleh pemilik database; jangan memberi role admin melalui form publik.

## Penyimpanan video

Bucket privat: `berkas-markaz`.

Pola jalur berkas:
- `<UUID_AUTH>/rekaman/<nama-berkas>`
- `<UUID_AUTH>/materi/<nama-berkas>`
- `<UUID_AUTH>/dokumen/<nama-berkas>`
- `<UUID_AUTH>/foto/<nama-berkas>`

Pengajar hanya dapat mengunggah ke folder UUID akunnya. Admin/eksekutif dapat mengelola berkas sesuai kebijakan Storage. Santri hanya dapat memperoleh signed URL untuk materi yang boleh diaksesnya.

Atur batas ukuran file di Supabase Dashboard → Storage sesuai paket project. TUS digunakan untuk video lebih besar dari 6 MB; batas maksimum project tetap berlaku.

## Catatan keamanan dan kompatibilitas

- Publishable Key berada di frontend dan memang dirancang untuk publik.
- Service Role Key tidak digunakan dan tidak boleh dimasukkan ke frontend.
- RLS tetap menjadi lapisan otorisasi database.
- Password tidak disimpan di tabel profil.
- Nama tabel/kolom database memakai Bahasa Indonesia. Nilai role/status internal seperti `student`, `teacher`, `admin`, `executive`, `active`, dan `pending` tetap dipertahankan agar aturan aplikasi dan constraint konsisten.
- Supabase Auth menyimpan sesi login pada penyimpanan browser melalui SDK. Ini bukan database aplikasi; data Markaz tidak disimpan di localStorage atau IndexedDB.
- Login password menggunakan email. Login NIA/kode belum diaktifkan pada versi ini karena Supabase Auth memerlukan email untuk `signInWithPassword`.
- Payment gateway/QRIS belum diintegrasikan pada paket migrasi ini.

## Menjalankan pemeriksaan kode

Dengan Node.js 18 atau lebih baru:

```bash
npm run check
```

Website dapat dipasang pada hosting statis yang mendukung ES modules dan HTTPS. Pastikan seluruh file dalam ZIP berada pada satu direktori root.
