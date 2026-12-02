# Protokol WebSocket MVP — v1.0.0

Status **CONTRACT READY — backend diimplementasikan dan diuji pada PostgreSQL; integrasi browser belum diverifikasi**. Normatif bersama [OpenAPI](openapi.yaml) dan [keputusan](../docs/decisions.md). Schema mesin seluruh pesan ada pada `components.schemas.ServerEvent` dan `PresenceSetMessage`; contoh di [examples/](examples/). Bukan transport edit bersama, playback, atau replay histori.

## Koneksi dan otorisasi

Endpoint: `wss://<origin>/api/v1/ws/teams/{team_id}/tactics/{tactic_id}`. Development loopback boleh `ws`. Pakai cookie sesi HTTP yang sama; tidak ada token sesi, CSRF, atau undangan di URL/subprotocol. Browser otomatis mengirim cookie. Server memeriksa **Origin exact allowlist**, sesi, membership aktif, kecocokan team–tactic, dan visibilitas. Draf hanya owner; shared anggota tim. Tidak ada wildcard origin. HTTP upgrade tidak memakai `X-CSRF-Token` karena browser WebSocket tidak mendukung header itu; pemeriksaan Origin wajib dan pesan tidak menulis data bisnis.

Sebelum upgrade: 401 sesi invalid, 403 Origin ditolak, 404 tim/taktik tidak terlihat. Setelah upgrade, jangan kirim data sebelum snapshot sah. Browser mungkin hanya melaporkan 1006 saat upgrade gagal; FE boleh memanggil `/auth/me` dan GET taktik untuk membedakan login ulang dari resource tersembunyi. Jangan reconnect tanpa batas pada penolakan akses.

Membership dan sesi diverifikasi ulang pada pengiriman data, pesan client, serta pencabutan aktif. Memeriksa saat handshake saja tidak cukup. Satu sesi boleh beberapa socket; presence mengagregasi per user per taktik. Maksimum 3 socket per sesi per taktik, 32 socket per taktik; ini batas protokol, bukan klaim kapasitas teruji. Target demo PRD tetap 1 pelatih +10 viewer.

## Envelope dan urutan

Semua pesan server memiliki:

| Field | Arti |
| --- | --- |
| `event_id` | ID opaque. Event commit memiliki ID stabil bila dikirim ulang/ke beberapa koneksi. Snapshot dan presence memakai ID baru. |
| `sequence` | Integer mulai 1 per koneksi. Setiap frame JSON server berikutnya +1, termasuk presence dan revoke. Bukan cursor database; reset saat reconnect. |
| `tactic_id` | Taktik pada URL; tidak boleh diganti oleh client. |
| `type` | Salah satu tipe tabel berikut. |
| `version` | Versi taktik tersimpan saat event dibentuk; tidak berfungsi sebagai versi komentar/presence. |
| `payload` | Sesuai tipe; bukan data posisi sementara. |
| `server_timestamp` | Waktu pembentukan event UTC Z, bukan timer animasi atau sumber pengurutan. |

| Type | Payload | Dampak |
| --- | --- | --- |
| `snapshot` | `tactic`, `viewer_membership`, `comments` page, `presence` | Pertama dan hanya sekali per koneksi, sequence=1. Ganti baseline server. |
| `tactic.updated` | `tactic` snapshot lengkap, `client_mutation_id` | Setelah PATCH/share commit; versi taktik bertambah tepat 1. Termasuk socket pengirim. |
| `comment.created` | `comment` lengkap | Insert komentar baru; retry idempoten tidak membuat event tambahan. |
| `comment.deleted` | `comment_id`, `deleted_at` | Tombstone; hilangkan dari diskusi dan cegah response lama menghidupkannya kembali. |
| `presence.changed` | `presence` daftar lengkap | Ganti presence, tidak menyimpan taktik. |
| `access.revoked` | `reason` | Terminal: `membership_removed`, `session_expired`, atau `session_revoked`. Hapus data yang tidak lagi boleh dilihat. |

`version` pada snapshot/tactic.updated sama dengan payload tactic.version. Comment/presence tidak menaikkan version; beberapa komentar pada version yang sama tetap berbeda. Revoke memakai version terakhir yang sudah sah terlihat oleh koneksi, tanpa bocoran state baru. Per koneksi, versi nonterminal tidak mundur; event komentar lama yang terlambat dipublikasikan boleh memakai versi taktik saat dikirim, tanpa mengubah `comment.created_at`. Urutan per taktik harus dipertahankan oleh dispatcher.

## Snapshot awal yang tidak kehilangan update

1. Server mengotorisasi, memasang subscription/buffer, lalu mengambil snapshot database konsisten pada suatu batas commit.
2. Snapshot memuat taktik terkini, membership peminta, 20 komentar terbaru dalam urutan `created_at DESC, id DESC`, cursor halaman lebih lama, serta presence saat itu.
3. Kirim snapshot dahulu, sequence 1. Selanjutnya kirim commit setelah batas snapshot secara berurutan. Commit yang sudah masuk snapshot tidak perlu dikirim lagi. Kehilangan event pada celah subscribe–read tidak diperbolehkan. Implementasi dapat memakai outbox transactional dan watermark internal; watermark bukan API replay client.
4. Periksa izin lagi sebelum mengirim snapshot maupun melepas buffer. Jika akses hilang selama inisialisasi, jangan mengirim snapshot sensitif; tutup dengan kode yang sesuai.

Presence sementara tidak menjadi bagian transaksi taktik. Snapshot komentar hanya halaman awal; ambil halaman lebih lama lewat REST dengan cursor yang sama konteksnya. Komentar baru selama pagination dimasukkan menurut ID; tidak menunggu perubahan version.

## Mutasi, response, dan event

Semua perubahan taktik/komentar/undangan dilakukan lewat **REST**, bukan frame socket. Broadcast hanya sesudah commit berhasil, memakai state kanonis database. Request gagal/rollback/409 tidak menghasilkan tactic.updated. Jangan mengandalkan response HTTP datang lebih dahulu daripada event; keduanya bisa tiba lebih dahulu atau response hilang.

FE menyimpan tiga hal terpisah: baseline server beserta version, perubahan lokal yang belum diakui, dan antrean request. Satu mutasi taktik in-flight per taktik/tab; gesture berikutnya boleh mengubah overlay lokal sambil menunggu. Bangun request berikut dari baseline terbaru dan field dirty, bukan salinan snapshot lama. Jangan mengirim PATCH paralel dengan base_version yang sama.

Rekonsiliasi:

1. Cocokkan `client_mutation_id` request dengan response `data.client_mutation_id` atau payload tactic.updated. Untuk mutasi baru, `tactic.last_mutation_id` juga sama. Exception: share yang sudah shared adalah no-op; response menyalin ID request, last_mutation_id tetap lama.
2. Untuk state taktik, terapkan hanya version lebih tinggi. Versi sama menjadi acknowledgment/deduplikasi; versi lebih rendah tidak mengganti baseline. Snapshot lengkap v15 boleh mengganti v12 tanpa mengulang v13/v14; bila sequence berlubang, tetap minta snapshot untuk memulihkan komentar dan presence juga.
3. Acknowledgment ID yang sama menuntaskan operasi hanya sekali. Event boleh menuntaskan pending meski response belum tiba. Jangan hapus perubahan lokal yang dibuat setelah request dikirim. Tandai hanya field/generasi lokal yang termasuk request tersebut sebagai diakui.
4. Komentar dideduplikasi `comment.id`; komentar optimistik penulis dicocokkan `(tactic_id, author.id, client_request_id)`. Jangan memakai tactic.version untuk menyaring comment.created/comment.deleted/presence.changed. Catat event_id dalam cache terbatas per koneksi; ID komentar dan tombstone menjaga hasil setelah cache dibuang.
5. DELETE komentar tidak berbody; setelah 204 tandai tombstone lokal juga. Event delete duplikat aman. Simpan tombstone selama cache diskusi dipakai, sehingga response GET/create yang lebih lama tidak memunculkan ulang komentar yang dihapus.

Ketika tidak jelas apakah PATCH tersimpan (timeout), jangan mengirim ulang dengan versi baru secara otomatis. Hentikan antrean dan GET snapshot: jika last_mutation_id sama dengan request, anggap tersimpan; jika snapshot memuat mutasi lain, pertahankan intent lokal dan minta pemulihan eksplisit. PATCH ulang dengan base lama dapat 409 walaupun request pertama sebenarnya berhasil; bukan alasan menimpa data. VersionConflict mengandung current_tactic hanya bagi peminta berizin. Snapshot yang tiba setelah respons lebih baru tidak boleh menurunkan baseline.

Taktik sudah shared tetap shared saat diedit. Owner mengirim presence is_editing=true ketika ada sesi edit/pending; viewer dapat menampilkan **Sedang diedit**. Posisi yang belum diakui tidak disiarkan. Presence bukan syarat write atau lock dan tidak menggantikan base_version untuk dua tab.

## Pesan client dan heartbeat

Satu jenis pesan client: `{"type":"presence.set","payload":{"is_editing":true}}` (schema `PresenceSetMessage`). Hanya owner boleh true; viewer boleh false. Kirim saat status edit berubah dan per 10 detik selama true. Lease true berakhir setelah 30 detik tanpa refresh; disconnect menghapus koneksi dari agregasi. True bila setidaknya satu koneksi owner memiliki lease aktif. Server menghasilkan presence.changed jika agregat berubah. Pilihan marker/posisi pointer tidak dikirim. Tidak ada nama/user_id/role yang dapat dipalsukan client.

Server mengirim protocol ping tiap 25 detik; timeout pong 10 detik lalu menutup. Browser menjawab protocol pong otomatis; FE tidak meniru ping JSON. Frame client maksimal 2 KiB, 10 presence message/menit/socket. Frame JSON server maksimal 256 KiB; antrean maksimal 100 frame atau 1 MiB per socket. Konsumen lambat ditutup 1013 dan wajib mengambil snapshot, bukan membuang event diam-diam. Recheck sesi paling lambat saat ping; expiry dijadwalkan server agar socket tidak hidup melewati sesi.

| Close code | Arti dan tindakan |
| --- | --- |
| 1000 | Client/server selesai normal. Jangan reconnect bila user meninggalkan halaman. |
| 1006 / 1011 / 1013 | Jaringan, error server, buffer penuh. Pertahankan snapshot terakhir; reconnect + snapshot. 1006 hanya kode observasi client, tidak dikirim pada wire. |
| 4400 | Pesan/JSON/schema client salah. Perbaiki client; tidak retry terus-menerus. |
| 4401 | Sesi hilang/expired/revoked. Login ulang; hapus data sesi. |
| 4403 | Membership dicabut atau aksi presence terlarang/Origin ditolak setelah upgrade. Hentikan subscription; revalidasi akses, hapus cache tim bila dicabut. |
| 4404 | Taktik/tim tidak terlihat atau mismatch. Jangan retry otomatis. |
| 4429 | Batas pesan/koneksi. Tunggu minimal 30 detik sebelum retry dengan snapshot. |

Protocol ping/pong dan close bukan frame JSON sehingga tidak memakai sequence.

## Reconnect dan offline

Saat disconnect, labeli Terputus dan tampilkan waktu snapshot terakhir. Viewer boleh membaca snapshot terakhir saat gangguan jaringan biasa. Owner menghentikan pengiriman dan memblokir edit baru sambil menjaga perubahan lokal yang belum diakui di memori; tidak mendukung kolaborasi offline.

Reconnect dengan exponential backoff 1,2,4,8,16,30 detik + jitter 0–20%, selama halaman aktif dan izin belum ditolak. Setiap koneksi baru **selalu snapshot baru**; tidak ada last_event_id, replay gerakan, atau resume version client. Reset sequence/dedupe koneksi, buffer event sampai snapshot diterima. Rekonsiliasi response HTTP yang masih tiba dengan version tanpa menimpa overlay. Setelah baseline baru, resume hanya operasi yang hasilnya sudah jelas; intent yang berbeda perlu pilihan pemulihan, tidak auto-rebase menimpa snapshot.

Sequence gap, payload tak sah, event tactic_id salah, atau snapshot tidak kunjung tiba dalam 10 detik: tutup koneksi, revalidasi dan sambung ulang untuk snapshot. REST GET taktik dan GET komentar boleh dipakai untuk baca sementara; saat HTTP 401/404 hentikan akses. Unknown event type dari versi protokol berbeda memicu resync, bukan dianggap mutasi sukses. WS tidak wajib tersedia agar REST menyimpan, tetapi FE menjeda editor saat status koneksi offline sesuai PRD.

## Pencabutan akses yang aktif

Penghapusan membership adalah transaksi tunggal; setelah commit, request HTTP berikutnya tidak lagi berizin (404 untuk resource tim/taktik tersembunyi). Worker socket menutup semua koneksi user untuk tim itu, bukan tim lain, termasuk pada instance server berbeda. Outbox/control channel pencabutan harus lebih diutamakan dari antrean data. Periksa izin kembali sebelum setiap pengiriman sehingga event yang mengantre tidak bocor setelah pencabutan efektif.

Jika masih mungkin, kirim access.revoked lalu close 4403; logout/expiry memakai 4401. Pengiriman event terminal bersifat best effort karena jaringan dapat putus. FE harus menangani close/HTTP denial tanpa menunggu event: hentikan retry/mutasi, hapus snapshot, diskusi, presence, cache Query, antrean serta salinan lokal yang kehilangan izin, dan kembali ke daftar tim/login. Pesan jaringan biasa berbeda: snapshot terakhir boleh dipertahankan. Pencabutan akses mengalahkan response HTTP yang terlambat; response tersebut tidak boleh mengisi cache lagi. Data yang sudah dilihat sebelumnya tidak dapat ditarik dari memori manusia, tetapi aplikasi tidak boleh menyajikannya lagi.
