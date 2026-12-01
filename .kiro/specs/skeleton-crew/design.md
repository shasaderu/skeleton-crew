# Design: Skeleton Crew

## Stack
- Runtime: Node 22, no npm dependencies.
- HTTP: `node:http` with a small router.
- Database: behind one async store interface (`src/store.js`):
  - `node:sqlite` file (WAL) for long-running hosts: local, Docker, Render.
  - Turso over its HTTP API (`POST /v2/pipeline`, via `fetch`) for Vercel, whose filesystem is ephemeral.
- Frontend: static HTML, CSS and vanilla ES modules. No build step.
- Why: nothing to install or break, one process, trivial to containerize. Trade-off: `node:sqlite` is flagged experimental in Node 22, so the Dockerfile pins `node:22`.

## Layout
All paths below are relative to `apps/board/`. The repo root also holds the second app, `apps/digest/` (see `.kiro/specs/two-app-layout/`).
```
server.js          long-running entry: store, init, scheduler, http.listen
api/index.js       Vercel function entry (Turso store, lazy init per warm instance)
src/app.js         shared request handler: routing, auth, static, limits
src/store.js       sqliteStore / tursoStore: execute(sql,args), transaction(stmts)
src/db.js          schema migration, seed-once
src/items.js       validation, CRUD, advance
src/digest.js      summary computation, storage, in-process scheduler
src/time.js        WIB helpers
public/            index.html, style.css, app.js, lib.js
seed/items.json    first-run seed (19 items)
scripts/           check.js (build gate), verify.js (API e2e), browser-check.js (CDP screenshots)
Dockerfile, render.yaml, vercel.json
```

## Schema
```sql
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('hackathon','bounty','onchain')),
  platform TEXT NOT NULL DEFAULT '',
  prize TEXT NOT NULL DEFAULT '',
  deadline TEXT,               -- ISO 8601 with +07:00 offset, NULL if none
  status TEXT NOT NULL CHECK (status IN
    ('registered','building','submitted','waiting','active','parked','done','missed')),
  nextAction TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE TABLE digests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  computedAt TEXT NOT NULL,
  openCount INTEGER NOT NULL,
  urgentCount INTEGER NOT NULL,
  overdueCount INTEGER NOT NULL,
  nearestTitle TEXT,
  nearestDeadline TEXT
);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);  -- 'seeded' flag

Seed-once: the item inserts and the `seeded` row go in one transaction. A concurrent second seeder (two cold starts) fails on the `meta` primary key and rolls back. On Turso the transaction is a Hrana `batch` where each step runs only if the previous one succeeded, followed by `ROLLBACK` when `COMMIT` did not succeed.
```
`prize` is text because prizes are mixed ("$5,000", "0.5 ETH", "TBD"). `deadline` is a text ISO string; it is normalized to `+07:00` on write. Sorting is done in SQL with `deadline IS NULL, deadline` on normalized strings, which sort correctly because they share one offset.

## API
| Method | Path | Notes |
|---|---|---|
| GET | `/api/items` | all items, sorted per R1.2 |
| POST | `/api/items` | create, 201 |
| PUT | `/api/items/:id` | partial update allowed |
| DELETE | `/api/items/:id` | 204 |
| POST | `/api/items/:id/advance` | next status per R3, 409 if none |
| POST | `/api/items/:id/complete` | status `done` |
| GET | `/api/digest` | latest digest or null |
| POST | `/api/digest/run` | recompute now |
| GET | `/api/cron/digest` | Vercel Cron target, needs `Bearer $CRON_SECRET` |
| GET | `/api/health` | `{ok:true, authRequired}` |

Errors: JSON `{error: "message"}` with 400/401/404/409.

## Urgency logic
`classify(item, now)` returns `done | muted | overdue | critical | urgent | normal | none`:
- status done/missed → `done`; parked, submitted, waiting → `muted`
- live and no deadline → `none`
- live, `deadline < now` → `overdue`
- live, remaining ≤ 24h → `critical`; ≤ 72h → `urgent`; else `normal`

The same rules exist in `public/lib.js` (live UI) and `src/digest.js` (server). They are small and kept side by side with a comment pointing at each other.

## Digest scheduler
- Long-running hosts: a `setTimeout` chain targets the next 00:05 WIB, runs the job, then reschedules. On startup, if the newest digest's WIB date is not today, it runs immediately.
- Vercel: `vercel.json` cron `5 17 * * *` (UTC) = 00:05 WIB calls `GET /api/cron/digest`, which checks `CRON_SECRET`. Hobby plan precision is per hour.
- `POST /api/digest/run` triggers the same function on demand.

## Frontend
- Single `GET /api/items` on load, then optimistic local updates after each write response.
- A 30s ticker re-renders countdowns and the header. A change in urgency class re-sorts nothing (sort is by deadline), only recolors.
- Desktop: CSS grid rows with a sticky header. Under 760px: each row becomes a card with the countdown and status at the top.
- Add/edit use a `<dialog>`. Deadline input is `datetime-local`, interpreted as WIB regardless of the browser zone.
- Colors: overdue red, under 24h orange, under 72h amber, normal slate, done/parked muted. Monospace for countdowns, system sans for text.
- Token prompt on first 401.

## Security
- All SQL parameterized. All user text inserted with `textContent`, never `innerHTML`.
- `link` accepted only if it starts with `http://` or `https://`.
- Static file serving is limited to `public/` with path traversal rejected.
- Body size capped at 64 KB.
- Writes gated by `ADMIN_TOKEN` (constant-time compare). In production (`NODE_ENV=production`, or any Vercel deploy) writes return 503 until a token is set, so a forgotten env var never leaves the board open.
- Icons are inline SVG, not emoji or symbol glyphs, so the controls don't depend on installed fonts.

## Deployment
- Docker/Render: `node:22-slim`, unprivileged `node` user, `/data` volume, `render.yaml` with a persistent disk.
- Vercel: `vercel.json` sets `buildCommand: npm run build`, `outputDirectory: public` (static UI on the CDN), a `/api/(.*)` rewrite to `api/index.js`, and the daily cron. Requires `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ADMIN_TOKEN` and `CRON_SECRET`.
- Build: there is nothing to bundle. `npm run build` is a gate that fails on syntax errors, invalid seed rows or broken deploy config.
