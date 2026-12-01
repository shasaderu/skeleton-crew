# Requirements: Two-app layout (Board + Daily Digest)

The Kiroween "Skeleton Crew" category requires two distinct apps in one open-source repository. This spec restructures the repo into `apps/board` (the existing command-center board) and `apps/digest` (a new public daily digest site), and adds an MIT license.

## Glossary
- **Board**: the existing app, moved to `apps/board/`. Specified in `.kiro/specs/skeleton-crew/`.
- **Digest**: the new app in `apps/digest/`, "Skeleton Crew Daily Digest".
- **Board API**: `GET {BOARD_API_URL}/api/items` on a deployed Board.
- **Live item**: an item with status `registered`, `building` or `active` (same meaning as in the Board spec).
- **Open item**: an item whose status is not `done` or `missed`.

## Requirements

### R1. Restructure
1. `src/`, `api/`, `public/`, `seed/`, `scripts/`, `docs/`, `server.js`, `package.json`, `vercel.json`, `Dockerfile`, `render.yaml`, `.vercelignore` SHALL live in `apps/board/`. `.dockerignore` moves with the Dockerfile because it applies to the Docker build context.
2. `.kiro/`, `README.md`, `.gitignore` and `LICENSE` SHALL stay at the repo root.
3. Board code and behavior SHALL be unchanged. Moves SHALL use `git mv` so history is preserved.
4. From `apps/board/`, `node server.js`, `npm run build` and `npm run verify` SHALL work.

### R2. Digest app
1. Digest SHALL be standalone: its own `package.json`, its own server, no code shared with Board, no npm dependencies.
2. On each page request Digest SHALL fetch `{BOARD_API_URL}/api/items`. `BOARD_API_URL` SHALL default to `https://skeleton-crew-eight.vercel.app`. A trailing slash in the variable SHALL be tolerated.
3. The page SHALL show today's date and a summary count header (overdue, due in 24h, active, total).
4. Items SHALL be grouped into three sections in this order:
   - **Overdue**: live items whose deadline has passed.
   - **Due in 24h**: live items whose deadline is within the next 24 hours.
   - **Active**: every other open item (live items due later or with no deadline, and submitted, waiting or parked items).
   Done and missed items SHALL NOT appear.
5. Each item SHALL show title, kind, platform, prize and deadline. Within a section items SHALL be sorted by deadline ascending, items without a deadline last.
6. Rendering SHALL be server-side HTML only. Digest SHALL have no database, no auth and no write endpoints. Non-GET/HEAD requests SHALL return 405.
7. All item text SHALL be HTML-escaped. Item links SHALL be rendered only when they start with `http://` or `https://`.
8. If the Board API is unreachable, slow (5 s timeout) or returns an invalid body, Digest SHALL render an error page with HTTP 502 instead of crashing.
9. Dates and deadlines SHALL be displayed in WIB (UTC+7), matching Board.
10. `GET /healthz` SHALL return `{ok:true}` without calling the Board API.

### R3. Deployment
1. `apps/digest/vercel.json` SHALL let `apps/digest` deploy as its own Vercel project (Root Directory `apps/digest`), serving all routes from one function.
2. Digest SHALL also run with `node server.js` and honor `PORT`.

### R4. License
1. A standard MIT `LICENSE` file SHALL exist at the repo root with copyright holder `shasaderu`.

### R5. Documentation
1. Root `README.md` SHALL describe the two-app layout, how to run and deploy each app, and the license.
2. `.kiro/` specs SHALL describe the layout (this spec, plus path updates in the Board spec).

## Assumptions
- Board's `GET /api/items` is public and needs no token (it is read without auth today).
- The year of the copyright line is 2026 (current date).
