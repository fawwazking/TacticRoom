# PRD TacticRoom untuk MVP

TacticRoom membantu pelatih tim sepak bola amatir menyiapkan taktik dan memastikan pemain melihat instruksi yang sama. MVP berfokus pada papan taktik interaktif, penyimpanan strategi, pembagian akses tim, perubahan langsung dari pelatih ke pemain, dan diskusi taktik.

Status: Draft v1 untuk implementasi portofolio intern. Tanggal: 1 Desember 2026. Platform: aplikasi web responsif. Bahasa antarmuka: Indonesia. Keputusan awal: React + TypeScript + Tailwind, Go, dan PostgreSQL. Backend dapat diganti FastAPI bila pengembang lebih menguasai Python tanpa mengubah kebutuhan produk.

# Masalah dan hasil yang dituju

Hipotesis masalah: pelatih menyebarkan instruksi lewat gambar dan chat yang terpisah; pemain kesulitan mengetahui strategi terbaru serta konteks komentar. Hipotesis ini perlu diuji dengan 1–2 pelatih dan 3–5 pemain sebelum pengembangan lanjutan.

Hasil utama: pelatih dapat membuat taktik, menyimpannya, dan membagikan versi yang sama kepada anggota tim. Pemain dapat memahami instruksi dan memberi komentar dari ponsel. Demo portofolio harus menunjukkan alur lengkap dari interaksi UI ke API, database, dan pembaruan langsung.

# Pengguna dan hak akses

| Pengguna | Kebutuhan utama | Izin MVP |
| --- | --- | --- |
| Pelatih pemilik tim | Menyiapkan strategi dan mengelola anggota | Membuat tim, mengundang dan menghapus pemain, membuat dan mengedit taktik, membagikan taktik, komentar |
| Pemain anggota | Membaca instruksi dan bertanya | Membaca taktik yang dibagikan di timnya, menerima perubahan langsung, komentar |
| Pengunjung | Masuk atau menerima undangan | Login, daftar, melihat detail undangan terbatas setelah autentikasi |

Satu tim memiliki satu pelatih pemilik pada MVP. Role berlaku per tim; tidak dipilih bebas saat login. Pemain tidak dapat mengubah taktik atau mengundang anggota melalui UI maupun API. Pengguna di luar tim tidak dapat membuka taktik melalui URL atau WebSocket. Draf hanya terlihat oleh pelatih.

# Tujuan dan ukuran keberhasilan

Target berikut adalah kriteria penerimaan, bukan hasil pengukuran yang sudah dicapai.

- Pelatih baru menyelesaikan pembuatan tim dan taktik pertama dalam 5 menit pada uji tugas sederhana.
- Pelatih dapat menata 11 penanda pemain, memberi judul, menyimpan, memuat ulang halaman, dan mendapatkan posisi yang sama.
- Pada demo dua browser di jaringan stabil, perubahan posisi muncul pada viewer dalam target p95 kurang dari 1 detik. Ukur minimal 100 pembaruan dengan timestamp server dan viewer; catat lingkungan uji.
- Seluruh skenario pengujian akses lintas tim dan percobaan edit oleh pemain ditolak backend.
- Lima peserta uji dapat menemukan taktik terbaru dan mengirim komentar tanpa bantuan; catat waktu serta titik kebingungan.
- Alur pemain dapat digunakan pada viewport 390 px tanpa gulir horizontal halaman.

# Cakupan MVP

| ID | Kebutuhan | Kriteria penerimaan |
| --- | --- | --- |
| F01 | Daftar, login, logout | Email dan password berlabel; validasi per field; password tidak pernah disimpan mentah; sesi berakhir saat logout |
| F02 | Membuat tim | Nama wajib 2–60 karakter; pelatih mendapat membership owner; tim baru menampilkan langkah awal yang jelas |
| F03 | Undangan pemain | Pelatih membuat tautan dengan token acak yang disimpan sebagai hash; berlaku 7 hari dan sekali pakai; dapat dicabut; akun login menerima undangan dalam satu transaksi |
| F04 | Pustaka taktik | Daftar milik tim; pencarian judul, filter Draf/Dibagikan, miniatur formasi; keadaan kosong menyediakan aksi Buat taktik |
| F05 | Editor taktik | Preset 4-3-3 dan 4-4-2, 11 pemain, nomor dan label, drag dalam batas lapangan, panah arah sederhana, judul, fase permainan, dan catatan instruksi |
| F06 | Simpan dan bagikan | Simpan manual dengan indikator Menyimpan/Tersimpan/Gagal; bagikan hanya setelah simpan berhasil; taktik dibagikan tetap dapat diperbarui pelatih dan berlabel Sedang diedit saat perubahan langsung berlangsung |
| F07 | Pembaruan langsung | Satu pelatih aktif mengedit, pemain melihat; status koneksi eksplisit; setelah tersambung ulang viewer meminta snapshot terbaru dan urutan versi, bukan menerapkan event lama |
| F08 | Diskusi | Komentar tingkat taktik dengan penulis dan waktu; maksimal 1.000 karakter; komentar kosong ditolak; penulis dapat menghapus komentarnya sendiri |
| F09 | Anggota tim | Daftar pelatih/pemain, status undangan, cabut undangan, hapus pemain dengan konfirmasi; akses HTTP dan socket pemain yang dihapus dicabut |
| F10 | Responsif dan aksesibilitas | Editor penuh untuk desktop/tablet landscape; pemain membaca dan komentar di ponsel; posisi dapat diubah lewat input X/Y atau tombol arah tanpa drag |

Batas data awal: 30 anggota per tim, 11 penanda pemain per taktik, maksimal 20 panah. Batas ini keputusan desain MVP dan dapat ditinjau ulang.

# Pengembangan setelah MVP

P1: rangkaian langkah taktik dan animasi playback, duplikasi taktik, notifikasi dalam aplikasi, riwayat versi yang dapat dipulihkan.

P2: beberapa pelatih mengedit bersamaan, sesi latihan dan presensi, unggahan video, ekspor PDF, dashboard analitik pertandingan.

Pembayaran, live score, prediksi hasil pertandingan, AI rekomendasi strategi, dan kolaborasi offline tidak termasuk MVP. Desain awal menampilkan fitur yang termasuk MVP; animasi tidak dijadikan syarat selesai versi pertama.

# Alur produk

## Pelatih

Daftar atau login → buat tim → dashboard awal → buat taktik → pilih formasi → atur pemain dan panah → isi instruksi → simpan → bagikan ke tim → salin undangan pemain → buka taktik bersama → tanggapi komentar.

## Pemain

Buka tautan undangan → login atau daftar → lihat nama tim dan role Pemain → gabung → dashboard tim → buka taktik dibagikan → baca instruksi dan perubahan langsung → tulis komentar.

## Penyuntingan dan konflik

Perubahan posisi diterapkan lokal segera. Setelah drag selesai, kirim posisi dengan base_version; tombol Simpan menunggu semua operasi selesai. Backend mengesahkan izin dan versi, menyimpan atomik, lalu menyebarkan event. Posisi yang belum tersimpan tidak diumumkan sebagai Tersimpan.

Jika pelatih membuka dua tab dan versi bertabrakan, tab lama menerima konflik 409. UI menjaga salinan lokal, menawarkan Muat versi terbaru atau Salin catatan lokal; tidak menimpa diam-diam. Viewer yang kehilangan koneksi tetap membaca snapshot terakhir dengan label waktu pembaruan dan tombol Sambungkan lagi. Penyuntingan diblokir saat offline sambil mempertahankan perubahan lokal yang belum terkirim.

# Struktur halaman dan desain

| Layar | Isi dan aksi utama |
| --- | --- |
| Login dan daftar | Identitas produk, form berlabel, error inline, kembali ke undangan setelah login |
| Mulai tim | Buat tim atau terima undangan, penjelasan peran, keadaan tim belum ada |
| Dashboard pelatih | Taktik terbaru, ringkasan tim, aktivitas, Buat taktik, Undang pemain |
| Pustaka taktik | Pencarian, filter status, kartu miniatur, buka editor |
| Editor pelatih | Toolbar, lapangan dominan, panel pemain/properti, instruksi, Simpan, Bagikan, status sinkronisasi |
| Viewer pemain | Mode Lihat saja, lapangan, instruksi, daftar penonton, komentar; tanpa kontrol edit |
| Tim dan undangan | Daftar anggota, peran, status, dialog buat/salin/cabut undangan |
| Dashboard dan viewer mobile | Navigasi ringkas, lapangan responsif, tab Instruksi/Diskusi, composer komentar |
| Keadaan sistem | Kosong, memuat, gagal simpan, terputus, konflik versi, undangan kedaluwarsa |

Arah visual: workspace sepak bola kontemporer. Latar terang hangat, navigasi hijau sangat gelap, aksen lime pada aksi utama, dan lapangan hijau. Data contoh menggunakan Garuda Muda FC, formasi 4-3-3, serta taktik Build up dari belakang. Identitas dan data tim bersifat fiktif.

Desktop 1440 px memakai sidebar 216 px dan konten dengan gutter 32 px. Editor mengutamakan lapangan serta panel konteks; viewer mobile 390 px mengutamakan baca dan diskusi. Ukuran teks utama 16 px, kontrol minimum 44 px, radius 8/12/16 px, ritme jarak 4/8 px. Status memakai teks dan simbol, tidak hanya warna. Bahasa label konsisten dalam Indonesia, dengan istilah sepak bola yang lazim seperti build up dan pressing.

# Aturan interaksi

- Tombol utama selalu menunjukkan aksi terdekat: Buat taktik, Simpan, Bagikan, atau Kirim komentar.
- Bagikan membuka konfirmasi berisi siapa yang akan mendapat akses. Draf ditandai jelas; share tidak membuat tautan publik.
- Formasi baru dapat memindahkan semua pemain; minta konfirmasi bila susunan telah diubah. Judul dan instruksi tetap dipertahankan.
- Input X/Y menggunakan koordinat relatif 0–100 dan dibatasi di dalam lapangan. Drag dan input numerik menghasilkan data yang sama pada layar berbeda.
- Pada layar kecil, pelatih mendapat penjelasan untuk membuka editor penuh di layar lebih lebar, sementara baca taktik tetap tersedia.
- Komentar menampilkan keadaan Mengirim, Terkirim, atau Gagal dengan Coba lagi. Request berulang memakai client_request_id agar tidak membuat komentar duplikat.
- Dialog menahan fokus, dapat ditutup dengan Escape, dan mengembalikan fokus ke pemicu. Semua kontrol mempunyai label yang terbaca screen reader.
- Motion transisi 150–200 ms; reduced motion menghapus gerakan non-esensial. Tidak ada autoplay taktik pada MVP.
- Tindakan menghapus pemain atau mencabut undangan memerlukan konfirmasi yang menyebut nama sasaran.

# Rancangan data dan integrasi

| Entitas | Data utama |
| --- | --- |
| users | id, name, email, password_hash |
| teams | id, name, owner_id |
| memberships | user_id, team_id, role; pasangan unik |
| invitations | id, team_id, token_hash, expires_at, accepted_by, revoked_at |
| tactics | id, team_id, title, phase, formation, instructions, status, version, updated_by, updated_at |
| tactic_players | tactic_id, marker_id, shirt_number, label, x, y |
| tactic_arrows | tactic_id, arrow_id, start_x, start_y, end_x, end_y |
| comments | id, tactic_id, author_id, body, client_request_id, created_at |

Endpoint inti: POST /auth/register, POST /auth/login, POST /auth/logout; GET/POST /teams; GET /teams/:id/members; POST /teams/:id/invitations; POST /invitations/:token/accept; GET/POST /teams/:id/tactics; GET/PATCH /tactics/:id; POST /tactics/:id/share; GET/POST /tactics/:id/comments. Endpoint pencabutan anggota dan undangan hanya untuk owner.

WebSocket /ws/teams/:id/tactics/:id memerlukan sesi dan membership sah. Event membawa tactic_id, version, type, payload, dan server_timestamp. Event awal berupa snapshot; event lanjutan tactic.updated, comment.created, presence.changed, atau access.revoked. Presence bersifat sementara. Urutan database menjadi sumber kebenaran. REST menyediakan pembacaan ulang bila socket gagal.

Frontend: React + TypeScript + Tailwind, React Router, TanStack Query untuk data server, SVG untuk lapangan dan penanda. Backend: Go REST API dan WebSocket. Database: PostgreSQL dengan migration. Cookie sesi HttpOnly, Secure di production, proteksi CSRF untuk request yang memerlukannya, hash password yang sesuai, validasi input, pembatasan login dan pesan socket. Tidak membutuhkan API data sepak bola eksternal untuk MVP.

# Kualitas dan kriteria selesai

Target kapasitas demo: 1 pelatih dan hingga 10 viewer per taktik aktif. Target ini perlu diukur dan tidak menyatakan kesiapan skala produksi.

- Unit test untuk pemeriksaan izin, validasi koordinat, penerimaan undangan, dan perubahan versi.
- Integration test untuk simpan posisi, penolakan update basi, pencabutan akses, serta komentar idempoten.
- Uji dua browser untuk sinkronisasi, putus/sambung koneksi, dan pemulihan snapshot.
- Uji end-to-end untuk pelatih membuat dan membagikan taktik, pemain bergabung dan berkomentar, serta penolakan pemain yang mencoba mengedit.
- Uji keyboard untuk login, dialog, navigasi, serta perubahan posisi tanpa drag; periksa kontras teks dan fokus.
- README memuat masalah, cara menjalankan, akun demo, diagram data, keputusan teknis, dan keterbatasan yang diketahui. Repository memakai branch fitur, commit bertahap, pull request, serta CI untuk lint/build dan pengujian utama.
- Deliverable portofolio: demo online dengan data fiktif, dua akun role berbeda, video demo 60–90 detik, dokumentasi API, dan instruksi reset data demo.

# Urutan implementasi dan risiko

Estimasi kerja awal 4–6 minggu paruh waktu bergantung pengalaman; ini asumsi perencanaan.

1. Fondasi: autentikasi, migration, membership, undangan, shell UI.
2. Taktik: CRUD, preset, drag dan input koordinat, simpan/muat, pembagian akses.
3. Kolaborasi: WebSocket, presence sederhana, reconnect, konflik versi, komentar.
4. Penyelesaian: responsif, keadaan gagal/kosong, pengujian akses, deploy, dokumentasi, demo.

Risiko terbesar adalah kompleksitas editor dan sinkronisasi. Batasi satu editor aktif, gunakan koordinat relatif, serta mulai dari simpan/muat lewat REST sebelum menambah socket. Animasi langkah dan beberapa editor bersamaan ditunda agar tidak menghambat rilis.

Validasi berikutnya: uji istilah serta alur dengan pengguna sepak bola amatir; pastikan perangkat yang paling sering dipakai; putuskan apakah preset tambahan dibutuhkan setelah MVP. Keputusan ini tidak menghalangi desain awal.
