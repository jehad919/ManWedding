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
- `share.json`, `assets/og.jpg` – title, text and 1200×630 picture of the WhatsApp link preview;
  `server.js` adds the tags to the invitation, so `index.html` can be replaced freely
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
    npm start                # or: npm run dev, which restarts when the code changes
    # http://localhost:3001  ·  http://localhost:3001/admin

`server.js` loads `.env` with the `dotenv` package. Variables that are already set take priority,
and the file is optional, so on Render the dashboard settings are used.

## Deploy on Render
SQLite is a file, so the service needs a **persistent disk**; without one every deploy
or restart erases the RSVPs. Render disks need a paid instance (`starter`).
1. Render -> New -> Blueprint -> pick this repo (reads `render.yaml`: web service + 1 GB disk at `/var/data`).
2. Set `ADMIN_PASSWORD` when asked.
3. Open `https://<service>.onrender.com/admin`.

Back up the data any time with **تصدير CSV** on the dashboard, or copy `/var/data/rsvps.db` from the Render shell.
