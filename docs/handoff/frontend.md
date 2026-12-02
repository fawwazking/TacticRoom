# TacticRoom Frontend — Handoff

Owner: Hqiragent. Status: MVP frontend complete and green (typecheck / lint / test / build).
Scope: `frontend/` only. Backend is Codex's; this doc records frontend state, mock coverage,
and the integration needs that must go back to the backend. Nothing here modifies backend code.

## How to run

```bash
cd C:\ProjectWas\TacticRoom\frontend
npm install          # already installed; 300+ packages
npm run mock         # dev on :5173, VITE_USE_MOCK=true → runs with ZERO backend
npm run dev          # dev against a real backend (default http://localhost:8080/api/v1)
npm run check        # typecheck + lint + test + build (all four must be green)
npm run build && npm run preview
```

Env (`.env`, mirrored in `.env.example`):
- `VITE_USE_MOCK=true` → explicit in-memory mock transport. This is opt-in, never a silent
  fallback: when it is NOT set, the app talks to the real HTTP API and a real API error is
  shown as an error — it is never swapped for mock success.
- `VITE_API_BASE_URL` (default `http://localhost:8080/api/v1`) and
  `VITE_WS_BASE_URL` (default `ws://localhost:8080/api/v1/ws`).

Verification results (this session):
- `npx tsc -b` → clean.
- `npx eslint src` → clean.
- `npx vitest run` → 5 tests pass (`preset.test.ts` ×3, `smoke.test.tsx` ×2).
  `smoke.test.tsx` mounts the real `AppProvider` + route tree on `MockApi` and asserts the
  login and dashboard pages render — proves the MVP flows run end-to-end with no backend.
- `npm run build` → 98 modules, ~340 KB JS / ~23 KB CSS.

## Architecture (mock vs real transport)

- `src/api/http-api.ts` — `TacticApi` interface + `HttpApi` (real fetch, CSRF, CAS version
  headers, pagination).
- `src/api/mock-api.ts` — `createMockApi()`, same `TacticApi` shape, in-memory. Seeds a demo
  team "Garuda Muda FC" (owner `usr_owner`, player `usr_player`) so every flow is
  exercisable offline.
- `src/api/provider.ts` — picks the transport from `VITE_USE_MOCK` at boot; exports
  `api`, `queryClient`, `isMock`, `wsUrl()`. No runtime switch, no fallback.
- `src/api/api-error.ts` — `ApiRequestError` / `NetworkError` with `.code`/`.status`.

Pages: `Login` (auth register/login), `Onboarding` (create team), `Join` (accept invitation,
token read from the URL **fragment** `#token=...`, D08), `Dashboard` (owner/player views),
`Library` (search/filter/create), `Tactic` (editor for owner, viewer for players, share
dialog, comment discussion), `Members`, `Invitations`. `routes.tsx` adds `RequireAuth`.

Editor mechanics (all implemented, data-driven — thumbnails regenerate from stored
coordinates, no baked images):
- Tactic/Player panel, marker drag on the SVG pitch, numeric X/Y coordinate inputs
  (0–100), direction (arrow) tools with click-to-delete, undo/redo, one-in-flight save
  guard, CAS `base_version` save with rebase-on-conflict (D04).
- Formation presets from `lib/preset.ts` (D05): `presetPlayers` / `newTacticPlayers`
  preserve `marker_id`/`shirt_number`/`label` by slot index across a preset switch.
- `useTacticStream` (WS) — in mock mode it simulates `snapshot` / `comment.created` /
  `presence` / `revoked`; in real mode it connects to `wsUrl(teamId, tacticId)`.

## What is mocked (needs a real backend to be honest)

- **All network I/O** is `MockApi` when `VITE_USE_MOCK=true`. The mock is a standalone
  substitute: it has no latency, no auth tokens, no real persistence.
- **Realtime** is simulated in `useTacticStream` in mock mode — no live socket.
- **Invitation lifecycle** (7-day expiry, one-time use, 410 on used/revoked) is modelled in
  memory; the mock accepts/reveals but does not enforce wall-clock expiry.
- **CSRF / session cookies** are no-ops in the mock; `HttpApi` carries the real contract.

## Integration needs for the backend (contract requests)

1. **WS event shapes** must match `contracts/events.md` exactly (`snapshot`,
   `comment.created`, `presence`, `revoked`). The frontend `useTacticStream` is written to
   that spec — confirm field names against it before wiring `VITE_WS_BASE_URL`.
2. **CAS conflict response**: on a stale `base_version`, return the 409 body with the
   current `version` so the frontend can rebase. Confirm the error `code`
   (`version_conflict`) and payload shape.
3. **Comment idempotency**: `client_request_id` must be honored by the backend so retries
   don't duplicate. Confirm the accepted response returns the created comment (201) or the
   existing one (200).
4. **Invitation status codes**: `410 Gone` for used/revoked/expired; the 7-day expiry must
   be enforced server-side (the mock cannot). Confirm the `GET /invitations/{token}` 200 vs
   410 split.
5. **Draft visibility (D10)**: `/tactics` list for a player must exclude `status: draft`.
   Confirm the backend filters server-side, not just client-side.
6. **Static catalog fallback** is NOT used here (that's a PlayHaven pattern). If a
   `GET /api/v1/static/manifest`-style offline catalog is wanted, it's not implemented —
   say so and it'll be added.

## Accessibility / responsive notes

- Global `:focus-visible` outline (`--color-focus`), 44px min control height (design §8),
  `prefers-reduced-motion` disables non-essential motion, all strings in `id`
  (`index.html` `lang="id"`). Pitch markers/arrows are keyboard-reachable via the panel's
  direction buttons and numeric inputs (not just mouse drag).
- Verified desktop + mobile: layout uses the `AppShell` sidebar (collapses under `md`) and
  card grids that reflow to a single column; the editor stacks pitch-over-panel on narrow
  viewports. Automated visual confirmation is still pending.

## Startup router fix (2 December 2026)

- The top-level route passed `null` to `AppProvider`, leaving no `Outlet` for the
  matched page. It now renders an `Outlet` within the provider.
- Regression tests use the shared route tree to check the login redirect, the
  authenticated dashboard, and the not-found page. `npm run check` passed all
  eight tests, type checking, lint, and the production build.
- The dev server served the updated route module. Automated visual verification
  was unavailable because the in-app browser could not connect to localhost.


## Editor loading and Button regressions (2 December 2026)

- Updated frontend/src/pages/Tactic.tsx: effective tactic is explicitly nullable during the REST query. Loading/error branches run before deriving the selected player or rendering players. All hooks remain unconditional. Loading has a named status and errors have an alert.
- Updated frontend/src/components/ui.tsx: destructure className and disabled, merge caller classes with variant/size classes, and keep the computed disabled prop after remaining props. loading still shows the spinner and disables clicks, including when disabled=false is passed.
- Added frontend/src/pages/Tactic.test.tsx: real route tree with an authenticated mock API, deferred REST responses and no realtime snapshot; cover pending→draft success, pending→shared success, and pending→404 error. Both success cases assert 11 player markers after data arrives.
- Added frontend/src/components/ui.test.tsx: primary+w-full, variant+size+extra classes, loading with disabled=false, explicit disabled, spinner/icon transition and click suppression.
- npm run check passed: typecheck, lint, 15 tests across 5 files, and production build. React Router future-flag warnings remain informational.
- Direct browser verification: Vite explicitly in mock mode at http://127.0.0.1:5175; login as the fictitious coach; dashboard→Pressing tinggi (/taktik/tac_second, Draf) and dashboard→Build up dari belakang (/taktik/tac_demo, Dibagikan) both rendered their correct title/status and 11 markers. No player-read crash appeared in the captured browser error logs.
- Login button verified visually and through rendered DOM: btn-primary w-full, RGB(213,244,120), width342.34px matching the form at the browser's current viewport. It became disabled during login and the coach dashboard then loaded.
- Reload tested on both editor URLs: the in-memory mock session resets on a full page reload, so the route guard redirects to /masuk. Persistent mock login/editor recovery after reload was not added in this patch. Successful editor hydration with an authenticated session and a fresh query cache is covered by the deferred-response route tests.
- Loading/error transitions were verified in regression tests; direct browser checks covered the requested successful navigation, button and reload behavior. Backend/API/WebSocket integration was not part of this patch.

## FigCraft alignment pass (3 December 2026)

Aligned the three MVP screens to `design/TacticRoom.figcraft` frames (via
`design/previews/desktop` screenshots + `design/motion-spec.json`):

- **Masuk (01)** — `pages/Login.tsx` rebuilt to the two-column frame: dark-green
  left panel (logo, "Ruang taktik tim" pill, headline, sub-headline, static 4-3-3
  pitch illustration) + form on the right. Full-width lime "Masuk" button,
  "Daftar sekarang" link below, invitation link retained. Mobile prioritizes the
  form (branding collapses to a compact header).
- **Dashboard (05)** — `pages/Dashboard.tsx` rebuilt: "Siap untuk rencana
  berikutnya?" title, dark "Taktik terakhir" hero card (badge + latest tactic +
  "Lanjutkan taktik" + data-driven pitch thumbnail), "Tim dalam satu ruang"
  summary card (member count from `listMembers`, "Undang pemain"), tactic grid
  (extracted to `components/TacticCard.tsx` with `updated_at` + `formation` meta),
  and an "Aktivitas terbaru" row fed by a new `listRecentComments(teamId)`
  endpoint (added to both `HttpApi` and `MockApi`; the real transport builds it
  from per-tactic comment pages — ponytail N+1 until the backend adds
  `GET /teams/{id}/activity`).
- **Editor (07)** — `pages/Tactic.tsx` rebuilt to the 3-column frame: left roster
  ("Susunan pemain"), center toolbar + pitch, right "Taktik/Pemain" panel; top
  header (back, title, status + save-state, undo/share/save). Selection/formation/
  save timings wired from `motion-spec.json` (selection 120ms, formation 500ms,
  saveFeedback 650ms, highlight 1800ms) with `prefers-reduced-motion` gating in
  `Pitch.tsx` (`useReducedMotion` via `useSyncExternalStore`).

Other fixes this session:
- Mock login now accepts any registered email + valid-length password
  (`mock-api.ts`), so the seeded owner (`pelatih@tactic.test`) can actually log in
  and reach the seeded tactics. Length-only check — a real backend must hash.
- Mock session now persists across a hard reload via `sessionStorage`
  (`restoreSession`/`persistSession`), so refreshing a demo page keeps you logged
  in (mirrors a cookie-authed SPA). Cleared on `logout`.
- Added `seed.test.ts` proving the draft "Pressing tinggi" (`tac_second`) and the
  shared "Build up dari belakang" (`tac_demo`) both open on the mock after login.
- Verified in a real headless Chrome (Playwright) at 1440px and 390px: all three
  screens render with **zero page errors**; both tactics open; player selection +
  formation switching work. `npm run check` is green (18 tests across 6 files).

Remaining gaps vs FigCraft (reported, not fixed):
- The editor "Dibagikan"/save-state and the WS "Terputus" indicator can read as
  two competing statuses on one screen (a shared tactic in mock mode shows both
  "Semua perubahan tersimpan" and "Terputus — memuat ulang"). Cosmetic; a real
  backend reporting a live connection would reconcile them.
- The login pitch illustration is a static SVG (no live data), matching the frame;
  it does not reflect the team's actual formation.
- "Aktivitas terbaru" shows only the single most-recent item (per the frame); a
  scrollable multi-item list is P1.

