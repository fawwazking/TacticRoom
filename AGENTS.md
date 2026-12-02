# AGENTS.md — TacticRoom

Instruksi bersama untuk AI coding agent yang mengerjakan TacticRoom. Pembagian kerja pengguna: **Hermes dengan model Agnes untuk frontend**, **Codex untuk backend**. Ikuti peran yang ditugaskan pengguna, termasuk bila pengguna mengubah pembagian kerja.

Dokumen ini berisi aturan kerja project. Pemilihan tool dan model dilakukan pada lingkungan masing-masing. Jika tool tidak memuat AGENTS.md secara otomatis, baca file ini secara eksplisit sebelum bekerja.

## 1. Baca sebelum mengubah kode

1. [prd.md](prd.md): masalah produk, scope, role, aturan bisnis, dan acceptance criteria.
2. [design.md](design.md): struktur layar, visual, interaksi, responsif, dan motion.
3. [Galeri desain](design/index.html) dan [file FigCraft](design/TacticRoom.figcraft): acuan visual.
4. [Preview gerak](design/motion-preview.html): contoh perilaku lokal.
5. Kontrak API, keputusan teknis, dan handoff yang sudah dibuat selama implementasi.

PRD menentukan kebutuhan produk. design.md menentukan presentasi dan perilaku UI. Kontrak yang disepakati menentukan format komunikasi frontend–backend. Bila ada perbedaan, jelaskan dampaknya dan catat keputusan sebelum membuat dua implementasi yang bertentangan.

Angka, data contoh, dan hasil simulasi di preview bukan data production atau bukti API sudah tersedia.

## 2. Pembagian tanggung jawab

| Area | Hermes / Agnes — Frontend | Codex — Backend |
| --- | --- | --- |
| React, TypeScript, Tailwind, routing | Pemilik implementasi | Membaca untuk kebutuhan integrasi |
| Komponen, halaman, editor lapangan, motion | Pemilik implementasi | Mendukung data dan event yang diperlukan |
| API client, mock transport, state UI | Pemilik implementasi | Menjaga kesesuaian kontrak |
| REST API, autentikasi, otorisasi | Mengintegrasikan dan menampilkan state | Pemilik implementasi |
| Go, PostgreSQL, migration, transaksi | Membaca kontrak dan kebutuhan data | Pemilik implementasi |
| WebSocket | Koneksi, reconnect, konsumsi event | Sesi, izin, snapshot, event, pencabutan akses |
| Kontrak API dan event | Menulis draf kebutuhan jika FE dimulai dahulu | Menyelaraskan, memfinalkan, dan menjaga kontrak |
| Pengujian | UI, interaksi, API client, alur browser | Aturan bisnis, akses, database, API, socket |

Peran coding agent berbeda dari role aplikasi Pelatih/Pemain.

Kerjakan area milik sendiri. Untuk perubahan lintas area, jelaskan kebutuhan lewat handoff atau perubahan kontrak. Jangan menimpa hasil kerja agent lain atau membatalkan perubahan yang tidak dibuat sendiri.

## 3. Stack dan struktur awal

Gunakan keputusan yang sudah tertulis dalam PRD:

- Frontend: React + TypeScript + Tailwind, React Router, TanStack Query, dan lapangan berbasis SVG.
- Backend default: Go dengan REST API dan WebSocket.
- Database: PostgreSQL dengan migration.
- Autentikasi: sesi melalui cookie; otorisasi berdasarkan membership per tim.

Pilih versi dependency yang kompatibel ketika scaffold dibuat, lalu kunci melalui lockfile. Gunakan package manager yang sudah ada. Jika belum ada keputusan, gunakan npm untuk frontend dan Go modules untuk backend. Hindari menambahkan library untuk kebutuhan kecil yang sudah dapat diselesaikan dengan stack yang tersedia.

Struktur yang disarankan saat source code mulai dibuat:

```text
TacticRoom/
├── AGENTS.md
├── prd.md
├── design.md
├── design/                    # Artefak desain yang sudah tersedia
├── frontend/                  # Hermes / Agnes
├── backend/                   # Codex
├── contracts/                 # Kontrak bersama; dikelola Codex
│   ├── openapi.yaml
│   ├── events.md
│   └── examples/
└── docs/
    ├── decisions.md
    └── handoff/
        ├── frontend.md
        └── backend.md
```

Path frontend, backend, contracts, dan docs di atas adalah rencana struktur, bukan pernyataan bahwa implementasinya sudah tersedia. Jangan membuat ulang scaffold jika project sudah memiliki struktur yang sesuai.

## 4. Scope yang dikerjakan

Utamakan F01–F10 pada PRD:

- Daftar, login, logout.
- Membuat tim dan menerima undangan.
- Undangan 7 hari, sekali pakai, dan dapat dicabut.
- Pustaka taktik, pencarian, serta filter status.
- Editor 11 pemain, preset 4-3-3/4-4-2, panah, judul, fase, dan instruksi.
- Simpan, bagikan, dan pemeriksaan versi.
- Pembaruan langsung dari satu pelatih ke pemain.
- Diskusi dengan retry yang tidak menduplikasi komentar.
- Pengelolaan anggota dan pencabutan akses.
- Responsif dan alternatif drag.

**Playback, timeline langkah, tempo, duplikasi taktik, dan pemulihan riwayat versi adalah P1.** Keberadaan frame atau demo P1 bukan instruksi untuk membangunnya sebagai bagian MVP.

MVP tidak mencakup beberapa pelatih mengedit bersamaan, AI strategi, pembayaran, live score, atau kolaborasi offline.

## 5. Kontrak sebelum integrasi

Jika frontend dimulai lebih dulu, Hermes menulis draf kontrak dan contoh payload di contracts/ dengan status **DRAFT**, lalu membangun mock transport yang mengikutinya. Frontend tidak perlu menunggu backend untuk mengerjakan layout, interaksi, serta state request.

Saat backend mulai dikerjakan, Codex membaca draf tersebut, menyelaraskan dengan aturan bisnis, dan mencatat perubahan sebelum endpoint serta API client berkembang secara terpisah. Setelah itu Codex menjaga kontrak utama. Bedakan kontrak yang masih direncanakan dari endpoint yang sudah diimplementasikan dan diuji.

Dokumen kontrak minimal memuat:

- Base path API dan route HTTP sesuai kebutuhan PRD.
- Metode, autentikasi, parameter, pagination/filter, body, response, dan error.
- DTO untuk user, team, membership, invitation, tactic, player marker, arrow, dan comment.
- Nilai enum yang sah serta field wajib/opsional.
- Semantik version, base_version, timestamp, dan idempotency.
- Event WebSocket, initial snapshot, reconnect, serta access.revoked.
- Contoh payload sukses dan gagal untuk kebutuhan frontend.

Konvensi awal yang digunakan sampai ada keputusan tertulis lain:

| Bagian | Konvensi |
| --- | --- |
| API base path | `/api/v1`; dokumentasikan prefix ini pada seluruh route dan proxy |
| JSON | `snake_case` |
| ID | String opaque; frontend tidak mengandalkan pola atau urutannya |
| Timestamp | ISO 8601 UTC; frontend menampilkan waktu lokal pengguna |
| Koordinat | Number relatif 0–100; tidak memakai piksel viewport |
| Tactic version | Integer; bertambah setelah mutasi taktik berhasil |
| Error | `error.code`, `error.message`, opsional `error.fields`, dan `request_id` |
| Pagination | Bentuk dan urutan hasil ditetapkan dalam OpenAPI sebelum digunakan FE |

Gunakan kode HTTP konsisten: 401 untuk sesi tidak sah, 403 untuk aksi tanpa izin, 404 untuk resource yang tidak terlihat oleh peminta, 409 untuk konflik versi, 422 untuk validasi, 410 untuk undangan yang sudah tidak berlaku, dan 429 untuk pembatasan request. Kontrak harus menjelaskan kapan masing-masing dipakai.

Endpoint identitas sesi seperti `GET /api/v1/auth/me` diperlukan agar frontend mengetahui pengguna aktif. Role tim berasal dari membership server, bukan pilihan bebas atau nilai yang dipercaya dari browser.

Jangan menambahkan endpoint, field, atau response baru secara diam-diam agar layar terlihat selesai. Tulis kebutuhan dalam draf atau perubahan kontrak, tandai status mock, dan perbarui implementasi terkait pada satu rangkaian perubahan yang dapat ditinjau.

### Penyelarasan aturan simpan

PRD menyebut pengiriman posisi setelah drag berakhir dan tombol Simpan yang menunggu operasi selesai. design.md juga memperlihatkan state Belum tersimpan. Definisikan pemicu kirim, operasi pending, dan cakupan tombol Simpan dalam kontrak sebelum mengimplementasikan mutasi editor.

Default yang mengikuti PRD: gerakan terlihat lokal segera; pengiriman koordinat dilakukan pada akhir gesture atau konfirmasi input; tombol Simpan menuntaskan metadata dan menunggu mutasi yang berjalan. Tersimpan hanya tampil ketika seluruh perubahan yang relevan sudah diakui server. Sinkronkan penjelasan UI bila diperlukan dan catat keputusan di docs/decisions.md.

## 6. Instruksi khusus frontend — Hermes / Agnes

- Implementasikan frontend di frontend/ dan gunakan kontrak bersama sebagai sumber DTO.
- Pisahkan state interaksi lokal, data server, dan status koneksi.
- Pusatkan akses HTTP dalam API client. Gunakan konfigurasi base URL dan credential cookie secara konsisten.
- Sediakan mode mock yang eksplisit bila backend belum tersedia. Fixture mengikuti kontrak dan tidak menjadi fallback diam-diam ketika API asli gagal.
- Production mode tidak boleh mengklaim sukses hanya dengan mengubah data lokal.
- Pertahankan nama, warna, tipografi, layout, dan hierarki pada design.md. Gunakan token dan komponen bersama.
- Miniatur mengambil susunan taktik terkait. Hindari satu thumbnail generik untuk seluruh strategi.
- Pemilihan marker menghubungkan ring lapangan, roster, dan panel Pemain.
- Drag, X/Y, tombol arah, dan keyboard menghasilkan koordinat yang sama.
- Pertahankan Draf/Dibagikan saat panel atau pemain berubah.
- Viewer tidak memiliki aksi edit. Tetap tangani respons penolakan dari server.
- Jangan mengumumkan Tersimpan sebelum request berhasil; cegah response lama menimpa perubahan lebih baru.
- Tangani 401, validasi, 409, error jaringan, reconnect, dan access.revoked secara terlihat.
- Konflik menjaga perubahan lokal dan menawarkan pemulihan tanpa menimpa server diam-diam.
- Untuk reconnect, ambil snapshot terbaru dan abaikan update taktik basi.
- Deduplikasi komentar memakai identitas komentar/request, bukan tactic version saja.

### Motion dan aksesibilitas

Gunakan acuan design.md dan motion-spec.json. Marker mengikuti pointer tanpa delay; transisi lain dapat dibatalkan oleh input baru. Jangan menggantungkan state data pada animationend.

Hormati prefers-reduced-motion, sediakan fokus yang terlihat, label kontrol, dialog yang mengelola fokus, serta alternatif drag. Isi mobile menggunakan 16 px dan kontrol utama minimum 44 px. Viewer mobile diuji pada lebar 390 px; editor penuh mengikuti batas minimum 1024 px.

650 ms pada preview simpan adalah simulasi. Jangan menambahkan waktu tunggu buatan pada request nyata.

## 7. Instruksi khusus backend — Codex

- Implementasikan backend di backend/ dengan Go dan PostgreSQL sesuai keputusan awal.
- Simpan perubahan skema melalui migration yang dapat dijalankan ulang secara teratur pada database baru.
- Pisahkan handler, aturan bisnis, dan akses database secukupnya agar aturan dapat diuji.
- Terapkan autentikasi dan pemeriksaan membership untuk setiap akses resource tim.
- Draf hanya dapat dibaca pelatih pemilik. Pemain hanya membaca taktik Dibagikan milik timnya.
- Periksa role saat menulis, membagikan, mengundang, mencabut undangan, dan menghapus anggota.
- Validasi koordinat, identitas marker, jumlah pemain/panah, serta batas teks di server.
- Simpan perubahan taktik dan pembaruan version secara atomik. Mutasi dengan base_version basi menghasilkan 409.
- Broadcast tactic.updated setelah transaksi berhasil; jangan menyebarkan state yang gagal disimpan.
- Undangan memakai token acak yang disimpan sebagai hash, masa berlaku 7 hari, dan penerimaan sekali pakai dalam transaksi.
- Terapkan keunikan membership agar penerimaan berulang tidak menggandakan anggota.
- Komentar memakai client_request_id dengan cakupan keunikan yang terdokumentasi.
- Penghapusan anggota mencabut akses HTTP berikutnya dan koneksi socket aktif yang terkait.
- Password di-hash dengan metode yang sesuai. Jangan menyimpan password mentah atau memasukkan credential ke log.

Cookie sesi memakai HttpOnly dan Secure pada production. Dokumentasikan konfigurasi development, proteksi CSRF, origin yang diizinkan, serta validasi Origin untuk WebSocket. Hindari wildcard origin untuk request credentialed. Jangan mengekspos token sesi atau credential melalui URL.

## 8. Aturan realtime bersama

MVP menggunakan satu pelatih pengedit; tidak memerlukan CRDT atau penyuntingan bersama beberapa pelatih.

Kontrak event mencakup setidaknya `tactic_id`, `type`, `version`, `payload`, dan `server_timestamp`. Jelaskan identitas event bila dibutuhkan untuk deduplikasi.

- Awali koneksi dengan snapshot yang sah untuk role peminta.
- `tactic.updated` mengikuti tactic version yang monoton.
- `comment.created` dideduplikasi memakai ID komentar.
- `presence.changed` bersifat sementara dan bukan bukti transaksi tersimpan.
- `access.revoked` menutup akses dan mengeluarkan data yang tidak lagi boleh dilihat.
- Reconnect meminta snapshot; jangan memutar ulang gerakan dari event basi.
- Pending UI, response mutasi, dan event socket harus dapat direkonsiliasi tanpa perubahan ganda.
- Origin, sesi, membership, status taktik, dan batas pesan diverifikasi backend.

Saat offline, editor mempertahankan perubahan lokal tetapi menjeda pengiriman/edit sesuai PRD. Viewer menampilkan snapshot terakhir beserta waktu dan keadaan koneksinya.

## 9. Koordinasi dan Git

Sebelum bekerja, periksa struktur repo, instruksi yang lebih spesifik, status Git, kontrak, dan handoff terbaru. Hormati perubahan lokal yang bukan milik sendiri.

- Gunakan branch fitur dengan nama jelas, misalnya frontend/editor atau backend/tactic-api.
- Buat perubahan kecil yang mudah ditinjau dan commit yang menjelaskan tujuan.
- Hindari perubahan besar di luar scope untuk merapikan kode.
- Jangan memakai reset, clean, force push, atau penghapusan untuk menyelesaikan konflik tanpa otorisasi yang sesuai.
- Sebelum backend dimulai, Hermes dapat menulis draf kontrak. Setelah Codex mengambil alih kontrak utama, Hermes mengajukan perubahan dan Codex mencatat serta menyelaraskannya dengan frontend.
- Simpan keputusan lintas area di docs/decisions.md beserta alasan dan dampaknya.
- Hermes menulis handoff frontend; Codex menulis handoff backend. Gunakan file terpisah agar catatan tidak saling menimpa.
- Lakukan commit, push, merge, dan deploy sesuai instruksi pengguna yang berlaku; jangan menganggap pembuatan kode otomatis mengizinkan publikasi.

Jika pekerjaan terhambat, lanjutkan bagian independen dan tulis hambatan konkret. Jangan menandai integrasi selesai ketika baru mock atau pengujian belum dapat dijalankan.

### Format handoff

Setiap handoff memuat:

1. Ringkasan perubahan dan file utama.
2. Fitur selesai, fitur masih mock, dan bagian yang belum selesai.
3. Kontrak yang dipakai atau diubah, termasuk contoh payload.
4. Cara menjalankan: direktori, command yang benar-benar tersedia, port, dan nama environment variable.
5. Pengujian yang dijalankan dan hasilnya.
6. Hambatan serta pekerjaan berikutnya untuk agent lain.

Jangan menyertakan nilai secret, token undangan aktif, cookie, atau password dalam handoff. Gunakan placeholder pada contoh environment variable.

## 10. Pengujian dan kriteria selesai

### Frontend

Setelah script package tersedia, jalankan typecheck, lint, build, dan pengujian yang relevan melalui script repo yang sebenarnya. Jangan mengklaim command ada atau berhasil tanpa memeriksanya.

Verifikasi alur login, state kosong/gagal, editor, konflik versi, viewer, serta diskusi. Uji pemilihan pemain, koordinat, undo, konfirmasi formasi, keyboard, dialog, reduced motion, dan tidak adanya horizontal overflow pada mobile.

Jika backend belum siap, laporkan dengan jelas bagian yang hanya lulus menggunakan mock. Pengujian browser dan integrasi API nyata tetap harus dilakukan.

### Backend

Setelah Go module tersedia, jalankan gofmt, go test ./..., dan go vet ./.... Gunakan pemeriksaan race yang relevan bila lingkungan mendukungnya.

Uji aturan akses lintas tim, draf versus dibagikan, update basi, koordinat tidak sah, undangan kedaluwarsa/sekali pakai, komentar idempoten, dan pencabutan akses socket. Integration test harus mencakup PostgreSQL; SQLite tidak menggantikan verifikasi perilaku transaksi PostgreSQL.

Jika database, browser, atau dependency pengujian tidak tersedia, tulis pemeriksaan yang belum dilakukan dan alasannya.

### Integrasi MVP

Selesai berarti:

- Pelatih membuat, menyimpan, membuka ulang, dan membagikan taktik melalui API nyata.
- Pemain menerima undangan, melihat data yang diizinkan, dan berkomentar.
- Perubahan taktik muncul di browser pemain tanpa reload.
- Pemain ditolak saat mencoba menulis atau membuka tim lain lewat API.
- Konflik, putus koneksi, dan kegagalan request memiliki pemulihan yang dapat digunakan.
- Dokumentasi menjalankan project, kontrak, migration, dan contoh environment variable sesuai implementasi.
- P1 tetap terpisah dari kriteria selesai MVP.

Target pembaruan p95 kurang dari 1 detik mengikuti PRD dan harus diukur dengan lingkungan uji yang dicatat. Preview animasi bukan bukti performa realtime.

## 11. Urutan mulai

### Hermes / Agnes

Baca AGENTS.md, prd.md, dan design.md. Periksa kontrak yang tersedia; jika belum ada, tulis draf minimal beserta contoh payload. Bangun shell, token, komponen, routing, dan halaman MVP di frontend/. Gunakan fixture sesuai kontrak bila backend belum siap. Kerjakan integrasi setelah response dan error endpoint tersedia. Catat status serta kebutuhan untuk Codex pada handoff frontend.

### Codex

Baca AGENTS.md, prd.md, design.md, draf kontrak, dan handoff frontend yang sudah tersedia. Selaraskan kontrak REST/event serta keputusan simpan/version sebelum membuat endpoint. Lanjutkan schema PostgreSQL, autentikasi, membership, API taktik, undangan, komentar, dan WebSocket. Sediakan contoh response serta cara menjalankan backend untuk frontend. Catat hasil pada handoff backend.

