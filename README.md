# GroundLAB Page

A self-hosted dashboard and admin panel for the GroundLAB makerspace. It shows whether the lab is currently open, a monthly opening-hours calendar, live printer camera streams, printer status (PrusaLink and Bambu Lab), quick links to lab services, and a statistics page fed by the `groundCounter` entry-counting service.

The project is a small Node.js HTTP server that serves a Vite-built frontend and a JSON API. All runtime settings are stored in a single JSON file and edited through the password-protected admin UI.

- Public dashboard: `/` (Groundlab), `/skylab` (Skylab)
- Admin panel: `/admin` (Groundlab), `/skylab/admin` (Skylab)
- Counter statistics: `/stats` (Groundlab), `/skylab/stats` (Skylab)
- Facial Recognition console: `/facial-recognition` (also available at the legacy `/facer` route; Groundlab only)

## Features

- **Live open/closed status** with a human-readable summary and reason.
- **Weekly schedule** per weekday, including multiple daily segments.
- **Schedule exceptions** for closed days, partial closures, custom hours, and "maybe open" (tentative) days.
- **Latvian public holiday support**, including Easter-based holidays and the observed-Monday rule, with optional automatic closure.
- **Manual override** to force the lab open or closed, optionally until the end of the day.
- **Monthly calendar** with per-day hours, holiday/exception highlighting, and month navigation.
- **Announcement banner** for temporary notices.
- **Configurable link groups** rendered as grids or vertical stacks.
- **Printer camera streams** via an external `go2rtc` instance, with in-page expand/reload and a fullscreen-style modal.
- **Printer status integrations**:
  - PrusaLink over HTTP(S) with Digest auth, API key, or no auth.
  - Bambu Lab over local MQTT/TLS (port 8883 by default).
  - Live state, job name, progress, remaining time, and nozzle/bed temperatures.
- **Counter statistics page** with KPI cards, time-bucket bar chart, weekday × hour heatmap, weekday totals, and recent entries.
- **Facial Recognition console** for staff, with:
  - Live-recognition status, KPI summary, arrivals-over-time chart, weekday × hour heatmap, and top visitors.
  - People catalogue with search, sorting, labels/notes, duplicate detection, batch merge, and batch delete.
  - Arrival history with filters, snapshot lightbox, CSV export, and deduplication.
  - System tab for camera preview/ROI, recognition thresholds, retention settings, and manual cache/backfill controls.
- **Light/dark theme** persisted in `localStorage`.
- **Responsive layout** for desktop and mobile.
- **Cookie-based admin authentication** with signed sessions and login rate limiting.

## Tech stack

| Layer | Technology |
| --- | --- |
| Backend | Node.js built-in `http`, CommonJS modules |
| Frontend | Vanilla JavaScript ES modules, Vite |
| Styling | Tailwind CSS v4 via `@tailwindcss/vite`, custom CSS variables |
| Build | Vite 8 (multi-page build) |
| Process manager | PM2 (optional, installed as a dependency) |
| Tests | Node.js built-in test runner (`node:test`) |

### Requirements

- Node.js `^20.19.0` or `>=22.12.0` (required by Vite 8)
- npm
- Optional: an external `go2rtc` server for camera streams
- Optional: the `groundCounter` service for the statistics page
- Optional: PrusaLink and/or Bambu Lab printers on the local network

## Project structure

```text
.
├── app.js                  # HTTP server, static file serving, API router
├── index.html              # Public dashboard entry point
├── admin.html              # Admin panel entry point
├── stats.html              # Counter statistics entry point
├── facer.html              # Facial Recognition console entry point
├── vite.config.mjs         # Vite build config + dev API middleware
├── package.json
├── dist/                   # Built frontend output (generated)
├── data/
│   └── groundlab.json      # Runtime configuration (generated, gitignored)
├── lib/
│   ├── auth.js             # Password check, signed cookie sessions, rate limiting
│   ├── bambu.js            # Bambu Lab MQTT/TLS client and status mapping
│   ├── counterStats.js     # groundCounter API proxy and heatmap computation
│   ├── defaultConfig.js    # Default configuration used when no data file exists
│   ├── env.js              # Minimal .env loader with hot reload
│   ├── facer.js            # Facial Recognition API proxy, analytics, and merges
│   ├── printers.js         # Combines Prusa and Bambu statuses
│   ├── prusalink.js        # PrusaLink HTTP client (Digest/API key/none) and poller
│   ├── schedule.js         # Opening-hours engine, holidays, calendar generation
│   └── store.js            # Config validation, persistence, secret sanitization
├── src/
│   ├── admin.js            # Admin UI logic
│   ├── facer.js            # Facial Recognition console shell/auth/tabs
│   ├── facer/              # Facial Recognition tab modules
│   │   ├── api.js
│   │   ├── arrivalsTab.js
│   │   ├── charts.js
│   │   ├── modals.js
│   │   ├── overviewTab.js
│   │   ├── peopleTab.js
│   │   └── systemTab.js
│   ├── main.js             # Dashboard UI logic
│   ├── stats.js            # Statistics UI logic
│   ├── lib/
│   │   ├── icons.js        # Inline SVG icon set
│   │   └── theme.js        # Theme persistence and toggling
│   └── styles/
│       └── theme.css       # Tailwind import and design tokens
├── test/
│   ├── counterStats.test.js
│   └── facer.test.js
└── innovs.jpg              # Static image asset
```

## Getting started

### 1. Install dependencies

```bash
npm install
```

> Note: `pm2` is listed as a dependency, so the optional process manager is installed locally as well.

### 2. Configure environment variables

Create a `.env` file in the project root:

```dotenv
PORT=3000
ADMIN_PASSWORD=change-me
SESSION_SECRET=generate-a-long-random-string
COOKIE_SECURE=auto
```

`.env` is gitignored. Do not commit real secrets.

### 3. Run in development

```bash
npm run dev
```

Vite serves the frontend with hot reload and mounts the API routes from `app.js` as dev middleware. The `/go2rtc` path is proxied to `http://localhost:3000` (see [Development notes](#development-notes)).

### 4. Build and run for production

```bash
npm run build
npm start
```

`npm run build` writes the bundle to `dist/`. `npm start` runs `node app.js`, which serves `dist/` plus the API. If `dist/` is missing, HTML routes return `503` with a message to run the build first.

## Environment variables

The loader in `lib/env.js` reads `.env` on startup and re-reads it when the file changes (mtime-based). Values already present in the real environment take precedence over `.env`.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port for `npm start`. |
| `ADMIN_PASSWORD` | none | Password for `/admin`. If unset, admin login is disabled (API returns `503`). |
| `SESSION_SECRET` | random per process | Secret used to sign admin session cookies. Set this in production so sessions survive restarts. |
| `COOKIE_SECURE` | `auto` | `true`, `false`, or `auto`. `auto` sets `Secure` when the request is HTTPS (direct TLS or `X-Forwarded-Proto: https`). |
| `DATA_FILE` | `data/groundlab.json` | Path to the Groundlab runtime configuration file. |
| `SKYLAB_DATA_FILE` | `data/skylab.json` | Path to the Skylab runtime configuration file. |
| `ENV_FILE` | `.env` | Custom path to the environment file. |
| `COUNTER_API_URL` | `http://127.0.0.1:8787` | Base URL of the Groundlab `groundCounter` API. |
| `COUNTER_API_KEY` | empty | Sent as `X-API-Key` to Groundlab `groundCounter` when set. |
| `SKYLAB_COUNTER_API_URL` | empty | Base URL of the Skylab `groundCounter` API. When unset, `/api/skylab/stats/*` returns `503`. |
| `SKYLAB_COUNTER_API_KEY` | empty | Sent as `X-API-Key` to Skylab `groundCounter` when set. |
| `FACER_API_URL` | `http://127.0.0.1:8080` | Base URL of the Facial Recognition service. |
| `FACER_API_KEY` | empty | Sent as `X-API-Key` to the Facial Recognition service when set. |

If `SESSION_SECRET` is empty, a random secret is generated at process start and all sessions are invalidated on restart.

## Configuration

Configuration lives in `data/groundlab.json` (or `DATA_FILE`). The file is created automatically from defaults when first needed. It is edited through `/admin`; direct edits are supported but validated when read.

The admin UI saves the whole config atomically. Secrets (`password`, `apiKey`, `accessCode`) are never sent back to the browser after saving; leaving the corresponding field blank preserves the stored value.

### Configuration schema

```jsonc
{
  "timezone": "Europe/Riga",
  "autoCloseLatvianHolidays": true,
  "site": {
    "name": "Groundlab",
    "offers": ["3D printing", "CO2 lasering", "Soldering"]
  },
  "announcement": {
    "enabled": false,
    "text": ""
  },
  "override": {
    "mode": "auto",          // "auto" | "open" | "closed"
    "reason": "",
    "expiresAt": null         // ISO timestamp or null
  },
  "weeklyHours": {
    "mon": { "open": true,  "start": "14:30", "end": "18:30" },
    "tue": { "open": true,  "start": "14:30", "end": "18:30" },
    "wed": { "open": true,  "start": "14:30", "end": "18:30" },
    "thu": { "open": true,  "start": "14:30", "end": "18:30" },
    "fri": { "open": true,  "start": "14:30", "end": "18:30" },
    "sat": { "open": false, "start": "14:30", "end": "18:30" },
    "sun": { "open": false, "start": "14:30", "end": "18:30" }
  },
  "exceptions": [
    {
      "id": "exc_2026-01-01",
      "startDate": "2026-01-01",
      "endDate": "2026-01-01",
      "type": "closed",      // "closed" | "custom" | "tentative"
      "allDay": true,
      "start": "14:30",
      "end": "18:30",
      "reason": "New Year's Day"
    }
  ],
  "linkGroups": [
    {
      "id": "services",
      "label": "Services",
      "layout": "grid",     // "grid" | "stack"
      "items": [
        {
          "id": "cams",
          "label": "Cameras",
          "meta": "Admin only",
          "url": "https://cams.example.com",
          "icon": "camera"
        }
      ]
    }
  ],
  "cameras": [
    {
      "id": "firstPrinter",
      "name": "First Prusa",
      "src": "/go2rtc/stream.html?src=firstPrinter&mode=mse&media=video",
      "printer": {
        "type": "none",     // "none" | "prusa" | "bambu"
        "url": "",          // PrusaLink base URL
        "authType": "digest", // "digest" | "apiKey" | "none"
        "username": "maker",
        "password": "",
        "apiKey": "",
        "host": "",         // Bambu Lab IP/hostname
        "port": 8883,
        "serial": "",       // Bambu Lab serial number
        "accessCode": ""    // Bambu Lab LAN access code
      }
    }
  ]
}
```

### Validation rules

- `timezone` must be a valid IANA time zone; otherwise it falls back to `Europe/Riga`.
- Times use 24-hour `HH:MM`. For open days, `end` must be after `start`.
- Dates use `YYYY-MM-DD` and are validated as real calendar dates.
- Exception `startDate` must be on or before `endDate`.
  - `closed` defaults to all-day. Set `allDay: false` with `start`/`end` for a partial closure.
  - `custom` and `tentative` always require a valid time range.
- Link and camera URLs must be `http://` or `https://`, or a safe root-relative path such as `/go2rtc/...`. Protocol-relative URLs (`//...`) are rejected.
- Allowed icon names: `camera`, `folder`, `table`, `calculator`, `link`, `wrench`, `book`, `globe`.
- `cameras[].printer.type` inference: if omitted, a printer with `url` is `prusa`, one with `host` is `bambu`, otherwise `none`.
- String lengths are clamped (for example site name 60, offers 80, announcement text 300, reasons 160–200).

## Opening-hours engine

`lib/schedule.js` evaluates the current status in the configured time zone.

1. Start with the regular weekly hours for today.
2. Apply matching exceptions by date range:
   - `closed` removes open time (all day or a sub-range).
   - `custom` replaces the regular schedule with the given open range.
   - `tentative` marks the range as "maybe open".
3. If `autoCloseLatvianHolidays` is enabled, Latvian holidays close the lab automatically (custom exceptions can override).
4. If a manual override is active and not expired, it takes precedence over everything.
5. The result includes the current state (`open`, `closed`, `tentative`), source (`regular`, `exception`, `override`), reason, today's segments, a seven-day outlook, and a regular-hours summary.

The calendar API/UI uses the same resolver for every day of a month, so highlights and tooltips match the live status.

## Printer integrations

Printer status is combined by `lib/printers.js` and exposed per camera ID.

### PrusaLink

`lib/prusalink.js` polls configured printers in the background and caches results:

- `GET /api/v1/status` for state and temperatures.
- `GET /api/v1/job` when a job is present for job name, progress, and remaining time.
- Supported auth: `digest` (MD5 or SHA-256, including `-SESS` variants), `apiKey` (`X-Api-Key`), or `none`.
- Status cache TTL is 25 seconds; background polling runs every 30 seconds.
- Request timeouts default to 3.5 s for status and 2.5 s for job data.

### Bambu Lab

`lib/bambu.js` implements a minimal MQTT 3.1.1 client over TLS:

- Connects to the printer over MQTT/TLS, default port `8883`, using `rejectUnauthorized: false` because Bambu printers use self-signed certificates.
- Authenticates as user `bblp` with the printer's LAN access code.
- Subscribes to `device/<serial>/report` and sends a `pushall` request.
- Maps `gcode_state` to a normalized state (`PRINTING`, `PAUSED`, `FINISHED`, `PREPARING`, `ERROR`, `IDLE`, etc.) and reports progress, remaining time, job name, temperatures, and print errors.
- Reconnects with backoff (5 s, 10 s, 15 s, then 30 s).
- Connections are created and torn down automatically as camera configuration changes.

### Status object

Each camera maps to a status object:

```jsonc
{
  "cameraId": "firstPrinter",
  "configured": true,
  "online": true,
  "state": "PRINTING",
  "tone": "printing",       // "ready" | "printing" | "amber" | "error"
  "progress": 42,
  "timeRemainingSec": 3600,
  "jobName": "part.gcode",
  "tempNozzle": 215,
  "targetNozzle": 215,
  "tempBed": 60,
  "targetBed": 60,
  "updatedAt": "2026-01-01T12:00:00.000Z",
  "error": null
}
```

Unconfigured cameras return `{ configured: false, online: false, state: null, tone: null }`. Offline printers return `state: "OFFLINE"` with an `error` message.

## Counter statistics integration

`lib/counterStats.js` proxies a separate `groundCounter` service configured by `COUNTER_API_URL` and `COUNTER_API_KEY`.

It calls:

| Counter endpoint | Purpose |
| --- | --- |
| `GET /api/summary?tz=...` | Today, last hour, 24 h, 7 d, all-time counts and last entry. |
| `GET /api/buckets?granularity=hour\|day&from=...&to=...&tz=...` | Bar-chart buckets. |
| `GET /api/entries?from=...&to=...&limit=...&offset=...` | Raw entries used for the heatmap and recent list. |
| `GET /health` | Health check for `/api/stats/health`. |

Supported chart ranges: `24h`, `48h`, `7d`, `30d`, `90d`. Supported heatmap windows: `7d`, `30d`, `90d`, `all`.

The server fetches all needed counter data in parallel, computes a 7 × 24 weekday/hour matrix in the requested time zone, and returns peak bucket/day/hour information. If the counter service is unreachable, the API responds with `502` (or `504` on timeout) and `unreachable: true`.

## HTTP API

### Public endpoints

Groundlab uses `/api/*` and Skylab uses the mirrored `/api/skylab/*` prefix (except `/api/auth/*`, which is shared across both rooms):

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/status`, `/api/skylab/status` | Current status, current month calendar, site info, link groups, public cameras, cached printer statuses. |
| `GET` | `/api/printers`, `/api/skylab/printers` | Fresh printer statuses (triggers a PrusaLink refresh when stale). |
| `GET` | `/api/calendar`, `/api/skylab/calendar` | Current month calendar. Optional `?month=YYYY-MM`. |
| `GET` | `/api/stats/overview`, `/api/skylab/stats/overview` | Counter overview. Optional `range`, `heatmap`, `tz`. |
| `GET` | `/api/stats/health`, `/api/skylab/stats/health` | Counter health. |
| `GET` | `/api/auth/me` | `{ authenticated, configured }` for the current session. |
| `POST` | `/api/auth/login` | Body `{ "password": "..." }`. Sets the session cookie. Rate-limited. |
| `POST` | `/api/auth/logout` | Clears the session cookie. |

### Facial Recognition endpoints (require a valid session)

These are proxied to the Facial Recognition service (`FACER_API_URL`) and accept the staff session cookie:

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/facer/overview` | KPIs, chart buckets, heatmap, top visitors, and recent arrivals. Optional `range`, `heatmap`, `tz`. |
| `GET` | `/api/facer/status` | Live recognition state and catalogue statistics. |
| `GET` | `/api/facer/people` | Paginated people list. Optional `search`, `sort`, `labeled`, `unlabeled`, `limit`, `offset`. |
| `PATCH` | `/api/facer/people/:id` | Update a person's label or notes. |
| `POST` | `/api/facer/people/merge` | Merge one person into another. |
| `GET` | `/api/facer/people/duplicates` | Find likely duplicate people. Optional `threshold`, `unlabeled_only`. |
| `GET` | `/api/facer/arrivals` | Paginated arrival history with filters. |
| `POST` | `/api/facer/arrivals/deduplicate` | Remove redundant arrivals inside the absence cooldown. |
| `GET` | `/api/facer/faces/:filename` | Face thumbnail. |
| `GET` | `/api/facer/snapshots/:filename` | Arrival camera snapshot. |
| `GET` | `/api/facer/preview-frame` | Current camera preview frame. |
| `GET` | `/api/facer/config` | Recognition settings and their specifications. |
| `PATCH` | `/api/facer/config` | Update recognition settings. |
| `GET` | `/api/facer/export/db` | Download the SQLite database backup. |

### Admin endpoints (require a valid session)

Groundlab uses `/api/admin/*` and Skylab uses `/api/skylab/admin/*`:

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/admin/config`, `/api/skylab/admin/config` | Full config with secrets blanked, plus current status. |
| `PUT` | `/api/admin/config`, `/api/skylab/admin/config` | Body `{ "config": {...} }` or the config object. Validates, preserves blank secrets, saves, and refreshes printer connections. |
| `POST` | `/api/admin/printers/test`, `/api/skylab/admin/printers/test` | Test PrusaLink or Bambu Lab connectivity without saving. |
| `POST` | `/api/admin/override`, `/api/skylab/admin/override` | Body `{ mode: "auto"\|"open"\|"closed", reason, untilEndOfDay }`. |
| `POST` | `/api/admin/holidays`, `/api/skylab/admin/holidays` | Body `{ year }`. Imports Latvian holidays as closed exceptions, skipping dates already covered. |

Example requests:

```bash
# Current status
curl -s http://localhost:3000/api/status | jq

# Specific month
curl -s "http://localhost:3000/api/calendar?month=2026-12" | jq

# Counter overview
curl -s "http://localhost:3000/api/stats/overview?range=7d&heatmap=30d" | jq

# Login and save the session cookie
curl -s -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"password":"change-me"}' http://localhost:3000/api/auth/login

# Read admin config with the session
curl -s -b cookies.txt http://localhost:3000/api/admin/config | jq
```

### Static routes

| Path | Serves |
| --- | --- |
| `/`, `/skylab` | `index.html` |
| `/admin`, `/admin.html`, `/skylab/admin` | `admin.html` |
| `/stats`, `/stats.html`, `/skylab/stats` | `stats.html` |
| `/facial-recognition`, `/facer` | `facer.html` |
| `/assets/*` | Built Vite assets, cached immutably |
| `/go2rtc/*` | Proxied to `http://localhost:3000` in Vite dev only |

The production server resolves static paths under `dist/`, rejects path traversal, returns `404` for missing files, and `405` for non-GET/HEAD requests outside the API.

Request bodies are limited to 1 MB and must be valid JSON.

## Authentication and security

- Admin authentication is a single shared password from `ADMIN_PASSWORD`, compared using SHA-256 hashes and `crypto.timingSafeEqual`.
- Sessions are stateless cookies named `gl_admin_session`, signed with HMAC-SHA256 using `SESSION_SECRET`.
- Session lifetime is 12 hours. Cookies are `HttpOnly`, `SameSite=Lax`, and optionally `Secure`.
- Login rate limit: 10 failed attempts per IP per 15 minutes. The client IP is taken from `X-Forwarded-For` when present, otherwise the socket address.
- Failed-attempt state is in memory and resets on restart.
- Printer credentials and access codes are stored in plain text in the data file; restrict file permissions, keep the file out of version control, and back it up securely.
- Bambu Lab connections intentionally accept self-signed TLS certificates.
- When placing the app behind a reverse proxy, forward `X-Forwarded-Proto` and set `COOKIE_SECURE=true` (or leave `auto`) so cookies are marked `Secure`.

## Development notes

- `npm run dev` starts Vite. The plugin in `vite.config.mjs` mounts `handleApiRequest` from `app.js`, so API behavior matches production. It rewrites `/admin` and `/stats` to their HTML files and proxies `/go2rtc` to port `3000`.
- The `/go2rtc` dev proxy target is hardcoded to `http://localhost:3000`. If you run `go2rtc` on another port or host, adjust `server.proxy` in `vite.config.mjs`.
- The frontend polls `/api/status` and printer statuses every 30 seconds on the dashboard, and `/api/stats/overview` every 30 seconds on the stats page.
- Production static files are served from `dist/`. HTML is served with `no-cache`; hashed assets under `/assets/` are immutable.
- Config writes are atomic (temp file + rename) and cached by mtime.

## Testing

Tests use the Node.js built-in test runner, so no extra dependencies are required:

```bash
node --test
```

To run a specific file:

```bash
node --test test/counterStats.test.js
```

The current suite covers heatmap aggregation in `Europe/Riga`, static serving of `/stats`, counter API proxying with `X-API-Key`, invalid range handling, offline-counter error mapping, Facial Recognition analytics/duplicate detection, staff auth on `/api/facer/*`, and the binary export proxies.

## Deployment

A simple production setup:

```bash
npm ci
npm run build
ADMIN_PASSWORD='...' SESSION_SECRET='...' NODE_ENV=production npm start
```

With PM2 (installed as a dependency):

```bash
npx pm2 start app.js --name groundlab
npx pm2 save
```

Put a reverse proxy (nginx, Caddy, etc.) in front of the Node server for TLS. Make sure the proxy passes `X-Forwarded-Proto` and, if needed, `X-Forwarded-For`.

The app also depends on external services that are not part of this repository:

- `go2rtc` for camera streams. Configure camera `src` URLs to point at your `go2rtc` instance (for example `/go2rtc/stream.html?src=...`).
- `groundCounter` for the statistics page, configured through `COUNTER_API_URL` and `COUNTER_API_KEY`.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| HTML routes return `503 Frontend bundle not built yet` | Run `npm run build`, or start with `npm run dev`. |
| `/admin` shows the unconfigured view | `ADMIN_PASSWORD` is missing or empty. Set it in `.env` and restart. |
| Login always fails after a restart | Set a stable `SESSION_SECRET`; otherwise sessions are signed with a new random secret each start. |
| Camera frames are blank | Verify the `go2rtc` server and the camera `src` URL. In dev, check the `/go2rtc` proxy target. |
| Printer status is offline | Check network access, credentials/access code, and that the printer allows local API/MQTT access. Use the Test button in `/admin`. |
| Stats page shows "Counter API unreachable" | Check `COUNTER_API_URL` and that the `groundCounter` service is running. The UI retries every 30 seconds. |
| Config changes are rejected | The API returns validation details in `error`. Check times, dates, URLs, and required fields. |
| Saved secrets disappeared | Secrets are intentionally blanked in API responses. Leave fields blank when saving to keep existing values. |

## License

This project is licensed under the GNU General Public License v3.0. See [LICENSE](LICENSE).

## Repository

<https://github.com/Terokex/groundlabPage>
