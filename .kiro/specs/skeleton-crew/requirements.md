# Requirements: Skeleton Crew

A personal command-center web app for a solo builder. It tracks hackathons, bounties and on-chain tasks in one board, with deadlines, statuses and next actions, so nothing slips.

This app lives in `apps/board/`. A separate public read-only digest app (`apps/digest/`) consumes its `GET /api/items`; see `.kiro/specs/two-app-layout/`.

## Glossary
- **Item**: one tracked hackathon, bounty or on-chain task.
- **Open item**: an item whose status is not `done` or `missed`.
- **Live item**: an open item with status `registered`, `building` or `active`. These still need work before the deadline.
- **WIB**: Western Indonesia Time, UTC+07:00. All deadlines are stored and displayed in WIB.

## Requirements

### R1. Board
1. The board SHALL show one row per item.
2. Rows SHALL be sorted by deadline ascending. Items with no deadline SHALL come last. Ties SHALL break by `createdAt`.
3. Each row SHALL show title, kind, platform, prize, deadline, live countdown, status and next action.
4. Countdown SHALL read `Xd Xh` when 24h or more remain, `Xh Xm` when under 24h and at least 1h remain, and `Xm` when under 1h. It SHALL update at least once per minute without a page reload. Past deadlines SHALL read as overdue, for example `-2d 3h`.
5. Row title SHALL link to `link` when present, and `note` SHALL be reachable from the row.

### R2. CRUD
1. The user SHALL be able to add, edit and delete an item.
2. The user SHALL be able to complete an item in one click, which sets status `done`.
3. Delete SHALL ask for confirmation.
4. The server SHALL validate input: `title` required, `kind` and `status` from the allowed enums, `deadline` either null or a valid ISO 8601 timestamp. Invalid input SHALL return HTTP 400 with a message.
5. `updatedAt` SHALL change on every write. `createdAt` SHALL never change.

### R3. Advance
1. Each row SHALL have a one-click advance control.
2. Transitions: `registered→building→submitted→waiting`, `active→done`, `parked→active`.
3. `waiting→done` is an assumption (see Assumptions). `done` and `missed` have no advance; the control SHALL be disabled on those rows.

### R4. Urgency
1. A live item due in 72 hours or less (and not yet past) SHALL be highlighted as urgent.
2. A live item past its deadline SHALL be shown in red as overdue.
3. An urgent strip above the board SHALL list urgent and overdue items, overdue first.
4. Row color SHALL encode urgency: overdue (red), under 24h (orange), under 72h (amber), otherwise neutral. Done, missed and parked rows SHALL be visually muted.

### R5. Summary header
The header SHALL show: open count, items due within 72h, nearest upcoming deadline (title and countdown), and overdue count. Values SHALL be computed live in the browser from the current items.

### R6. Filters
1. Kind filter: all / hackathon / bounty / onchain.
2. Status filter: open (default) / all / each individual status.
3. Filters SHALL combine, and the header SHALL be unaffected by them.

### R7. Persistence
1. Items SHALL be stored in a server-side SQLite database, not only in the browser.
2. On first run only, the database SHALL be seeded from `seed/items.json`. After that the seed SHALL never be re-applied, so deleted seed items stay deleted.
3. The database path SHALL be configurable (`DB_PATH`) so it can sit on a persistent volume.
4. On serverless hosts with an ephemeral filesystem (Vercel), items SHALL be stored in a hosted database (Turso) configured by environment variables.

### R8. Daily digest
1. A scheduled job SHALL recompute the summary counts once a day at 00:05 WIB and store a row in `digests` (`computedAt, openCount, urgentCount, overdueCount, nearestTitle, nearestDeadline`).
2. The job SHALL also run once on startup if no digest exists from the current WIB day, so a restarted or sleeping host catches up.
3. `POST /api/digest/run` SHALL trigger it on demand, for external cron on hosts that sleep.
4. The UI SHALL show the latest digest time and counts.
5. On Vercel, the daily run SHALL come from Vercel Cron calling `/api/cron/digest`, authorized by `CRON_SECRET`.

### R9. Access control
Because the app is public, writes SHALL be protected. If `ADMIN_TOKEN` is set, every non-GET request SHALL require `Authorization: Bearer <token>`, and the UI SHALL prompt for the token once and keep it in the browser. If it is unset, writes are open in local development and refused with 503 in production.

### R10. Design
Dark command-center look, urgency color-coding, clean typography. Usable on mobile (rows collapse to cards) and desktop (dense table-like rows).

### R11. Deployment
1. The app SHALL run with `npm start` (`node server.js`) and no npm dependencies.
2. `npm run build` SHALL pass, and fail on syntax errors, invalid seed data or broken deploy config.
3. The repo SHALL ship deploy config for Docker, Render (`render.yaml`) and Vercel (`vercel.json`).
4. The actual deploy is done by the user. The build sandbox has no host credentials.

## Assumptions (flag if wrong)
- `waiting→done` is allowed so a finished item can leave the open set.
- Urgent and overdue apply only to live items. `submitted` and `waiting` items have no work left before the deadline, so flagging them red would be noise. Change `LIVE_STATUSES` in `public/lib.js` and `digest.js` to alter this.
- Parked items count as open but are never urgent or overdue.
- Deadlines entered without an offset are interpreted as WIB.
- Seed data: 19 items supplied by the user. Parenthetical remarks on Sari and Delphi were moved into `note`.
