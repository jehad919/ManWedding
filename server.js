// Wedding invitation + RSVP server.
// Same file in both repositories (WomenWedding, ManWedding); each deployment keeps its own database.
const path = require('path');
// Local settings from .env, if there is one; variables already set (e.g. by Render) win.
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const express = require('express');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const ROOT = __dirname;
const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const DB_PATH = process.env.DB_PATH || path.join(ROOT, 'data', 'rsvps.db');
const SESSION_DAYS = 7;
const COOKIE = 'rsvp_admin';

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest();
// Sessions are signed with SESSION_SECRET; without one, the key is derived from the
// password, so changing ADMIN_PASSWORD signs everyone out.
const SESSION_KEY = process.env.SESSION_SECRET
  ? sha256('secret:' + process.env.SESSION_SECRET)
  : sha256('password:' + ADMIN_USER + ':' + ADMIN_PASSWORD);

// ---------- database ----------
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.exec(`CREATE TABLE IF NOT EXISTS rsvps (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  attending  INTEGER NOT NULL CHECK (attending IN (0, 1)),
  guests     INTEGER NOT NULL DEFAULT 0,
  note       TEXT    NOT NULL DEFAULT '',
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
)`);

const q = {
  insert: db.prepare('INSERT INTO rsvps (name, attending, guests, note) VALUES (?, ?, ?, ?)'),
  all: db.prepare('SELECT id, name, attending, guests, note, created_at FROM rsvps ORDER BY id DESC'),
  del: db.prepare('DELETE FROM rsvps WHERE id = ?'),
  stats: db.prepare(`SELECT
      COUNT(*)                                          AS responses,
      COALESCE(SUM(attending), 0)                       AS attending,
      COALESCE(SUM(CASE WHEN attending = 0 THEN 1 END), 0) AS declined,
      COALESCE(SUM(guests), 0)                          AS guests,
      COALESCE(SUM(CASE WHEN note <> '' THEN 1 END), 0) AS messages
    FROM rsvps`),
};

// ---------- app ----------
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
  next();
});

// Simple in-memory rate limiter: at most `max` hits per `windowMs` for each key.
function limiter(max, windowMs) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, arr] of hits) if (!arr.some((t) => now - t < windowMs)) hits.delete(k);
  }, windowMs).unref();
  return (key) => {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    hits.set(key, arr);
    return arr.length > max;
  };
}

// ---------- public pages ----------
const page = (file) => (req, res) => res.sendFile(path.join(ROOT, file));

// Link preview (WhatsApp etc.). The tags are added to index.html here rather than written in
// the file, so they survive design uploads and always carry the address the guest opened:
// og:image must be an absolute URL. The texts and image are in share.json.
const share = require('./share.json');
const shareImage = share.image + '?v=' + crypto.createHash('sha256')
  .update(fs.readFileSync(path.join(ROOT, share.image))).digest('hex').slice(0, 8);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function shareTags(req) {
  const origin = `${req.protocol}://${req.get('host')}`;
  const tag = (key, name, value) => `<meta ${key}="${name}" content="${escapeHtml(value)}">`;
  return [
    tag('name', 'description', share.description),
    tag('property', 'og:type', 'website'),
    tag('property', 'og:locale', 'ar_SA'),
    tag('property', 'og:site_name', share.siteName),
    tag('property', 'og:title', share.title),
    tag('property', 'og:description', share.description),
    tag('property', 'og:url', origin + '/'),
    tag('property', 'og:image', origin + shareImage),
    tag('property', 'og:image:type', 'image/jpeg'),
    tag('property', 'og:image:width', 1200),
    tag('property', 'og:image:height', 630),
    tag('property', 'og:image:alt', share.imageAlt),
    tag('name', 'twitter:card', 'summary_large_image'),
  ].join('\n');
}

app.get('/', (req, res, next) => {
  fs.readFile(path.join(ROOT, 'index.html'), 'utf8', (err, html) => {
    if (err) return next(err);
    // Right after the charset: previews only read the start of the page, and the design
    // embeds its images in the <style> that follows.
    res.type('html').send(html.replace(/<meta charset=[^>]*>/i, (m) => `${m}\n${shareTags(req)}`));
  });
});
app.get('/index.html', (req, res) => res.redirect(301, '/'));
app.get(['/thanks', '/thanks.html'], page('thanks.html'));
app.get('/music.mp3', page('music.mp3'));
app.use('/assets', express.static(path.join(ROOT, 'assets'), { maxAge: '7d' }));
app.get('/healthz', (req, res) => res.send('ok'));

// ---------- public RSVP endpoint ----------
const rsvpLimited = limiter(20, 10 * 60 * 1000);
app.post('/api/rsvp', express.json({ limit: '10kb' }), (req, res) => {
  try {
    if (rsvpLimited(req.ip)) return res.status(429).json({ error: 'too_many' });
    const b = req.body || {};
    const name = String(b.name || '').trim().slice(0, 80);
    if (!name) return res.status(400).json({ error: 'name_required' });
    const attending = b.attending === true;
    const guests = attending ? Math.min(10, Math.max(1, parseInt(b.guests, 10) || 1)) : 0;
    const note = String(b.note || '').trim().slice(0, 300);
    q.insert.run(name, attending ? 1 : 0, guests, note);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'server' });
  }
});

// ---------- admin session ----------
const sign = (data) => crypto.createHmac('sha256', SESSION_KEY).update(data).digest('base64url');
const safeEqual = (a, b) => crypto.timingSafeEqual(sha256(a), sha256(b));

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

function isLoggedIn(req) {
  if (!ADMIN_PASSWORD) return false;
  const [exp, sig] = readCookie(req, COOKIE).split('.');
  if (!exp || !sig || !(Number(exp) > Date.now())) return false;
  return safeEqual(sig, sign('admin.' + exp));
}

function setSession(req, res) {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  res.cookie(COOKIE, exp + '.' + sign('admin.' + exp), {
    httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/', expires: new Date(exp),
  });
}

function noStore(req, res, next) {
  res.set({ 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
  next();
}

function requireAdmin(req, res, next) {
  if (isLoggedIn(req)) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'unauthorized' });
  res.redirect(303, '/admin/login');
}

// ---------- admin pages ----------
app.use(['/admin', '/api/admin'], noStore);

app.get('/admin/login', (req, res) => {
  if (isLoggedIn(req)) return res.redirect(303, '/admin');
  res.sendFile(path.join(ROOT, 'private', 'login.html'));
});

const loginLimited = limiter(10, 15 * 60 * 1000);
app.post('/admin/login', express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
  if (!ADMIN_PASSWORD) return res.redirect(303, '/admin/login?e=config');
  if (loginLimited(req.ip)) return res.redirect(303, '/admin/login?e=wait');
  const user = String(req.body.username || '').trim();
  const pass = String(req.body.password || '');
  // Evaluate both comparisons so timing does not reveal which one failed.
  const ok = [safeEqual(user, ADMIN_USER), safeEqual(pass, ADMIN_PASSWORD)].every(Boolean);
  if (!ok) return res.redirect(303, '/admin/login?e=bad');
  setSession(req, res);
  res.redirect(303, '/admin');
});

app.post('/admin/logout', (req, res) => {
  res.clearCookie(COOKIE, { path: '/' });
  res.redirect(303, '/admin/login?e=out');
});

app.get('/admin', requireAdmin, (req, res) => res.sendFile(path.join(ROOT, 'private', 'admin.html')));

app.get('/api/admin/rsvps', requireAdmin, (req, res) => {
  res.json({ stats: q.stats.get(), rows: q.all.all().map((r) => ({ ...r, attending: r.attending === 1 })) });
});

app.delete('/api/admin/rsvps/:id', requireAdmin, (req, res) => {
  const info = q.del.run(parseInt(req.params.id, 10));
  res.json({ ok: info.changes > 0 });
});

app.get('/admin/export.csv', requireAdmin, (req, res) => {
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // keep spreadsheet apps from running formulas
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const lines = [['الاسم الكامل', 'الحضور', 'عدد الحضور', 'الرسالة', 'التاريخ'].map(esc).join(',')];
  for (const r of q.all.all()) {
    lines.push([r.name, r.attending ? 'بكل سرور' : 'أعتذر عن الحضور', r.guests, r.note, r.created_at].map(esc).join(','));
  }
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="rsvps.csv"' });
  res.send('﻿' + lines.join('\r\n'));
});

app.use((req, res) => res.status(404).send('Not found'));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'server' : 'bad_request' });
});

if (!ADMIN_PASSWORD) console.warn('ADMIN_PASSWORD is not set: the /admin login is disabled until it is.');
const server = app.listen(PORT, () => console.log(`Listening on ${PORT} · database ${DB_PATH}`));
const shutdown = () => server.close(() => { db.close(); process.exit(0); });
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
