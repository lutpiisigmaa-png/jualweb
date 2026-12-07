# Laporan Migrasi Kode Markaz ke Supabase

## Baseline

Source of truth untuk tampilan dan fitur adalah ZIP website asli `m2(3).zip`. File HTML/CSS dan motion layer dipertahankan. Logika penyimpanan lokal dan integrasi Google Sheets tidak dipakai lagi.

## Pemetaan tabel database

| Modul JavaScript | Tabel Supabase |
|---|---|
| users | `markaz_pengguna` |
| studentDetails | `markaz_detail_santri` |
| programs | `markaz_program` |
| packages | `markaz_paket` |
| subjects | `markaz_mata_pelajaran` |
| programSubjects | `markaz_program_mata_pelajaran` |
| assignments | `markaz_penugasan_pengajar` |
| schedules | `markaz_jadwal` |
| enrollments | `markaz_pendaftaran_program` |
| enrollmentSubjects | `markaz_pendaftaran_mata_pelajaran` |
| attendance | `markaz_absensi` |
| materials | `markaz_materi` |
| announcements | `markaz_pengumuman` |
| evaluations | `markaz_evaluasi` |
| learning | `markaz_progres_belajar` |
| ktaNames | `markaz_nama_kta` |
| ktaRequests | `markaz_pengajuan_kta` |

## Perubahan kode

- `config.js` menjadi adapter Supabase; nama properti internal JavaScript dipetakan ke nama tabel/kolom Indonesia.
- `initializeDatabase()` memuat snapshot yang diizinkan oleh RLS.
- `mutateDatabase()` membuat perubahan lokal sementara dan menyimpannya ke tabel Supabase melalui antrean operasi; form dan aksi menunggu `flushDatabaseWrites()`.
- `login()` dan `registerStudent()` menggunakan Supabase Auth.
- Profil santri dibuat oleh trigger Auth dengan status `pending`.
- Admin/eksekutif melengkapi identitas, NIA, dan mengaktifkan akun.
- Profil guru dibuat eksekutif sebagai `pending`; undangan Auth menghubungkan akun guru ke profilnya.
- Video diunggah ke Storage privat; unggahan di atas 6 MB memakai TUS.
- Dashboard santri memperoleh jadwal, absensi, materi, dan pengumuman dari Supabase.
- Dashboard guru memperoleh daftar santri yang diampu melalui view terbatas.
- Tidak ada lagi Google Apps Script/Google Sheets sebagai runtime data.

## Kebijakan yang ditambahkan pada SQL 06A–06C

- Trigger pembuatan profil setelah pembuatan akun Auth.
- Kebijakan insert profil guru yang hanya dapat dilakukan eksekutif.
- Kebijakan update profil santri oleh admin/eksekutif tanpa memberi akses perubahan role atau email dari frontend.
- Kebijakan pengajuan program oleh santri.
- Kebijakan absensi dan evaluasi guru berdasarkan penugasan.
- Kebijakan pengajuan KTA milik santri.
- View terbatas untuk daftar santri pada guru dan daftar pengajar pada santri.
- Pembacaan pengumuman publik.
- Akses signed URL Storage berdasarkan hak akses materi.

## Batasan yang disengaja

- Tidak ada impor data lama.
- Tidak ada akun demo.
- Login email/password dan Google OAuth; login menggunakan NIA/kode belum diaktifkan.
- Pengelolaan akun admin tambahan tetap melalui provisioning terkontrol.
- Payment gateway belum termasuk dalam migrasi ini.


## Optimasi performa setelah uji tampilan lokal

- Ditemukan screenshot menggunakan `file://`; ES Modules tidak boleh dijalankan dengan membuka HTML langsung dari File Explorer.
- Ditambahkan `Mulai-Markaz.bat` dan `server.js` untuk menjalankan website pada `http://127.0.0.1:8088`.
- Semua halaman HTML kini menampilkan instruksi yang jelas jika dibuka melalui `file://`.
- Halaman login/registrasi menggunakan `initializeAuthPage()`: tidak memuat lima tabel publik atau seluruh 17 tabel sebelum formulir ditampilkan.
- Login hanya mengambil profil akun yang sedang masuk; pemuatan data dashboard dilakukan setelah perpindahan ke dashboard.
