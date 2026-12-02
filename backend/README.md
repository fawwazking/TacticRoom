# TacticRoom backend

Go REST + WebSocket dan PostgreSQL untuk MVP F01–F10. Kontrak tetap di `../contracts/openapi.yaml` dan `../contracts/events.md`; status integrasi untuk Hermes ada di `../docs/handoff/backend.md`. Tidak ada mock database atau fallback in-memory untuk endpoint bisnis. Backend belum dipublikasikan sebagai service online.

## Prasyarat dan konfigurasi

Go **1.26+** (diuji 1.27.4), PostgreSQL **17** (diuji 17.11), serta terminal PowerShell atau shell setara. Dependency dikunci oleh go.mod/go.sum: pgx, Gorilla WebSocket, dan x/crypto Argon2id. Tidak memerlukan Node untuk server Go. Node hanya dipakai validator kontrak di folder contracts/.

```powershell
Set-Location -LiteralPath 'C:\ProjectWas\TacticRoom\backend'
go mod download
.\scripts\init-dev.ps1
```

Initializer membuat `.env` dari `.env.example`, mengisi password database/demo dan cursor signing key secara acak, tidak mencetak nilainya, dan menolak menimpa `.env` yang sudah ada. Alternatif: salin contoh lalu isi placeholder secara manual. `.env` diabaikan Git; contoh hanya berisi placeholder. Jangan gunakan credential development untuk production.

| Variabel | Fungsi |
| --- | --- |
| APP_ENV | development atau production. |
| LISTEN_ADDR | Default `127.0.0.1:8080`. |
| DATABASE_URL | DSN PostgreSQL wajib, tanpa dicetak ke log. |
| ALLOWED_ORIGINS | Exact origins dipisahkan koma; default dev localhost:5173 dan 127.0.0.1:5173. Tidak ada wildcard. |
| COOKIE_SECURE | true default; false hanya development dengan listen loopback. Production wajib true. |
| CURSOR_SIGNING_KEY | Minimal32 byte acak; persist di semua instance agar cursor tetap dapat diverifikasi. Placeholder ditolak. |
| POSTGRES_PASSWORD | Hanya Docker Compose; harus cocok dengan password DSN. |
| DEMO_OWNER_PASSWORD / DEMO_PLAYER_PASSWORD | Password akun demo saat `seed`, tidak dipakai production. |
| TEST_DATABASE_URL | DSN database disposable untuk integration test, dibaca langsung dari environment test. |

CLI membaca `.env` pada direktori kerja dan tidak mengganti environment yang sudah diekspor. `go test` tidak otomatis membaca `.env`; ekspor TEST_DATABASE_URL sendiri. `serve` menolak database dengan migration hilang/berubah; migration tidak dijalankan diam-diam saat boot.

## PostgreSQL lokal

Pilihan Docker (memerlukan Docker Desktop/Engine yang sudah berjalan):

```powershell
docker compose up -d
docker compose exec postgres createdb -U tacticroom tacticroom_test
```

Command createdb hanya diperlukan sekali untuk database test. Compose membaca POSTGRES_PASSWORD dari `.env`, mengikat port5432 hanya ke loopback, dan menyimpan data pada named volume. Tidak ada command penghapusan data/volume dalam alur ini. Alur Compose, migrasi, seed, dan server sudah dijalankan secara lokal di Windows.

Alternatif tanpa Docker: gunakan PostgreSQL17 lokal, buat role/database sesuai DSN, lalu ubah DATABASE_URL/TEST_DATABASE_URL. Pengujian implementasi memakai PostgreSQL portable resmi di cluster sementara terpisah, loopback55432, bukan MySQL/SQLite dan bukan database pengguna. Portable binary/cluster pengujian tidak menjadi bagian source backend.

## Migration, seed, dan server

```powershell
go run ./cmd/tacticroom migrate
go run ./cmd/tacticroom seed
go run ./cmd/tacticroom serve
```

Migrate memakai file SQL embedded, transaksi dan advisory lock, tabel schema_migrations serta checksum. Aman dijalankan ulang; jangan mengubah migration yang sudah diterapkan. Perubahan berikutnya dibuat sebagai file migration baru. Tidak ada rollback/drop otomatis.

Seed development bersifat idempoten dan tidak mereset data/password yang sudah ada. Membuat akun fiktif `owner@example.test` / `player@example.test`, Garuda Muda FC, satu taktik shared, satu draft, dan komentar contoh. Password berasal dari `.env`; tidak ada password tetap dalam repository dan tidak dicetak CLI. Jika email demo dimiliki akun dengan identitas lain, seed menolak overwrite. Seed ditolak di production.

REST tersedia di `http://localhost:8080/api/v1`; WS di `ws://localhost:8080/api/v1/ws/teams/{team_id}/tactics/{tactic_id}`. Tidak ada `/save`, GET preview token, health endpoint, riwayat atau playback yang ditambahkan ke kontrak. Ctrl+C menghentikan HTTP dan konteks socket sebelum pool database ditutup.

Frontend pada `http://localhost:5173` memakai origin yang sama namanya untuk API (`localhost:8080`), bukan mencampur localhost dan127.0.0.1; cookie SameSite tetap berlaku meskipun CORS mengizinkan keduanya. Backend tidak mengubah file frontend. Untuk mode nyata Hermes perlu menonaktifkan mock dan memakai base URL yang sesuai.

## Pemeriksaan

```powershell
go test ./...
go vet ./...
```

Tanpa TEST_DATABASE_URL, test PostgreSQL **SKIP secara eksplisit**; hasil itu tidak boleh dianggap lulus integrasi. Menjalankan suite lengkap, termasuk heartbeat26detik:

```powershell
$env:TEST_DATABASE_URL = 'postgres://tacticroom:<password-lokal>@127.0.0.1:5432/tacticroom_test?sslmode=disable'
go test ./... -count=1 -v
```

Test membuat schema acak berprefix `tacticroom_test_` pada database yang diberikan, memigrasikannya dan menghapus **schema test miliknya sendiri** setelah selesai. Role test perlu CREATE SCHEMA. Jangan arahkan test ke production. `go test -short ./...` melewati heartbeat26detik, tetapi tetap menjalankan integration test lain bila DSN tersedia. `go test -race ./...` membutuhkan CGO dan compiler C yang sesuai; lingkungan implementasi Windows ini tidak menyediakannya.

Suite mencakup sesi/CSRF/cookie/rate limit, HTTP/WS lintas tim dan draft, undangan paralel/kapasitas30, CAS dan rollback, komentar paralel/retry/delete, pagination cursor, snapshot/reconnect, presence, logout/expiry/remove member, dua instance handler pada DB yang sama, serta100 update HTTP→PostgreSQL→WebSocket. Latency dari test loopback bukan hasil benchmark dua browser atau bukti deployment production.

Validator kontrak tetap dapat dijalankan terpisah:

```powershell
Set-Location -LiteralPath '..\contracts'
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

## Struktur dan batas operasional

- `cmd/tacticroom`: CLI migrate/seed/serve dan shutdown.
- `internal/app`: HTTP, aturan bisnis/validasi, transaksi PostgreSQL, keamanan, pagination, realtime, dan test.
- `internal/app/migrations`: schema forward dengan checksum.
- `scripts/init-dev.ps1`, `.env.example`, `compose.yaml`: konfigurasi lokal tanpa secret di source.

Mutasi domain menggunakan satu advisory lock eksklusif PostgreSQL; pembacaan/socket send memakai shared lock yang sama. Lock menjamin urutan commit outbox dan mencegah data socket dikirim setelah revoke efektif. Ini pilihan sederhana untuk kapasitas demo MVP; throughput tulis seluruh tim terserialkan, belum diukur untuk beban production besar. Rate counter dan presence lease disimpan di PostgreSQL agar tidak bergantung pada satu proses.

Socket men-tail outbox tiap50ms (test memakai20ms), maksimal100 event/1MiB per batch dan256KiB per frame, deadline kirim5detik; backlog berlebih menutup1013 dan meminta snapshot baru. Initial snapshot dibuat dengan subscription watermark pada transaksi yang mengecualikan write, lalu event commit berikutnya dibaca dari outbox. Presence diperiksa per1detik, ping25detik/pong10detik, editing lease30detik. Akses dicek sebelum setiap batch di bawah lock sampai seluruh write batch selesai; semua frame dalam batch berbagi izin yang tidak dapat dicabut di tengah send. Revoke idle terdeteksi pada polling berikutnya, tanpa menunggu update taktik.

Outbox, session yang sudah berakhir, dan rate keys belum memiliki job retensi otomatis. Ini tidak mengubah DTO/semantik MVP, tetapi perlu retensi/observability sebelum operasi jangka panjang. Header proxy IP belum dipercaya: rate IP memakai RemoteAddr, sehingga deploy di balik reverse proxy perlu kebijakan trusted proxy yang ditinjau. TLS/WSS production diterminasi oleh reverse proxy dan COOKIE_SECURE=true; deployment belum dikerjakan pada tahap ini.
