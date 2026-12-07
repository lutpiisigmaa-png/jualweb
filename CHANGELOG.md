# Changelog — Markaz At-Ta'allum (Supabase Edition)

## 2026-12-06 — Audit Menyeluruh & Pengembangan Lanjutan

### Ditambahkan
- `supabase/functions/buat-akun-markaz/index.ts`: Edge Function server-side (Admin API) untuk membuat akun `admin`, `teacher`, `executive`, dan `student` dengan `app_metadata` (`markaz_created_by_staff: true`, `markaz_role`), serta sinkronisasi status aktif/nonaktif dengan `ban_duration` Auth tanpa menghapus riwayat.
- `supabase/functions/webhook-pembayaran-kris/index.ts`: Kerangka Edge Function webhook untuk integrasi payment gateway KRIS/QRIS (menunggu kredensial `KRIS_MERCHANT_ID`, `KRIS_API_KEY`, `KRIS_WEBHOOK_SECRET`).
- `sql/07_perbaikan_auth_dan_modul_keuangan.sql`:
  - Mengembalikan penyimpanan opsional `markaz_detail_santri` pada `markaz_buat_profil_auth()` tanpa mengganggu alur `06F`.
  - Menambahkan tabel `markaz_tagihan` dan `markaz_pembayaran` beserta RLS, indeks, dan trigger `updated_at` (skema periode campuran tanpa cicilan).
- `docs/PROJECT-AUDIT.md`: Laporan audit kondisi repository, status per fitur, dan catatan pengujian.
- Manajemen Akun Staf di Dashboard Eksekutif (`#staf`), Tambah Akun Santri di Dashboard Admin/Eksekutif, serta modul Keuangan & Tagihan (`#keuangan`) untuk Santri, Admin, dan Eksekutif.
- Ekspor CSV Absensi (`attendanceCsv`) dan CSV Keuangan (`financeCsv`), serta penerapan filter aktif pada `studentsCsv`.

### Diperbaiki
- `index.html`: Menghapus tautan portal redundan (`Masuk Portal 4 Role →`, `Masuk Portal →`, `Buka Portal →`), merapikan tombol topbar menjadi `Masuk`, serta memperbaiki port fallback `file://` dari `8080` ke `8088` pada seluruh halaman HTML.
- `config.js`:
  - Menghapus `signInWithGoogle()` (login Google tidak digunakan).
  - Memperbaiki `emailRedirectTo` dengan `new URL('login.html', location.href).href` agar kompatibel dengan subpath GitHub Pages.
  - Menambahkan deteksi email ganda saat `signUp` (`identities.length === 0`).
  - Mengoptimalkan `loadSnapshot()` agar hanya memuat tabel sesuai role (`student`, `teacher`, `admin`/`executive`).
  - Menambahkan fallback aman jika tabel `markaz_tagihan`/`markaz_pembayaran` (SQL 07) belum dijalankan di Supabase.
- `app.js`:
  - Menghapus tombol dan handler `#google-login`, menyederhanakan form registrasi calon santri, serta memperbarui teks agar sesuai alur `06F` (calon santri aktif tanpa NIA; NIA terbit setelah persetujuan program).
  - Memperbaiki `updateStudent()` agar tidak memblokir edit profil calon santri yang belum memiliki NIA, serta menambahkan validasi duplikasi NIA & nomor paspor sebelum commit.
  - Menyegarkan snapshot otomatis (`refreshDatabase()`) setelah `reviewEnrollment()` agar NIA baru dari trigger DB langsung tampil.
  - Menambahkan debounce pada input pencarian (`student-search`, `material-search`, `invoice-search`) dan pagination 25 baris/halaman pada tabel santri.
  - Memperbaiki teks catatan upload video di `openMaterialForm()` dan menampilkan progres unggahan TUS (`%`).

## 2026-12-06 (sesi lanjutan) — Perbaikan Peran Staf & Integrasi Xendit (Mode Test)

### Diperbaiki
- `supabase/functions/buat-akun-markaz/index.ts`: akun staf yang dibuat dari dashboard sempat terbentuk sebagai `student`. Ditambahkan pengaman server-side: setelah `createUser`, peran, kode (`ADM-/UST-/EXE-`), gelar, dan status dipaksa sesuai peran yang dipilih, lalu `app_metadata` disinkronkan ulang.
- `config.js`: `createXenditPayment()` mencoba slug `hyper-service` (URL aktual function di Supabase) lalu `buat-pembayaran-xendit`.

### Ditambahkan
- `supabase/functions/buat-pembayaran-xendit/index.ts`: membuat invoice Xendit dari `markaz_tagihan`. Secret `XENDIT_SECRET_KEY` hanya di Supabase Secrets. Jika `IDR` belum aktif di akun Xendit, otomatis dicoba ulang dengan mata uang bawaan akun.
- `supabase/functions/webhook-pembayaran-kris/index.ts`: diganti untuk memverifikasi header `x-callback-token` (`XENDIT_WEBHOOK_TOKEN`) lalu menandai tagihan `paid` dan mencatat `markaz_pembayaran`.
- `app.js`: tombol **Bayar QRIS / Xendit** untuk tagihan IDR (tetap ada **Konfirmasi Transfer** manual); pilihan mata uang `IDR`/`EGP` pada form tagihan.

### Status uji
- Santri → Edge Function → Xendit: **tersambung, checkout test terbuka** (diuji pemilik).
- QRIS: **belum bisa** — akun Xendit test belum berstatus Indonesia/IDR dan belum disetujui. `Terhambat — membutuhkan akses/credential`.
- Webhook pelunasan otomatis: `Dikerjakan — belum diuji live` (perlu URL callback terpasang di Xendit dan **Verify JWT dimatikan** pada `webhook-pembayaran-kris`).

## 2026-12-06 (sesi malam) — Penyelarasan Kolom & Katalog Master dari Spreadsheet Operasional

### Dianalisis dari Google Sheets Acuan (`Database_Murid`, `Data_Master`, `Sesi_Kelas`, `Log_Absensi`, `Sesi_Ujian`, `Log_Nilai`)
- **10 Program resmi:** `Pra-Musabaqah 2 I'dadi`, `1 Tsanawi`, `Pra-Musabaqah 2 Tsanawi`, `Matan`, `Dirosah Khossoh`, `Qobul Batch 19`, `Qobul Batch 19 Exclusive`, `Lughoh Azhary`, `Qobul Batch 18`, `Qobul 17`.
- **25 Maddah resmi:** `Fiqh`, `Hadits`, `Tafsir`, `Siroh`, `Dirosat`, `Tsaqofah`, `Ulum`, `Riyadhi`, `Nahwu Shorof`, `Tauhid`, `Tarikh`, `Balaghah`, `Mantiq`, `Arudh`, `Adab Nushus`, `Tajwid`, `Asfal`, `Ausat`, `A'la`, `Al-Ajurumiyyah`, `Al Binaa'`, `Mutaqoddim Awwal`, `Mutaqoddim Tsani`, `Mutawassith`, `Tuhfatul Ikhwan`.
- **Kolom operasional yang sebelumnya belum ada di Supabase:** `No_WA_Ortu`, `Jenis_Ujian` (`Mutabaah`, `Kelas`, `Ujian`, `Ujian Awal`, `Ujian Akhir`, `Ujian Lisan`), `Nilai` angka desimal `0–100`, serta `Metode_Absen`/`Waktu_Scan`.

### Ditambahkan & Diperbaiki
- `sql/08_penyesuaian_kolom_acuan_dan_katalog_master.sql`:
  - Menambahkan kolom `nomor_wa_ortu` pada `markaz_pengguna`, `jenis_ujian`, `tanggal`, `nilai` (`numeric(5,2)`) pada `markaz_evaluasi`, dan `metode_absen`, `waktu_scan` pada `markaz_absensi` secara idempoten.
  - Menyediakan pengisian otomatis (*seed* idempoten) **10 Program resmi, 25 Maddah resmi, pemetaan Program–Maddah, dan Paket standar** tanpa mengimpor data pribadi murid lama.
- `config.js` & `app.js`:
  - Menambahkan field **Nomor WhatsApp Orang Tua / Wali** pada registrasi calon santri, form kelola santri, tambah santri, dan CSV Santri (`No_WA_Ortu`).
  - Memperluas fitur Mutaba'ah menjadi **Nilai Ujian & Mutaba'ah** (mendukung `Jenis_Ujian`, `Tanggal`, dan `Nilai` desimal `0–100` baik titik maupun koma seperti `82,96`).
  - Menambahkan tabel **Log Nilai Ujian & Mutaba'ah** di Dashboard Guru serta tombol **Ekspor CSV Nilai** (`evaluationsCsv`) yang selaras dengan format `Log_Nilai`.

### Pembaruan Tambahan — Tambah & Hapus Program Khusus Eksekutif
- `app.js`:
  - Menambahkan fitur **Hapus Program** (`removeProgram`) dan **Hapus Paket** (`removePackage`) khusus role `executive` (dilindungi di UI, validasi fungsi `commit(['executive'])`, serta RLS Supabase `markaz_peran_pengguna_aktif() = 'executive'`).
  - Penghapusan program menolak penghapusan jika sudah ada riwayat santri/materi/nilai/tagihan agar data historis tidak rusak, dan otomatis membersihkan jadwal/penugasan/paket kosong jika program belum dipakai.
  - Menyempurnakan modal **Tambah Program** agar Eksekutif dapat langsung mencentang Maddah awal dan membuat Paket otomatis (`Mutqin` & `Pilihan Maddah`) dalam satu langkah.

### Pembaruan — Jembatan Otomatis Google Sheets → Supabase & Streak Santri
- `supabase/functions/sinkron-absensi-sheets/index.ts` (baru): menerima `Log_Absensi` + `Sesi_Kelas` dari Apps Script, mencocokkan santri (email/nama/nama resmi KTA), program, maddah, dan guru, lalu upsert ke `markaz_absensi` (`metode_absen = 'qr_kta'`). Sesi berstatus `Selesai` otomatis menandai `alpha` bagi santri terdaftar yang tidak hadir, sehingga streak reset. Dilindungi header `x-markaz-sync-secret` (`MARKAZ_SYNC_SECRET`).
- `scripts/AppsScript-Sinkron-Supabase.gs` (baru): pemicu terjadwal 5 menit di Spreadsheet.
- `docs/PANDUAN-SINKRON-SPREADSHEET.md` (baru): langkah pemasangan.
- `app.js`: kartu **Api Streak Istiqomah** kini tampil di ringkasan dashboard santri (sebelumnya fungsi ada tetapi belum dirender).
- Status: `Dikerjakan — belum diuji live` (perlu deploy function, secret, dan pemicu Apps Script).

## 2026-12-07 — Sinkronisasi Jadwal Harian, Migrasi & Klaim Otomatis Murid Lama, dan Urutan NIA

### Ditambahkan & Diperbaiki
- `sql/09_jadwal_harian_dan_klaim_akun_santri.sql`:
  - Tabel `markaz_jadwal_sesi` beserta RLS untuk menampilkan jadwal harian otomatis dari tab `Jadwal Umum` Spreadsheet (`1W2od2y...`) ke dashboard santri, guru, admin, dan eksekutif.
  - Fungsi `markaz_set_nia_terakhir(bigint)` untuk menyelaraskan `markaz_nia_seq` dengan nomor NIA terakhir di Spreadsheet agar NIA baru dari web tidak bentrok.
  - Pembaruan trigger `markaz_buat_profil_auth()`: jika murid lama yang sudah dimigrasi dari Spreadsheet (`id_pengguna_auth IS NULL`) mendaftar akun di `register.html` dengan emailnya, akun Auth baru otomatis tertaut ke profil, NIA, program, dan riwayat absen lamanya.
- `supabase/functions/sinkron-absensi-sheets/index.ts`: diperluas menjadi jembatan terpadu 4 mode (`sync_schedules`, `migrate_students`, `pull_enrollments`, dan sinkronisasi `Log_Absensi` + `Sesi_Kelas`).
- `config.js` & `app.js`: memuat dan menampilkan `markaz_jadwal_sesi` (`sessionSchedules`) di bagian **Jadwal Halaqah** sesuai program & maddah aktif santri.
- `scripts/AppsScript-Sinkron-Jadwal.gs` & `scripts/AppsScript-Sinkron-Supabase.gs`: skrip siap tempel untuk kedua Spreadsheet (Jadwal dan Absensi/Murid).
- Status: `Dikerjakan — belum diuji live`.

### Pembaruan — Video Landing Page (`Markas.mp4`) Dipindah ke Supabase Storage
- `sql/10_bucket_media_publik.sql`: membuat bucket publik `media-publik` (terpisah dari bucket privat `berkas-markaz`) dengan kebijakan baca publik & kelola khusus `admin`/`executive`.
- `index.html`: mengarahkan video landing (`Markas.mp4` dan `lms-demo.mp4`) langsung ke `https://pzlxsizsxkatrsqclepy.supabase.co/storage/v1/object/public/media-publik/...` (dengan fallback lokal) agar file video besar tidak perlu di-upload ke GitHub.

### Pembaruan — Galeri Foto Guru/Kegiatan/Logo & Developer Console (`dev-dash.html`)
- `sql/11_media_galeri_dan_pengaturan_dev.sql`: menambahkan tabel `markaz_media_galeri` (kategori `logo`, `pengajar`, `fasilitas`, `kegiatan`) dan `markaz_pengaturan_situs` (feature flags & custom widgets) pada project Supabase yang sama dengan bucket publik `media-publik` dan RLS ketat (`admin`/`executive` untuk galeri, khusus `executive` untuk pengaturan situs).
- `config.js` & `app.js`:
  - Menambahkan panel **Logo, Foto Guru & Galeri Kegiatan** (`#galeri`) pada Dashboard Admin dan Eksekutif untuk mengunggah gambar langsung ke Supabase Storage (`media-publik`).
  - Logo resmi yang diunggah otomatis menggantikan logo SVG bawaan di landing page & seluruh dashboard; foto pengajar, fasilitas, dan kegiatan otomatis mengisi slot kosong di `index.html` dengan fitur zoom lightbox.
- `dev-dash.html` (baru — tersembunyi dari menu publik, hanya dapat diakses akun `executive` yang login):
  - **System Health & Ping Edge Functions** (cek status live seluruh Edge Functions + ringkasan tabel).
  - **Feature Flags & Banner Pengumuman Global** (toggle video landing, Xendit, kartu streak, galeri publik, dan banner global secara real-time).
  - **Feature Builder** (tambah/hapus widget atau kartu fitur kustom langsung ke halaman depan atau dashboard role tertentu tanpa edit kode).
  - **Database Explorer** (inspeksi 22 tabel & unduh JSON per tabel).
- Status: `Dikerjakan — belum diuji live` (jalankan SQL 11 terlebih dahulu di Supabase SQL Editor).

### Pembaruan — UI/UX Dashboard Interaktif + Maskot Taalo (HP, Tablet, & Laptop)
- `assets/taalo/`: menambahkan paket 4 pose konsisten maskot robot **Taalo** (`taalo-peek.jpg`, `taalo-celebrate.jpg`, `taalo-study.jpg`, `taalo-fly.jpg`).
- `taalo.js` (baru): pengontrol interaksi Taalo (animasi mengambang, pelacakan arah kursor di desktop/tablet, lompat pantul & ganti pose saat diklik/tap, serta gelembung ucapan kontekstual per role).
- `styles.css` & `app.js`:
  - Menghadirkan **Taalo Hero Stage** bergaya *soft-rounded playful card* (terinspirasi referensi Dribbble) dengan warna biru–oranye khas Markaz di Dashboard Santri, Guru, Admin, dan Eksekutif.
  - Menambahkan kartu **Streak 7 Hari** & **Progres Materi** bergaya *pill* di Santri, serta **Antrean Verifikasi & Keaktifan Santri** di Admin/Eksekutif.
  - Mengubah navigasi bawah mobile/tablet (`.mobile-nav`) menjadi *floating pill dock* yang nyaman untuk HP & Tablet.
