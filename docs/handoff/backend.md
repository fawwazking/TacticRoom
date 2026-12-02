# Handoff backend → Hermes / Agnes

**2 Desember 2026 · backend MVP diimplementasikan · kontrak v1.0.0 dipertahankan.** Seluruh24 operasi REST/upgrade dalam kontrak tersedia pada source Go. Pengujian HTTP, transaksi dan realtime telah berjalan pada PostgreSQL17.11 nyata. Integrasi frontend/browser belum diverifikasi; hasil mock frontend bukan bukti integrasi nyata.

## Berkas dan status

- [backend/README.md](../../backend/README.md): prasyarat, konfigurasi, command migrate/seed/serve, test, serta batas operasional.
- [backend/go.mod](../../backend/go.mod) dan go.sum: Go1.26+, dependency terkunci; diuji dengan Go1.27.4 Windows/amd64.
- [backend/internal/app/migrations/001_initial.sql](../../backend/internal/app/migrations/001_initial.sql): users, sessions, teams, memberships, invitations, tactics, comments/tombstone, outbox, presence lease dan rate counter.
- [backend/internal/app](../../backend/internal/app): handler, aturan bisnis, validasi, transaksi, auth, pagination, WebSocket dan test.
- [backend/.env.example](../../backend/.env.example), [init-dev.ps1](../../backend/scripts/init-dev.ps1), [compose.yaml](../../backend/compose.yaml): development tanpa secret tersimpan pada source.
- [OpenAPI](../../contracts/openapi.yaml), [events.md](../../contracts/events.md), [contoh payload](../../contracts/examples/README.md), dan [decisions.md](../decisions.md): sumber integrasi bersama.

Tidak ada mock/fallback pada backend. Frontend Hermes dan handoff/frontend.md tidak diubah. Proyek belum memiliki .git pada pemeriksaan, sehingga tidak dibuat branch/commit atau publikasi. Cluster PostgreSQL portable pengujian terpisah dari data pengguna dan tidak dibundel dengan source.

## Endpoint yang siap

Semua path memakai `/api/v1`. Success `{data,request_id}`, error `{error:{code,message,fields?,details?},request_id}`; 204 tanpa body. Cookie `tr_session`, X-Request-ID dan Cache-Control:no-store diterapkan.

| Tahap | Operasi tersedia |
| --- | --- |
| Fondasi/auth | GET /auth/csrf; POST /auth/register; POST /auth/login; GET /auth/me; POST /auth/logout |
| Tim/membership | GET/POST /teams; GET /teams/{team_id}; GET /teams/{team_id}/members; DELETE /teams/{team_id}/members/{membership_id} |
| Undangan | GET/POST /teams/{team_id}/invitations; DELETE /teams/{team_id}/invitations/{invitation_id}; POST /invitations/preview; POST /invitations/accept |
| Taktik | GET/POST /teams/{team_id}/tactics; GET/PATCH /tactics/{tactic_id}; POST /tactics/{tactic_id}/share |
| Komentar | GET/POST /tactics/{tactic_id}/comments; DELETE /tactics/{tactic_id}/comments/{comment_id} |
| Realtime | GET upgrade /ws/teams/{team_id}/tactics/{tactic_id} |

Sesi cookie server-side di-hash, password Argon2id, CSRF terikat sesi, rotasi login/register, expiry absolut7hari dan logout server-side. Role per membership; draft owner-only, shared read/comment anggota, tulis owner-only. Resource tersembunyi404, aksi tanpa izin pada resource terlihat403. ID dan timestamp mengikuti kontrak.

Undangan token acak256bit disimpan sebagai hash,168jam dan sekali pakai; transaksi memeriksa membership unik dan kapasitas30 termasuk owner. Dua penerima satu token menghasilkan satu200 dan satu410. Dua undangan memperebutkan slot30 menghasilkan satu200 dan satu409; kegagalan tidak mengonsumsi token.

PATCH atomik data+version+outbox, base_version basi409 tanpa write/event. Metadata/players/arrows/status share memakai satu tactic.version; komentar/presence tidak menaikkannya. Share yang sudah shared dengan versi cocok merupakan no-op. Comment client_request_id unik per taktik+penulis, retry identik200, request baru201, reuse berbeda409, tombstone mencegah pemulihan komentar terhapus. Broadcast berasal dari outbox yang sudah commit, termasuk echo ke pengirim.

## Menjalankan backend

```powershell
Set-Location -LiteralPath 'C:\ProjectWas\TacticRoom\backend'
go mod download
.\scripts\init-dev.ps1
```

Initializer membuat `.env` dengan credential development acak dan tidak menimpa file yang sudah ada. Siapkan PostgreSQL17 sesuai DATABASE_URL. Untuk Docker yang sudah terpasang: `docker compose up -d`; buat database test sekali dengan `docker compose exec postgres createdb -U tacticroom tacticroom_test`. Docker belum tersedia pada lingkungan implementasi, jadi alur ini belum diuji langsung; migration/seed/server telah diuji dengan PostgreSQL native portable.

```powershell
go run ./cmd/tacticroom migrate
go run ./cmd/tacticroom seed
go run ./cmd/tacticroom serve
```

Port default8080, listen127.0.0.1; REST `http://localhost:8080/api/v1`, WS `ws://localhost:8080/api/v1/ws`. Migrate dan seed dapat diulang. Seed tidak mereset data/password yang ada; akun fiktif `owner@example.test` / `player@example.test` memakai password dari DEMO_OWNER_PASSWORD / DEMO_PLAYER_PASSWORD di `.env`. Jangan menyalin nilai credential ke handoff/chat/log. Server menolak migration yang belum diterapkan atau checksum berbeda.

Variabel aktual: APP_ENV, LISTEN_ADDR, DATABASE_URL, ALLOWED_ORIGINS, COOKIE_SECURE, CURSOR_SIGNING_KEY; tambahan lokal POSTGRES_PASSWORD untuk Compose, DEMO_OWNER_PASSWORD/DEMO_PLAYER_PASSWORD untuk seed, TEST_DATABASE_URL untuk test. `.env.example` hanya placeholder. Development insecure cookie hanya boleh listen loopback; production wajib Secure dan exact HTTPS origin. Cursor key harus sama dan persisten di seluruh instance. Semua detail ada di README.

## Integrasi Hermes — tindakan langsung

1. Nonaktifkan `VITE_USE_MOCK` secara eksplisit. Gunakan `VITE_API_BASE_URL=http://localhost:8080/api/v1` dan `VITE_WS_BASE_URL=ws://localhost:8080/api/v1/ws` bila frontend dibuka di localhost:5173. Jangan mencampur localhost dengan127.0.0.1 pada dua origin karena SameSite cookie. Backend mengizinkan origin localhost:5173 dan127.0.0.1:5173, credential CORS dan preflight.
2. Bootstrap GET /auth/csrf sebelum mutasi/login/register. Kirim X-CSRF-Token dan credentials include; ganti token dari response login/register. Browser mengisi Origin; jangan menaruh credential di URL.
3. **Pagination:** kontrak mengembalikan `data: {items, page: {next_cursor, has_more}}`. Pada pembacaan source frontend saat handoff ini, `src/api/http-api.ts` mendefinisikan `Paged<T>` datar `{items,next_cursor,has_more}`, dan mock juga datar. Selaraskan tipe/adapter/mock ke struktur `page` atau lakukan normalisasi eksplisit pada boundary API client. Backend mempertahankan kontrak; tidak mengubah DTO menjadi datar.
4. Urutan cursor/filter tetap; limit20 default/max100. Komentar newest-first, balik saat render. Snapshot WS memuat20 komentar terbaru dan cursor untuk GET komentar lebih lama.
5. Drag/input/preset/panah mengirim PATCH pada akhir gesture; Simpan flush metadata dan menunggu antrean. Satu in-flight per taktik. Formation yang disertakan harus bersama players; marker_id dan urutan slot tetap. Gunakan posisi/nomor/label response create, bukan ID penanda dari mock. Koordinat dikuantisasi decimal half-up dua angka, termasuk1.005→1.01.
6. 409 `version_conflict` memuat `error.details.base_version`, `current_version`, `current_tactic`. Pertahankan salinan lokal dan hentikan antrean; jangan otomatis mengganti base_version lalu menimpa server. Catatan frontend handoff yang menyebut rebase tidak mengubah keputusan D06. Response/event dicocokkan client_mutation_id dan version; event dapat tiba dahulu. Create tidak memiliki idempotency umum.
7. Event aktual bernama `snapshot`, `tactic.updated`, `comment.created`, `comment.deleted`, `presence.changed`, `access.revoked`. Nama pendek `presence`/`revoked` yang disebut pada handoff frontend bukan nama wire. TypeScript event types yang diperiksa sudah memakai nama kanonis. Snapshot sequence1, koneksi baru selalu snapshot baru, bukan replay gerakan. Presence hanya lease, bukan bukti simpan.
8. Gunakan POST /invitations/preview dan /invitations/accept dengan token pada body. Tidak tersedia GET /invitations/{token}. Link fragment dipertahankan sesuai D08. Accept response hilang dipulihkan dengan GET /teams/GET tim; retry consumed tetap410.
9. Komentar retry memakai client_request_id yang sama; dedupe response+event berdasarkan comment.id. Delete memberi tombstone; abaikan response lama yang dapat memunculkan komentar kembali. Akses diperiksa sebelum replay.
10. Pada jaringan putus, tampilkan snapshot terakhir+waktu dan jeda editor. Pada revoke/401/denial membership, purge cache/dirty yang tidak lagi berizin, hentikan retry dan cegah response terlambat mengisi cache. Backend menutup socket idle tanpa menunggu event taktik, juga lintas instance handler.
11. Mode absolute URL di atas sudah didukung CORS backend. Jika memilih Vite proxy same-origin, arahkan target proxy ke origin backend dan pertahankan prefix/api/v1 tepat sekali serta upgrade WS; konfigurasi proxy frontend bukan bagian perubahan backend ini.

## Pengujian dan bukti

Command test aktual, dari backend/:

```powershell
$env:TEST_DATABASE_URL = 'postgres://<user>:<password>@127.0.0.1:<port>/<database-test>?sslmode=disable'
go test ./... -count=1 -v
go vet ./...
```

Test tidak membaca `.env` otomatis; DSN harus diekspor. Tanpa DSN, suite PostgreSQL melaporkan SKIP, bukan lulus integrasi. Setiap test membuat dan membersihkan schema acak miliknya pada database disposable. Full suite mencakup heartbeat26detik; short mode melewati satu check itu.

Hasil aktual: **gofmt bersih; go mod tidy; go test lengkap dengan PostgreSQL17.11 PASS; go vet PASS**. Cakupan: migration ulang/checksum, seed ulang, config aman, password hash, CSRF/rotasi/cookie/Origin/rate limit, validasi Unicode/koordinat/JSON/ukuran body, draft/shared dan lintas tim, membership per tim, invitation single-use/capacity race, CAS dua request, atomisitas/rollback, komentar paralel/idempotency/tombstone, pagination/signed cursor, initial snapshot/reconnect, event komentar, presence, session expiry/logout, revoke anggota melalui instance handler lain, serta prioritas revoke atas update antrean.

100 update HTTP→PostgreSQL→WebSocket dengan client Go loopback dan poll20ms: p95 **18,92ms**, maksimum **19,91ms** pada satu run penuh (Go1.27.4 Windows/amd64; PostgreSQL17.11 portable). Ini **bukan** benchmark dua browser, bukan latency deployment, dan bukan klaim kapasitas production. Server development default memakai poll50ms.

Payload HTTP/WS yang ditangkap dari test nyata juga divalidasi terhadap DTO OpenAPI menggunakan AJV; validator kontrak statis tetap lulus. Smoke CLI migrate dua kali dan seed dua kali lulus. Startup server dan GET /auth/csrf diperiksa terpisah. Tidak ada API mock yang dipakai untuk hasil backend tersebut.

Belum dapat dilakukan: `go test -race` (CGO_ENABLED=0 dan compiler C tidak tersedia), alur Docker, browser/E2E frontend nyata, deployment TLS/WSS, serta benchmark dua browser target PRD. Unit/HTTP/realtime test bukan pengganti pemeriksaan tersebut. Dua instance diuji sebagai dua handler/server Go memakai PostgreSQL yang sama; multi-host/failover deployment belum diuji.

## Keputusan implementasi dan pekerjaan berikutnya

Tidak ada perubahan route, enum, DTO, status atau bentuk event v1.0.0. Metadata dokumen diperbarui untuk membedakan backend yang sudah diuji dari frontend yang belum diintegrasikan. Detail penyimpanan JSONB marker/panah, advisory lock dan durable outbox tercatat pada D11. NUL ditolak sebagai validasi422 karena tidak dapat disimpan oleh PostgreSQL text/JSONB; ini aturan validasi penyimpanan, bukan field atau error code baru.

Outbox/session/rate key belum memiliki job retensi; throughput write seluruh database diserialkan untuk menjaga commit ordering dan access gate MVP. Sebelum penggunaan besar/jangka panjang, ukur beban, tambahkan retensi/observability dan tinjau trusted proxy IP. Tidak ada publikasi service online atau frontend yang diam-diam diarahkan ke backend.

Langkah Hermes: selaraskan pagination dan istilah pada handoff frontend, hubungkan mode nyata, uji login→tim→undangan→editor→share→viewer→komentar, response/event dua urutan, 409, reconnect dan revoke. Setelah itu lakukan uji dua browser minimal100 pembaruan, mobile390px serta keyboard/reduced motion dan catat hasilnya pada handoff/frontend.md. Backend siap untuk tahap integrasi tersebut, bukan klaim MVP full-stack sudah selesai.
