# TacticRoom

TacticRoom is a full-stack football tactics workspace for amateur teams. Coaches set up formations on an interactive pitch, keep plans private as drafts, and share them with players. Players can review shared boards and discuss the plan with their team.

**React · TypeScript · Tailwind CSS · Go · PostgreSQL · WebSocket**

## Demo

[![Animated preview of the Gegenpress and Counter Attack tactics](docs/demo/tacticroom-preview.gif)](docs/demo/tacticroom-demo.mp4)

[Watch the full MP4 demo (24 seconds)](docs/demo/tacticroom-demo.mp4)

The demo opens with the actual TacticRoom screens for **Fawwaz Wijdan FC**. The animated sequences are illustrations based on the saved boards. In-app tactical playback is planned as a follow-up.

| Board | What to watch |
| --- | --- |
| **Gegenpress · 4-3-3** | Three players close the ball near the right touchline and shut off the pass back into midfield. |
| **Counter Attack · 4-3-3** | The striker drops to receive the first pass, the right winger runs into space, and the full-back overlaps. |

The boards draw inspiration from UEFA's analysis of [PSG's pressing against Inter](https://www.uefa.com/uefachampionsleague/news/029a-1de9d126962d-87e708b9adaf-1000--in-the-zone-how-paris-movement-bewildered-inter/) and [its attacking transitions against Aston Villa](https://www.uefa.com/uefachampionsleague/news/0298-1d88d95ed3e0-51860cd85a39-1000--in-the-zone-paris-winning-breaks-at-aston-villa/).

## Screenshots

![Fawwaz Wijdan FC dashboard with the two saved tactics](docs/demo/dashboard.jpg)

| Gegenpress editor | Counter Attack editor |
| --- | --- |
| [![Gegenpress editor with four pressing arrows](docs/demo/gegenpress.jpg)](docs/demo/gegenpress.jpg) | [![Counter Attack editor with six movement and passing arrows](docs/demo/counter-attack.jpg)](docs/demo/counter-attack.jpg) |

## What it does

- **Coach workspace** — edit an SVG tactics board, pick a formation, move markers with drag or coordinates, draw arrows, and save or share a plan.
- **Player view** — open shared tactics in read-only mode and discuss them in a team thread.
- **Live updates** — the Go API commits a change to PostgreSQL before the versioned update is sent over WebSocket. The player view reflects the update without a reload.
- **Team access** — separate coach and player roles plus invitation links and private drafts.

### Architecture

```text
React + TypeScript ── REST / WebSocket ── Go ── PostgreSQL
  editor and viewer       /api/v1           versioned writes + outbox
```

| Directory | Contents |
| --- | --- |
| [`frontend/`](frontend/) | React, Tailwind CSS, TanStack Query, and the SVG pitch. |
| [`backend/`](backend/) | Go API, WebSockets, PostgreSQL migrations, seed command, and Docker Compose. |
| [`contracts/`](contracts/) | [OpenAPI contract](contracts/openapi.yaml) and [WebSocket events](contracts/events.md). |
| [`design/`](design/) | FigCraft source, design gallery, and motion references. |

## Run locally with Docker

Use **Docker Desktop or Docker Engine with Compose v2**, **Go 1.26+**, **Node.js 22+**, and PowerShell. Docker runs PostgreSQL 17. Go and Vite run on your machine in separate terminals.

Clone the repo and start the backend:

```powershell
git clone https://github.com/fawwazking/TacticRoom.git
cd TacticRoom/backend
.\scripts\init-dev.ps1
docker compose up -d --wait
go run ./cmd/tacticroom migrate
go run ./cmd/tacticroom seed
go run ./cmd/tacticroom serve
```

The initialization script creates a local `backend/.env` with generated values on the first run. On later runs, keep that file and start again at `docker compose up`. The named volume preserves database contents. The API listens on `localhost:8080`.

In another terminal, from the repository root:

```powershell
cd frontend
npm ci
$env:VITE_USE_MOCK = "false"
$env:VITE_API_BASE_URL = "http://localhost:8080/api/v1"
$env:VITE_WS_BASE_URL = "ws://localhost:8080/api/v1/ws"
npm run dev
```

Open **http://localhost:5173**. Keep the same hostname for the frontend and API so browser sessions work. The seed creates fictional accounts `owner@example.test` and `player@example.test`. Their passwords are the values your local initializer generated for `DEMO_OWNER_PASSWORD` and `DEMO_PLAYER_PASSWORD`. The Fawwaz boards in the screenshots were made separately for the portfolio demo.

When the demo is over, stop Go and Vite with `Ctrl+C`, and run `docker compose down` from `backend/`. See the [backend guide](backend/README.md) for configuration and database integration tests.

### Frontend-only preview

```powershell
cd frontend
npm ci
$env:VITE_USE_MOCK = "true"
npm run mock
```

Mock mode uses in-memory data and can be run without Docker. The sample coach email is `pelatih@tactic.test` with a demo password such as `local-test-password`.

## Checks

Run `npm run check` in `frontend/` for lint, type checking, tests, and the production build. Run `go test ./...` in `backend/`. PostgreSQL integration tests need a separate database configured via `TEST_DATABASE_URL`; see the [backend guide](backend/README.md#pemeriksaan).

The project was tested locally with two browser sessions: a coach saved a coordinate change, the player's board updated without refresh, and the new value stayed after reloading.
