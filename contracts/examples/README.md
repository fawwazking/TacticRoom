# Payload fiktif untuk Hermes

Semua data, password, CSRF dan token undangan di folder ini **dummy dan tidak aktif**. Jangan mengganti dengan secret nyata. File JSON adalah body mentah REST atau satu frame WebSocket, bukan skenario response server yang telah berjalan. `[schema]` di manifest adalah JSON Pointer ke [OpenAPI](../openapi.yaml).

[manifest.json](manifest.json) mencatat schema, operation_id, arah request/response, dan status HTTP. Dua request dengan `expected_valid:false` sengaja melanggar schema (X=101 dan formation tanpa players), untuk dipasangkan dengan 422. Error response sendiri tetap payload yang valid terhadap ErrorResponse. Jalankan validator dari contracts/; seluruh file didaftar agar fixture tidak tertinggal.

| Alur mock | File utama | HTTP |
| --- | --- | --- |
| Bootstrap, daftar/login | auth-csrf.success, auth-register.request, auth-login.request, auth-session.success | 200/201 |
| Tim dan membership | team-create.request, team.success, teams.success, members.success | 200/201 |
| Undang/preview/accept | invitation-create.success, invitations.success, invitation-token.request, invitation-preview.success, invitation-accept.success | 200/201 |
| Undangan terminal | invitation.used, invitation.expired, invitation.revoked | 410 |
| Buat/baca/pustaka | tactic-create.request/success, tactic-get.success, tactics-page.success | 200/201 |
| Posisi | tactic-patch.request → tactic-patch.success → ws-tactic-updated.event | 200 |
| Bagikan | tactic-share.request → tactic-share.success | 200 |
| Komentar awal/retry | comment-create.request → comment-create.success atau comment-retry.success | 201/200 |
| Validasi | tactic-patch.invalid.request, tactic-patch.missing-players.request → validation.failed; comment-validation.failed | 422 |
| Akses | access.denied, resource.hidden, session.expired | 403/404/401 |
| Konflik | version.conflict, comment-key.conflict, comment-deleted.conflict, team-full.conflict | 409 |
| Snapshot/presence/delete/revoke | ws-*.event dan ws-presence-set.message | frame, bukan HTTP body |

Nama dalam tabel tanpa suffix tetap merujuk file `.json`. Fixture create adalah skenario terpisah dari GET/patch version12→13 dan share version1→2; jangan menggabungkan semuanya sebagai satu timeline tanpa state mock. Fixture snapshot adalah membership player yang sah pada shared, tidak boleh digunakan untuk menyimulasikan player membaca draft.

Skenario urutan yang perlu didukung mock Hermes:

1. Event tactic.updated datang sebelum response PATCH: pending tuntas sekali, response sama tidak menggeser marker lagi.
2. Response datang sebelum event: version sama menjadi deduplikasi, bukan write kedua.
3. Response version12 datang setelah baseline13: abaikan untuk state, pertahankan overlay baru.
4. Timeout PATCH: ambil snapshot, periksa last_mutation_id; jangan retry dengan base_version baru otomatis.
5. 409: simpan perubahan lokal dan hentikan antrean, tawarkan muat terbaru/salin catatan.
6. Komentar response+event+retry: hanya satu comment.id; komentar pada tactic.version sama tetap diproses. Setelah comment.deleted, response lama tidak menghidupkan komentar kembali.
7. Snapshot reconnect mengganti baseline tanpa replay gesture; sequence reset ke1.
8. access.revoked diikuti response HTTP lama: purge akses/cache dan abaikan response terlambat.
9. Accept sukses tetapi response hilang: retry410, cek membership via GET /teams; tidak menambah anggota dua kali.

Mock harus diaktifkan eksplisit; jangan menjadi fallback diam-diam bila API nyata gagal. Aturan lengkap pada [events.md](../events.md), [decisions.md](../../docs/decisions.md), dan [handoff](../../docs/handoff/backend.md).
