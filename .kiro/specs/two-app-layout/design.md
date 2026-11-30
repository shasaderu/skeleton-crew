# Design: Two-app layout

## Repo layout
```
LICENSE                MIT, shasaderu
README.md              overview of both apps
.gitignore
.kiro/specs/           skeleton-crew (board) and two-app-layout (this spec)
apps/board/            existing app, unchanged (see skeleton-crew spec)
apps/digest/           new app
```

## Restructure
`git mv` of the listed paths into `apps/board/`. All Board paths are relative to `__dirname`, so no code edits are needed. `.dockerignore` moves with the Dockerfile, since the Docker build context is `apps/board/`. Verified by running `npm run build` and `npm run verify` from `apps/board/`.

## Digest app layout
```
apps/digest/
  package.json     no dependencies, start script, engines node 22.x
  server.js        node:http listener, PORT, delegates to lib/handler
  api/index.js     Vercel function entry, exports the same handler
  lib/board.js     fetchItems(baseUrl, fetchFn, timeoutMs)
  lib/digest.js    group(items, now), summarize, formatting helpers (pure)
  lib/render.js    renderPage / renderError: HTML strings, escaping
  lib/handler.js   request handler: routing, 405, 502 handling
  test.js          `npm test`: node:test with a stub fetch and a local mock board
  vercel.json
```
Digest is deliberately separate from Board: it re-implements the small classification rules instead of importing them, and talks to Board only through its public HTTP API.

## Grouping
```
live = status in (registered, building, active)
overdue  = live && deadline && t < now
due24h   = live && deadline && 0 <= t - now <= 24h
active   = open && not overdue && not due24h
```
Sorted by deadline ascending, null deadlines last, ties by title.

## Request flow
1. `GET /` (or `/index.html`): fetch items, compute `now`, group, render, respond 200 `text/html` with `Cache-Control: no-store`.
2. Fetch failure: 502 error page.
3. `GET /healthz`: `{ok:true}`.
4. Other paths: 404. Other methods: 405 with `Allow: GET, HEAD`.

## Security
- Output escaping for `& < > " '` on every interpolated value.
- Link `href` only for http(s) URLs, with `rel="noopener noreferrer"`.
- No cookies, no body parsing, no writes. `BOARD_API_URL` is operator-controlled, not user-controlled, so there is no SSRF surface from requests.
- Headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy`, a CSP of `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'`. Styles are inline in the page, no scripts.

## Vercel
`apps/digest/vercel.json` rewrites `/(.*)` to the `/api` function (`api/index.js`). Root Directory is set to `apps/digest` in the Vercel project. `BOARD_API_URL` is an optional env var.
