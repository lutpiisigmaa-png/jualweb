# Pembaruan Performa Markaz

## Perbaikan yang dibuat

1. **Mencegah salah cara membuka website**
   - Ditambahkan `Mulai-Markaz.bat`.
   - Ditambahkan `server.js`.
   - Website dijalankan lewat `http://127.0.0.1:8088`, bukan `file://`.
   - Semua halaman menampilkan petunjuk jika dibuka langsung dari File Explorer.

2. **Form login dan pendaftaran lebih cepat**
   - Login/registrasi tidak lagi menunggu pemuatan lima tabel publik.
   - Login/registrasi tidak lagi memuat seluruh tabel database.
   - Saat belum login, hanya status sesi Supabase yang diperiksa.
   - Saat sesi sudah ada, hanya profil akun terkait yang dibaca.
   - Data dashboard dimuat setelah pengguna masuk ke dashboard.

3. **Pemeriksaan teknis**
   - `node --check` untuk seluruh JavaScript: lulus.
   - `npm run check`: lulus.
   - Server lokal diuji melalui HTTP dan berhasil mengembalikan `login.html` dengan status 200.

## Yang belum diklaim

Pengujian langsung ke project Supabase, autentikasi live, dan pengukuran waktu muat jaringan belum dilakukan dari lingkungan ini. Setelah dijalankan di komputer pengguna, waktu nyata dapat diukur untuk dashboard dan koneksi internet yang digunakan.
