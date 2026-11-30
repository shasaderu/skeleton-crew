# Skeleton Crew 💀

Personal command center for hackathons, bounties and on-chain tasks. One dense board sorted by deadline, with live countdowns, urgency colors, one-click advance and a daily digest. Spec lives in `.kiro/specs/skeleton-crew/`.

Node 22, no npm dependencies. SQLite via `node:sqlite`. Vanilla JS frontend.

## Run locally
```
node server.js        # http://localhost:3000
```

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | 3000 | listen port |
| `DB_PATH` | `./data/skeleton.db` | SQLite file, put it on a persistent volume in production |
| `ADMIN_TOKEN` | unset | if set, every write needs `Authorization: Bearer <token>`. **Set it on any public deploy.** The UI asks for it once. |
| `SEED_PATH` | `./seed/items.json` | first-run seed |

The seed is applied once (flag stored in the DB). After that, deleted seed items stay deleted. To re-seed, delete the DB file.

## Deploy
- **Docker anywhere:** `docker build -t skeleton-crew . && docker run -p 3000:3000 -v sc-data:/data -e ADMIN_TOKEN=pick-a-secret skeleton-crew`
- **Render:** New > Blueprint > this repo (`render.yaml`). It mounts a disk at `/data`, which needs a paid plan. On a free plan with no disk, the DB resets on every deploy.
- **Fly.io / Railway:** use the Dockerfile and mount a volume at `/data`.

Hosts that sleep when idle will miss the 00:05 WIB digest timer. The server computes a catch-up digest on startup, and you can also hit `POST /api/digest/run` (with the bearer token) from any external cron.

## API
`GET /api/items`, `POST /api/items`, `PUT /api/items/:id`, `DELETE /api/items/:id`, `POST /api/items/:id/advance`, `POST /api/items/:id/complete`, `GET /api/digest`, `POST /api/digest/run`, `GET /api/health`.

## Rules worth knowing
- Deadlines are WIB (UTC+7). Input without an offset is read as WIB.
- Advance: registered → building → submitted → waiting → done, active → done, parked → active.
- Urgent (≤72h) and overdue apply to `registered`, `building` and `active` items only. Submitted, waiting and parked items are muted. Edit `LIVE_STATUSES` in `public/lib.js` and `src/digest.js` to change this.
