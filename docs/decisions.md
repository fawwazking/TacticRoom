# Keputusan integrasi MVP

Tanggal dasar: **1 Desember 2026 (Asia/Jakarta)**. Baseline kontrak v1.0.0 ditetapkan pada 1 Desember 2026. **Pembaruan 2 Desember: backend MVP telah diimplementasikan dan diuji pada PostgreSQL; integrasi frontend belum diverifikasi.** Dokumen ini menyelesaikan ambiguitas PRD/desain; tidak mengklaim integrasi berjalan. Sumber: [AGENTS.md](../AGENTS.md), [prd.md](../prd.md), [design.md](../design.md). Tidak ada kontrak lama atau handoff frontend yang perlu dimigrasikan pada pemeriksaan awal.

## D01 — Batas tahap dan sumber kebenaran

Tahap ini hanya menghasilkan [OpenAPI](../contracts/openapi.yaml), [protokol event](../contracts/events.md), contoh payload, keputusan, dan handoff. Go/PostgreSQL dan React/TypeScript/Tailwind tetap rencana stack. F01–F10 adalah scope. Playback/timeline/tempo, duplikasi, restore riwayat, multi-editor, offline collaboration, dan fitur P2 tidak mendapat endpoint. Dashboard menggunakan daftar tim/taktik/anggota; aktivitas persisten dan notifikasi bukan kontrak MVP. Preview gerak adalah simulasi, bukan mock API siap integrasi.

Saat pemeriksaan, project hanya berisi tiga dokumen utama dan design/ (galeri, FigCraft, preview, arsip). Tidak ada .git sehingga status perubahan terhadap commit tidak bisa diketahui; tidak dibuat repo/branch atau commit tanpa kebutuhan. File lama dipertahankan.

## D02 — Sesi, CSRF, dan role per membership

Gunakan opaque server session cookie `tr_session`: HttpOnly, Path=/, tanpa Domain, SameSite=Lax; Secure wajib production. Sesi login absolut 7×24 jam; sesi anonim bootstrap CSRF 30 menit. Login/register merotasi ID sesi dan token CSRF; register langsung login. Logout membatalkan sesi server dan socket sesi tersebut, bukan sekadar menghapus cookie. Hash password dengan Argon2id pada tahap backend; hash/token/password tidak pernah menjadi DTO atau log.

Frontend mulai dengan GET `/api/v1/auth/csrf` (boleh anonim), lalu kirim X-CSRF-Token di semua request mutasi termasuk login/register/logout. Pakai token baru setelah rotasi; GET `/auth/me` memulihkan identitas sesi. CSRF invalid ->403, sesi invalid ->401. Origin exact allowlist wajib mutasi dan WebSocket; WS tidak menerima token via query. Production satu origin direkomendasikan. Dev loopback boleh HTTP Secure=false secara eksplisit; CORS development harus mencantumkan origin port frontend yang benar, credentials true dan Vary Origin. Nilai port/variabel server belum ditetapkan karena scaffold belum ada.

Role `owner`/`player` hanya dari membership server, bukan role global akun atau form login. Satu owner per tim; creator menjadi owner dalam transaksi. Keunikan `(team_id,user_id)`, kapasitas 30 termasuk owner. Tidak ada transfer owner, promote, leave, atau delete tim pada MVP. Daftar anggota menampilkan public user (id/nama), bukan email.

## D03 — Draf dan Dibagikan adalah visibilitas, bukan status simpan

`draft` hanya dapat dibaca, ditulis, dan dikomentari owner. `shared` terlihat dan dapat dikomentari anggota aktif tim; hanya owner dapat menulis. Share tidak membuat taktik publik. Pemain meminta draf ->404; pemain menulis shared yang terlihat ->403. Nonanggota selalu 404 untuk resource tersembunyi. Daftar player otomatis menyaring draft termasuk bila client memaksa filter draft (hasil kosong).

Draf boleh sudah Tersimpan. Shared boleh Belum tersimpan/Menyimpan/Gagal pada perubahan lokal berikutnya. Pilihan marker/tab tidak mengubah visibilitas. Tidak ada salinan published yang terpisah: edit shared yang sudah commit langsung menjadi versi yang dilihat pemain. Tidak ada unshare di MVP. `shared_at` null pada draft dan diisi sekali saat pertama dibagikan.

## D04 — Kapan posisi dikirim/disimpan dan fungsi Simpan

Perbedaan alur desain “ubah → Simpan” diselesaikan mengikuti PRD dan default AGENTS.md:

| Interaksi | Lokal | REST dan persistensi |
| --- | --- | --- |
| Pointer bergerak saat drag | Marker mengikuti pointer segera | Tidak ada write per frame dan tidak broadcast posisi sementara. |
| Drag berakhir | Tandai generasi posisi dirty | Antrekan PATCH players penuh dengan base_version saat giliran request berjalan. Commit sukses menyimpan posisi dan menaikkan version. |
| X/Y Enter atau blur | Validasi/clamp UI; hindari Enter+blur double send | Sama dengan drag-end, bukan setiap digit. Backend tetap menolak koordinat di luar batas. |
| Tombol arah/keyboard | Terapkan tiap langkah lokal | Kirim setelah gesture selesai (pointerup/keyup); hold digabung satu gesture. |
| Preset setelah konfirmasi | Ubah 11 posisi, ID/nomor/label tetap | PATCH formation+players atomik; metadata yang absent dipertahankan. |
| Panah selesai dibuat/dihapus, label/nomor dikonfirmasi | Ubah overlay lokal | PATCH array terkait penuh pada akhir aksi. |
| Judul/fase/instruksi | Dirty lokal | Disimpan saat tombol Simpan ditekan; tidak mengirim tiap keystroke. |
| Simpan | Commit input aktif, tandai target generasi | Flush antrean posisi/panah/marker dan metadata dirty, tunggu seluruh target diakui. Tidak ada endpoint /save terpisah. |
| Bagikan | Konfirmasi siapa yang dapat membaca | Flush+drain semua perubahan dahulu; jika sukses, POST /share dengan versi terakhir. Gagal/conflict membatalkan share. |

Satu in-flight request per taktik per tab. Gerakan berikutnya dapat terkumpul sebagai overlay baru; base_version ditentukan saat dequeue. Simpan tanpa perubahan dan tanpa pending adalah no-op UI. Jika user mengubah data selama proses Simpan, data itu tetap dirty sampai ikut diakui; jangan mengumumkan “semua tersimpan” hanya karena batch awal selesai. Belum tersimpan = dirty belum terkirim; Menyimpan = ada request relevan berjalan; Gagal mempertahankan perubahan dan retry yang aman. Tersimpan hanya ketika seluruh dirty/pending relevan kosong sesudah acknowledgment server, dari response atau event milik request. Tidak ada timer buatan 650 ms.

Undo belum terkirim cukup membatalkan perubahan lokal; undo state yang sudah commit adalah PATCH baru dengan base_version terbaru. Undo bukan restore riwayat versi. Formasi adalah preset terakhir dipilih; gerak manual tetap mempertahankan nama formasi. FE mengelola stack undo lokal, bukan endpoint histori.

## D05 — DTO lapangan dan validasi

Koordinat adalah pusat marker/ujung panah dalam bidang relatif 0–100, X kiri→kanan, Y atas→bawah, orientasi serangan default kiri→kanan. Simpan maksimum dua desimal dengan pembulatan half-up; validasi batas dilakukan sebelum pembulatan. SVG boleh menyesuaikan ruang render agar marker tidak terpotong. Server response kanonis mengoreksi angka UI.

Tepat 11 marker, maksimum 20 panah. Marker_id/arrow_id opaque case-sensitive, nomor 1–99 unik; label 1–40 karakter. Marker bukan user/membership dan tidak diikat daftar anggota. Marker_id dan urutan slot dari create tetap, tidak bisa tambah/hapus/reorder marker. Arrow_id dibuat client sebagai opaque ID stabil (UUID disarankan); arrow start=end ditolak. Partial object PATCH, bukan JSON Patch: field absent dipertahankan, null/unknown ditolak; arrays mengganti penuh. Jika `formation` disertakan, `players` juga wajib meskipun formasi sama. Kombinasi tidak sah ->422 dengan JSON Pointer field.

Create menerima judul, fase, formasi, instructions opsional default kosong; server membuat marker slot 1–11 dengan nomor 1–11 dan label “Pemain 1” dst. Nomor/nama contoh desain bukan roster nyata. Preset kanonis berdasarkan urutan slot:

| Slot | 4-3-3 X,Y | 4-4-2 X,Y |
| --- | --- | --- |
| 1 | 10,50 | 10,50 |
| 2 | 25,18 | 25,18 |
| 3 | 25,39 | 25,39 |
| 4 | 25,61 | 25,61 |
| 5 | 25,82 | 25,82 |
| 6 | 47,27 | 50,17 |
| 7 | 43,50 | 50,39 |
| 8 | 47,73 | 50,61 |
| 9 | 72,18 | 50,83 |
| 10 | 78,50 | 76,35 |
| 11 | 72,82 | 76,65 |

Server dan FE memakai tabel yang sama. Mengubah preset mempertahankan identitas/nomor/label dari slot saat itu, judul dan instruksi, serta panah yang tidak ikut diedit. Fase: `attacking` Menyerang, `defending` Bertahan, `transition` Transisi, `set_piece` Bola mati. Formasi enum `4-3-3` / `4-4-2`; tidak ada phase/formation bebas.

Semua batas teks menghitung Unicode code point: user/team name 2–60, judul 2–120, instruksi 0–5.000, komentar setelah trim 1–1.000, password baru 12–128. Trim Unicode whitespace name/title/label/comment, email trim+lowercase; password tidak di-trim, instruksi mempertahankan newline. Request body maks64 KiB. Nilai server divalidasi meski UI membatasi input.

## D06 — Version, 409, dan dua jalur acknowledgment

Create version=1. Setiap PATCH sukses menaikkan version tepat 1, termasuk nilai identik; share draft menaikkan tepat 1. Metadata, koordinat, panah, formasi dan status share memakai **satu versi taktik**. Komentar, presence, undangan, membership tidak menaikkannya. Share atas shared dengan versi cocok adalah no-op 200 tanpa event/kenaikan versi; client_mutation_id pada response menyalin request, last_mutation_id tidak berubah.

`base_version` adalah versi tersimpan yang menjadi dasar request; bukan nomor versi tujuan atau timestamp. Backend melakukan compare-and-swap dalam transaksi dengan data dan versi atomik. Cek izin sebelum menampilkan current_tactic. Basi ->409 `version_conflict`, details berisi base_version, current_version dan current_tactic. Tidak menulis, tidak broadcast. FE menyimpan salinan lokal, menghentikan antrean, menawarkan Muat versi terbaru atau Salin catatan lokal, tanpa auto-overwrite/auto-rebase ke versi baru.

`client_mutation_id` UUID wajib pada create/PATCH/share untuk korelasi request/response/event, **bukan** jaminan idempotency umum. Gunakan satu ID per upaya logis. Create tidak boleh di-retry otomatis karena tidak punya idempotency contract. PATCH timeout diverifikasi melalui GET dan last_mutation_id; bila mutasi lain sudah mendahului, minta pemulihan eksplisit. Batas integer versi 2.147.483.647 mengikuti schema.

Response bisa datang setelah event. Terapkan snapshot dengan version lebih tinggi saja; versi sama mengakui request sekali; versi lebih rendah tidak menimpa. Event/response milik request lama tidak menghapus overlay yang dibuat kemudian. last_mutation_id pada taktik mencatat mutasi terakhir; request_id hanya tracing HTTP. Detail algoritma, termasuk komentar dan tombstone, ada di events.md.

## D07 — Diskusi dan idempotency

Diskusi draft hanya owner; shared owner+player. Komentar tingkat taktik, bukan per versi atau marker. Penulis dapat menghapus sendiri; owner tidak otomatis boleh menghapus orang lain. Tidak ada edit komentar.

FE membuat UUID client_request_id saat komentar disusun untuk pengiriman pertama, menyimpannya pada item Mengirim/Gagal, dan menggunakan **ID yang sama** untuk retry identik. Kunci unik `(tactic_id,author_id,client_request_id)`. Database uniqueness + transaksi harus menyelesaikan balapan request paralel. Request pertama ->201 `replayed:false`; request dengan body ternormalisasi sama ->200 `replayed:true` dengan ID/waktu asli; body berbeda ->409 `idempotency_key_reused`. Mengubah isi setelah gagal memerlukan ID baru setelah hasil request lama diselesaikan.

Kunci dipertahankan selama umur taktik. Delete meninggalkan tombstone author/key/hash body; retry create sesudah delete ->409 `comment_deleted`, tidak menghidupkan lagi. Permission selalu diperiksa sebelum replay, termasuk sesudah membership dihapus. Hanya insert/delete baru menerbitkan event, retry tidak. Event dan HTTP dideduplikasi menurut comment.id serta request key penulis, bukan tactic.version. Tidak ada masa TTL 24 jam yang dapat menduplikasi komentar lama.

## D08 — Undangan sekali pakai dan penyimpangan route PRD

Token undangan CSPRNG minimal256 bit, base64url, hash saja di DB; expires_at=create+168 jam berdasarkan waktu server. Batas berlaku `now >= expires_at`. Tampilkan token hanya response create; list tidak berisi token/hash. Undangan pending tidak mereservasi anggota, jadi kapasitas diverifikasi lagi saat accept. Role selalu player, tidak bisa dikirim bebas.

PRD mencontohkan `/invitations/:token/accept`. Kontrak memilih **POST `/invitations/preview` dan `/invitations/accept`, token di body**, agar credential undangan tidak masuk path, proxy log, atau cache URL. Tautan UI direkomendasikan `/join#token=<token>`: fragment tidak dikirim ke HTTP server; FE membaca ke memori, menghapus fragment lewat replaceState, lalu melanjutkan setelah login. Jika login perlu reload, simpan sementara di sessionStorage per tab, hapus setelah accept/410/cancel; jangan masukkan token ke return_to, telemetry, atau log. Backend harus meredaksi body endpoint ini. Contoh hanya dummy, bukan undangan aktif.

Preview login wajib dan hanya nama/id tim, role, expiry; tidak memberi data taktik/anggota. Token tidak dikenal ->404. State terminal ->410 `invitation_used`/`invitation_revoked`/`invitation_expired`; prioritas accepted lalu revoked lalu expired. Accepted/revoked tidak berubah menjadi expired di tampilan.

Accept mengunci invitation dan team pada transaksi yang sama, memeriksa expiry/kapasitas/keanggotaan, insert membership unik, lalu mengonsumsi token. Dua user bersamaan: tepat satu menerima membership dan token habis; lainnya410. Dua undangan berbeda yang bersaing untuk slot ke30: satu sukses, lainnya409 team_full; slot tidak boleh jadi31. Sudah anggota ->409 already_member, token tetap pending. Full team ->409 team_full, token tetap pending. Retry oleh pemakai semula tetap410, bukan menerima lagi. Bila response pertama hilang, FE mencari membership lewat GET /teams lalu GET tim, bukan mengganti state undangan menjadi pending. Pemakai yang dihapus tidak dapat memakai ulang token lama.

Cabut pending ->revoked, repeated revoke/expired204; accepted410. Menghapus anggota tidak mengubah histori accepted. Pengguna harus mengonfirmasi target sebelum FE memanggil DELETE; konfirmasi adalah tanggung jawab UI, otorisasi tetap backend.

## D09 — Pagination, error, dan keamanan response

Base `/api/v1` termasuk WS; snake_case; ID opaque; timestamp UTC Z. Success `{data,request_id}`, error `{error:{code,message,fields?,details?},request_id}`. 204 tanpa body; semua response memiliki X-Request-ID dan Cache-Control:no-store. Pesan manusia Bahasa Indonesia boleh berubah; FE bercabang pada code/status dan JSON Pointer fields. Jangan tampilkan raw SQL/credential/stack.

| Status | Makna |
| --- | --- |
| 400 | JSON malformed atau cursor tidak valid/tidak cocok konteks. |
| 401 | Sesi tidak sah; login gagal memakai invalid_credentials tanpa membocorkan keberadaan email. |
| 403 | Aksi dilarang pada resource terlihat, CSRF atau Origin tidak sah. |
| 404 | Resource hilang/tersembunyi: tim lain, draft untuk player, token tidak dikenal. |
| 409 | version_conflict (schema khusus) atau email_in_use/team_full/already_member/idempotency_key_reused/comment_deleted. |
| 410 | Undangan sudah dipakai/dicabut/kedaluwarsa. |
| 413 / 415 | Batas body terlampaui / Content-Type bukan JSON. |
| 422 | Validasi field/nilai/aturan lintas field, termasuk query invalid. |
| 429 | Rate limit; Retry-After detik wajib. |
| 500 / 503 | Kegagalan internal / layanan belum tersedia; jangan klaim write gagal pasti jika response commit hilang. |

Pagination keyset limit default20/max100, cursor opaque terikat user/endpoint/tim/taktik/filter/limit/sort. Terminal `has_more:false,next_cursor:null`; nonterminal true+cursor. Tim/invitations created_at DESC+id DESC; anggota joined_at ASC+id ASC; taktik updated_at DESC+id DESC; komentar created_at DESC+id DESC. Untuk percakapan, reverse data saat render; load older mempertahankan sort/cursor. Tidak ada total count maupun offset/page number.

Halaman adalah live query, bukan snapshot seluruh traversal. Taktik yang diedit dapat berpindah halaman; dedupe ID dan refresh awal untuk melihat urutan terbaru. Comment tombstone dan event menjaga hasil yang terlambat. Cursor tidak menggantikan pemeriksaan membership; dicabut tetap ditolak walau cursor sebelumnya sah. Akses diikuti recheck saat request, bukan hak bawaan cursor.

## D10 — Snapshot, reconnect, dan revoke

Snapshot pertama harus menutup celah subscribe–read secara konsisten, kemudian ordered event commit. Tactic.updated membawa snapshot penuh agar viewer tidak perlu menebak delta yang terlewat. Sequence koneksi mendeteksi kehilangan frame; version menjaga baseline taktik. Komentar/presence punya identitas/urutan sendiri. Reconnect selalu snapshot terkini, tidak replay gerakan lama dan tidak mengirim local state sebagai kebenaran server.

Saat jaringan putus, viewer membaca snapshot terakhir berlabel waktu/koneksi. Owner menjeda edit/pengiriman sambil menyimpan dirty di memori. Saat akses dicabut, kebalikannya: purge cache tim/taktik/diskusi/presence dan dirty yang tidak lagi berizin; jangan menyajikan snapshot lama. Logout/expiry menutup socket sesi, remove member menutup socket tim tersebut. access.revoked best effort diikuti close; client juga menangani close denial/HTTP denial tanpa event. Response terlambat sesudah revoke tidak boleh mengisi cache.

Outbox/transaksi dan dispatcher berurutan adalah kebutuhan implementasi agar tidak broadcast rollback atau kehilangan commit saat proses mati. Recheck akses sebelum setiap kirim, pembatalan antrean, dan kanal revoke lintas instance diperlukan sebelum backend mengklaim F09 selesai. Presence `is_editing` hanya lease sementara30 detik, bukan lock atau indikator tersimpan. Target p95<1 detik dan kapasitas demo belum diuji pada tahap kontrak.


## D11 — Implementasi backend Go/PostgreSQL (2 Desember 2026)

D01–D10 merekam keputusan tahap kontrak 1 Desember. Tahap implementasi backend sekarang selesai pada source backend/; endpoint nyata siap untuk integrasi Hermes. Kontrak v1.0.0 tetap: tidak ada perubahan route, DTO, enum, status atau bentuk event. Metadata status dokumen diperbarui; frontend tidak diubah. Hasil dan langkah integrasi aktual ada di [handoff backend](handoff/backend.md), konfigurasi di [README backend](../backend/README.md).

Stack aktual: Go minimum1.26, diuji1.27.4 Windows/amd64; pgx5.13.0, Gorilla WebSocket1.5.3, x/crypto0.59.0 Argon2id, PostgreSQL17.11. go.mod/go.sum mengunci dependency. Migration embedded memakai transaksi, advisory lock, checksum, dan schema_migrations; serve memeriksa migration, bukan memigrasi diam-diam. Seed development idempoten tidak mereset akun/data yang ada, password dari environment lokal.

Marker dan panah disimpan sebagai array JSONB pada row tactics, bukan tabel terpisah. Ini detail penyimpanan yang tidak mengubah DTO, menjaga urutan slot serta menyederhanakan update atomik satu snapshot. Batas jumlah, enum dan status diperiksa database; keunikan/identitas marker dan validasi rinci tetap diperiksa lapisan bisnis. Database menegakkan unique membership dan unique comment request key. Comment delete menyisakan tombstone dan hash body, bukan isi yang ditampilkan.

Seluruh transaksi mutasi domain mengambil satu PostgreSQL advisory lock eksklusif sebelum membaca/menulis atau mengalokasikan outbox id. ID outbox lalu mengikuti urutan commit, sehingga polling tidak melewatkan transaksi yang id-nya dialokasikan dahulu tetapi commit belakangan. Snapshot socket dibuat di bawah lock yang mengecualikan mutasi, membaca taktik/komentar/membership serta watermark outbox, lalu mengirim snapshot pertama sebelum melepas lock. Setiap koneksi men-tail durable outbox setelah watermark: default50ms, tanpa ketergantungan pada subscription in-memory. Crash sebelum commit tidak menyiarkan event; commit yang bertahan tetap dapat dibaca setelah proses publisher hilang.

Socket send mengambil shared lock yang sama, memeriksa sesi/membership/visibilitas, lalu menulis batch selama izin tidak dapat dicabut di tengah send. Revoke/logout mengambil exclusive lock; sesudah commit, polling berikutnya mendeteksi penolakan sebelum event data apa pun. Polling DB ini adalah control channel lintas instance, termasuk untuk socket idle; tidak membutuhkan event taktik atau broker. Presence berupa row lease sementara di PostgreSQL agar agregasi koneksi terlihat lintas instance. Deadline write5detik membatasi waktu shared lock menunda revoke. Queue100 frame/1MiB, frame256KiB, reconnect selalu snapshot.

Pilihan global lock ini sengaja mengutamakan correctness untuk kapasitas demo MVP. Semua write tim terserialkan; scaling write per tim, retensi outbox/session/rate counter, observability dan trusted proxy belum merupakan hasil teruji production. Dua instance handler pada database sama telah diuji; deployment multi-host/failover dan benchmark browser belum.

Validasi koordinat menggunakan nilai decimal dari JSON agar half-up dua desimal konsisten (1.005→1.01), dan memeriksa batas sebelum pembulatan termasuk angka sangat dekat100. NUL ditolak422 pada teks/ID karena PostgreSQL text/JSONB tidak dapat menyimpannya; tetap memakai error code validation_failed yang ada. Tidak ada error enum baru.

Handoff frontend terbaru telah dibaca. Perbedaan yang perlu Hermes selaraskan: tipe/mock pagination datar pada frontend versus data.page pada kontrak; penyebutan presence/revoked dan GET invitation-token pada teks handoff harus mengikuti nama event dan POST body-token kanonis. Tidak mengubah backend agar mengikuti ketidaksesuaian mock. Integrasi frontend nyata, browser/a11y, Docker dan race detector belum dinyatakan lulus; rinciannya pada handoff backend.
