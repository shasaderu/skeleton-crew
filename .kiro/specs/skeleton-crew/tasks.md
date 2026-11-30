# Tasks: Skeleton Crew

Paths are relative to `apps/board/` (moved there by `.kiro/specs/two-app-layout/`).

- [x] 1. Project scaffold: `package.json` (start/build/verify scripts), folder layout, `.gitignore`
- [x] 2. Time helpers and WIB normalization (`src/time.js`) (R1.4, R2.4)
- [x] 3. Database layer: store adapters (SQLite, Turso HTTP), schema, transactional seed-once (`src/store.js`, `src/db.js`) (R7)
- [x] 4. Items module: validation, CRUD, advance, complete (`src/items.js`) (R2, R3)
- [x] 5. Digest module: compute, store, in-process scheduler, cron endpoint (`src/digest.js`) (R8)
- [x] 6. HTTP handler and entries: routing, auth, static, limits (`src/app.js`, `server.js`, `api/index.js`) (R9)
- [x] 7. Frontend shared logic: classify, countdown, summary, filters (`public/lib.js`) (R1, R4, R5, R6)
- [x] 8. Frontend UI: board, urgent strip, header, filters, dialog, token prompt, SVG icons (R1-R6, R10)
- [x] 9. Styling: dark theme, urgency colors, responsive cards (R10)
- [x] 10. End-to-end API verification, `npm run verify`: 58 checks across SQLite and the Vercel entry with mock Turso (R2, R3, R7, R8, R9)
- [x] 11. Browser check at desktop (1366), tablet (900) and mobile (390) widths via headless Chrome over CDP (`scripts/browser-check.js`). Found and fixed icons that relied on emoji/symbol fonts and platform names breaking mid-word. No horizontal overflow, no console errors. Screenshots in `docs/screenshots/`.
- [x] 12. Deployment files and README: Dockerfile, `render.yaml`, `vercel.json`, `.vercelignore`, env var docs (R11)
- [x] 13. Seed data: 19 items in `seed/items.json`. They pass API validation and load in deadline order on first run.
- [ ] 14. Deploy to a public URL. Left to the user: no host credentials in the build sandbox. Everything else is prepared (R11.4).
