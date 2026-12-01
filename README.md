# Skeleton Crew 💀

Two small apps for tracking hackathons, bounties and on-chain tasks, built for the Kiroween "Skeleton Crew" category. Specs are in `.kiro/specs/`. Licensed under [MIT](LICENSE).

| App | Path | What it is |
|---|---|---|
| **Board** | [`apps/board/`](apps/board) | The command center: one dense board sorted by deadline, live countdowns, urgency colors, one-click advance, a stored daily summary, and a write API gated by `ADMIN_TOKEN`. |
| **Daily Digest** | [`apps/digest/`](apps/digest) | A public, read-only daily digest page. On each request it fetches the Board's `GET /api/items` and renders today's date, a count header, and items grouped as overdue, due in 24h and active. No database, no auth, no writes. |

The two apps share no code. The Digest talks to the Board only through its public HTTP API. Each has its own `package.json`, Node 22 and **no npm dependencies**, and deploys as its own project.

```
apps/board/    command-center board (spec: .kiro/specs/skeleton-crew/)
apps/digest/   public daily digest   (spec: .kiro/specs/two-app-layout/)
```

## Daily Digest (`apps/digest`)
```
cd apps/digest
npm start        # http://localhost:3001
npm test         # node:test against a mock board API
```
| Var | Purpose |
|---|---|
| `BOARD_API_URL` | Board to read from. Default `https://skeleton-crew-eight.vercel.app`. |
| `PORT` | Listen port, default 3001. |

Grouping: *overdue* = live item (`registered`, `building`, `active`) past its deadline; *due in 24h* = live item due within 24 hours; *active* = every other open item. Done and missed items are hidden. Times are WIB (UTC+7). If the Board is unreachable the page returns 502.

Deploy on Vercel as a separate project: import this repo, set **Root Directory** to `apps/digest`, optionally set `BOARD_API_URL`. `apps/digest/vercel.json` routes every path to the function in `api/index.js`. `GET /healthz` is a health check.

# Board (`apps/board`)

Run everything below from `apps/board/` (`cd apps/board`). On Vercel, set the project's **Root Directory** to `apps/board`; for Render, point the Blueprint at `apps/board/render.yaml` and set the service's root directory to `apps/board`. For Docker, use `apps/board` as the build context.

Personal command center for hackathons, bounties and on-chain tasks. SQLite via built-in `node:sqlite` on long-running hosts, Turso (hosted SQLite, over its HTTP API) on Vercel. Vanilla JS frontend, no bundler.

| Desktop | Mobile |
|---|---|
| ![desktop](apps/board/docs/screenshots/desktop.png) | ![mobile](apps/board/docs/screenshots/mobile.png) |

## Scripts
| Command | What it does |
|---|---|
| `npm start` | run the server on `PORT` (default 3000) |
| `npm run build` | build gate: syntax-checks every JS file, validates `seed/items.json` against the API rules, checks deploy config. No bundling is needed. |
| `npm run verify` | end-to-end API checks (CRUD, advance chain, validation, auth, seed-once, digest, cron) against SQLite **and** against the Vercel entry with a mock Turso server |
| `npm run browser-check` | with the server running on :3000, drives headless Chrome over CDP and writes desktop/tablet/mobile screenshots to `./screenshots` |

## Environment variables
| Var | Where | Purpose |
|---|---|---|
| `ADMIN_TOKEN` | all deploys | Required for writes. With `NODE_ENV=production` (Docker) or on Vercel, writes return 503 until it is set. The UI asks for it once and keeps it in the browser. |
| `DB_PATH` | Docker / Render | SQLite file path. Default `./data/skeleton.db`, Docker uses `/data/skeleton.db`. |
| `TURSO_DATABASE_URL` | Vercel (required) | e.g. `libsql://skeleton-crew-<org>.turso.io` |
| `TURSO_AUTH_TOKEN` | Vercel (required) | `turso db tokens create skeleton-crew` |
| `CRON_SECRET` | Vercel | 16+ random chars. Vercel Cron sends it as a bearer token to `/api/cron/digest`. |
| `PORT`, `SEED_PATH` | optional | listen port, alternate seed file |

## Deploy: pick one

### Vercel + Turso
Vercel functions have no persistent disk and no long-running process. The app therefore stores data in Turso, and the daily digest runs from Vercel Cron instead of an in-process timer.

1. Create the database: `turso db create skeleton-crew`, then get `turso db show skeleton-crew --url` and `turso db tokens create skeleton-crew`.
2. Import the repo in Vercel. `vercel.json` already sets the build (`npm run build`), the output directory (`public`), the `/api/*` rewrite to `api/index.js`, and the cron.
3. Set `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ADMIN_TOKEN` and `CRON_SECRET` for Production, then deploy.
4. Open the URL. The first API request creates the tables and loads the 19 seed items, once only.

Cron: `5 17 * * *` (UTC) is 00:05 WIB. On the Hobby plan, Vercel crons run once a day with per-hour precision, so the digest lands between 00:05 and about 01:00 WIB. Vercel calls its Cron Jobs a legacy feature, to be migrated to the newer Schedules feature (public beta, November 2026). Existing crons keep working.

The Turso adapter (`src/store.js`) speaks the Hrana-over-HTTP protocol (`POST /v2/pipeline`) using only `fetch`. `npm run verify` tests it against a local mock of that protocol, not against real Turso. After the first deploy, load the page once and add or delete an item to confirm the round trip.

### Render (Docker + persistent disk)
New > Blueprint > this repo. `render.yaml` builds the Dockerfile, mounts a 1 GB disk at `/data` and generates `ADMIN_TOKEN` (find it in the dashboard). The disk needs a paid plan. Without one, the database resets on every deploy. The server runs the digest itself at 00:05 WIB and catches up on startup if it was asleep.

The container runs as the unprivileged `node` user. If a host mounts `/data` owned by root and startup fails with a permission error, remove `USER node` from the Dockerfile or fix the mount's ownership.

### Any Docker host / Fly.io / Railway
```
cd apps/board
docker build -t skeleton-crew .
docker run -p 3000:3000 -v sc-data:/data -e ADMIN_TOKEN=pick-a-secret skeleton-crew
```
Mount a volume at `/data`. If the host sleeps, call `POST /api/digest/run` with the bearer token from an external cron.

## API
`GET /api/items`, `POST /api/items`, `PUT /api/items/:id`, `DELETE /api/items/:id`, `POST /api/items/:id/advance`, `POST /api/items/:id/complete`, `GET /api/digest`, `POST /api/digest/run`, `GET /api/cron/digest` (CRON_SECRET), `GET /api/health`.

## Rules worth knowing
- Deadlines are WIB (UTC+7). Input without an offset is read as WIB.
- Advance: registered → building → submitted → waiting → done, active → done, parked → active.
- Urgent (72h or less) and overdue apply to `registered`, `building` and `active` items only. Submitted, waiting and parked items are muted. Change `LIVE_STATUSES` in `public/lib.js` and `src/digest.js` to alter this.
- The seed is applied once (a flag in the `meta` table, written in the same transaction). Deleted seed items stay deleted. To re-seed, use a fresh database.
