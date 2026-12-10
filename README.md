# Wedding invitation (men) + RSVP dashboard

Express + better-sqlite3. `server.js`, `private/` and the thank-you page follow the same
design in both repositories (WomenWedding and ManWedding); each site keeps its own database.

## Pages
| Path | What |
|---|---|
| `/` | the invitation; its RSVP form posts to `/api/rsvp` |
| `/thanks` | thank-you page the guest lands on after confirming |
| `/admin/login` | admin sign-in (username + password) |
| `/admin` | responses, totals, guests' messages, delete, CSV export |

## Files
- `index.html`, `thanks.html`, `music.mp3`, `assets/` – public (only these are served)
- `private/login.html`, `private/admin.html` – admin pages, served by `server.js` only
- `server.js` – API, sessions, SQLite (`rsvps` table is created automatically)

## Environment variables
| Variable | Default | Notes |
|---|---|---|
| `ADMIN_PASSWORD` | – | **required**, the admin login is disabled without it |
| `ADMIN_USER` | `admin` | admin username |
| `SESSION_SECRET` | derived from the password | signs the login cookie (sessions last 7 days) |
| `DB_PATH` | `./data/rsvps.db` | SQLite file; must be on persistent storage in production |
| `PORT` | `3000` | |

## Run locally
    npm install
    cp .env.example .env     # then set ADMIN_PASSWORD in .env
    npm run dev
    # http://localhost:3001  ·  http://localhost:3001/admin

`npm run dev` loads `.env` with Node's built-in `--env-file` (no dotenv package) and restarts
when the code changes. `npm start` does not read `.env`; Render passes the variables itself.

## Deploy on Render
SQLite is a file, so the service needs a **persistent disk**; without one every deploy
or restart erases the RSVPs. Render disks need a paid instance (`starter`).
1. Render -> New -> Blueprint -> pick this repo (reads `render.yaml`: web service + 1 GB disk at `/var/data`).
2. Set `ADMIN_PASSWORD` when asked.
3. Open `https://<service>.onrender.com/admin`.

Back up the data any time with **تصدير CSV** on the dashboard, or copy `/var/data/rsvps.db` from the Render shell.
