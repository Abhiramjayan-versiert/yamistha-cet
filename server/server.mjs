/*
 * YAMISHTA 2027 server.
 *
 * One small program that serves the built website from dist/ and runs the
 * API for registrations, wish lanterns and the admin dashboard. Data lives
 * in a SQLite file. Uses only what ships with Node.js (22.13 or later):
 * no packages to install on the server.
 *
 *   PORT       port to listen on (default 3000)
 *   HOST       address to listen on (default 127.0.0.1)
 *   DATA_DIR   folder for the database file (default ./data)
 *   SITE_URL   public address, used for admin invite links
 *              (default https://yamishta.versiert.in)
 */

import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.mjs';
import * as auth from './auth.mjs';
import { validRegistration, validWish, cleanText } from './validate.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = resolve(process.env.DATA_DIR || join(ROOT, 'data'));
const SITE_URL = (process.env.SITE_URL || 'https://yamishta.versiert.in').replace(/\/$/, '');
const MAX_BODY = 32 * 1024;

mkdirSync(DATA_DIR, { recursive: true });
const db = openDatabase(join(DATA_DIR, 'yamishta.db'));

/* Event list and registration settings, written by the build from src/data/site.ts. */
function readJson(name, fallback) {
  try {
    return JSON.parse(readFileSync(join(DIST, name), 'utf8'));
  } catch {
    return fallback;
  }
}
const festEvents = readJson('events.json', []);
const regSettings = readJson('registration.json', { open: true, maxMembers: 4 });

/* ------------------------------------------------------------------ helpers */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
};

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': typeof body === 'object' && !Buffer.isBuffer(body) ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(data);
}

const json = (res, status, body, headers) => send(res, status, body ?? {}, headers);
const fail = (res, status, message) => json(res, status, { error: message });

function clientIp(req) {
  return String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '')
    .split(',')[0]
    .trim();
}

/* A small fixed-window limiter per address, enough to blunt scripted abuse. */
const buckets = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now > b.reset) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return false;
  }
  b.count += 1;
  return b.count > max;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k);
}, 60_000).unref();

async function readBody(req) {
  const type = String(req.headers['content-type'] || '');
  if (!type.startsWith('application/json')) throw Object.assign(new Error('Expected JSON'), { status: 415 });
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

/* Writes must come from this site: blocks other sites posting with an admin's cookie. */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    return o.host === host || origin === SITE_URL;
  } catch {
    return false;
  }
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  const bytes = auth.randomBytes(6);
  return 'YM-' + Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/* ------------------------------------------------------------------ API */

const routes = [];
const route = (method, pattern, handler, opts = {}) => routes.push({ method, pattern, handler, ...opts });

/* ---- public ---- */

route('POST', /^\/api\/registrations$/, async (req, res) => {
  if (!regSettings.open) return fail(res, 403, 'Registration is closed.');
  if (limited('reg:' + clientIp(req), 8, 10 * 60_000)) return fail(res, 429, 'Too many registrations from this connection. Please try again later.');
  const body = await readBody(req);
  if (body.website) return json(res, 201, { code: newCode() }); // filled only by automated form fillers
  const reg = validRegistration(body, festEvents, regSettings.maxMembers);
  if (!reg) return fail(res, 400, 'Some details were not accepted. Please check the form and try again.');
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    try {
      db.insertRegistration({ ...reg, code });
      return json(res, 201, { code });
    } catch (err) {
      if (!String(err.message).includes('UNIQUE')) throw err;
    }
  }
  return fail(res, 500, 'The registration could not be saved just now.');
});

route('POST', /^\/api\/registrations\/status$/, async (req, res) => {
  if (limited('status:' + clientIp(req), 30, 10 * 60_000)) return fail(res, 429, 'Too many checks. Please wait a few minutes.');
  const body = await readBody(req);
  const code = cleanText(body.code, 12).toUpperCase();
  const email = cleanText(body.email, 200).toLowerCase();
  const row = code && email ? db.registrationStatus(code, email) : null;
  if (!row) return fail(res, 404, 'Not found');
  return json(res, 200, { teamName: row.team_name, status: row.status });
});

route('GET', /^\/api\/wishes$/, async (_req, res) => {
  json(res, 200, { wishes: db.approvedWishes(40) });
});

route('POST', /^\/api\/wishes$/, async (req, res) => {
  if (limited('wish:' + clientIp(req), 10, 10 * 60_000)) return fail(res, 429, 'Too many lanterns from this connection. Please try again later.');
  const body = await readBody(req);
  const text = validWish(body.text);
  if (!text) return fail(res, 400, 'A wish must be 1 to 80 characters.');
  db.insertWish(text);
  json(res, 201, { ok: true });
});

/* ---- admin: session ---- */

route('POST', /^\/api\/admin\/login$/, async (req, res) => {
  const ip = clientIp(req);
  if (limited('login:' + ip, 10, 15 * 60_000)) return fail(res, 429, 'Too many attempts. Please wait a few minutes.');
  const body = await readBody(req);
  const email = cleanText(body.email, 200).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  const admin = email ? db.admin(email) : null;
  const ok = await auth.verifyPassword(password, admin?.password_hash);
  if (!admin || !ok) return fail(res, 401, 'That email and password do not match an admin account.');
  const token = db.createSession(email);
  json(res, 200, { email }, { 'Set-Cookie': auth.sessionCookie(token, req) });
});

route('POST', /^\/api\/admin\/logout$/, async (req, res) => {
  const token = auth.readSessionCookie(req);
  if (token) db.deleteSession(token);
  json(res, 200, { ok: true }, { 'Set-Cookie': auth.clearCookie(req) });
});

route('GET', /^\/api\/admin\/me$/, async (req, res, me) => json(res, 200, { email: me }), { admin: true });

/* An invite link lets a new admin choose their own password. */
route('POST', /^\/api\/admin\/invite\/accept$/, async (req, res) => {
  if (limited('invite:' + clientIp(req), 10, 15 * 60_000)) return fail(res, 429, 'Too many attempts. Please wait a few minutes.');
  const body = await readBody(req);
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 10 || password.length > 200) return fail(res, 400, 'Choose a password of at least 10 characters.');
  const email = db.adminForInvite(String(body.token || ''));
  if (!email) return fail(res, 400, 'This invite link has expired or was already used. Ask an admin for a new one.');
  db.setPassword(email, await auth.hashPassword(password));
  const token = db.createSession(email);
  json(res, 200, { email }, { 'Set-Cookie': auth.sessionCookie(token, req) });
});

/* ---- admin: data ---- */

route('GET', /^\/api\/admin\/registrations$/, async (_req, res) => json(res, 200, { registrations: db.allRegistrations() }), { admin: true });

route('PATCH', /^\/api\/admin\/registrations\/(YM-[A-HJ-NP-Z2-9]{6})$/, async (req, res, _me, [code]) => {
  const body = await readBody(req);
  const patch = {};
  if (body.status !== undefined) {
    if (!['pending', 'verified', 'rejected'].includes(body.status)) return fail(res, 400, 'Unknown status.');
    patch.status = body.status;
  }
  if (body.adminNote !== undefined) {
    if (typeof body.adminNote !== 'string' || body.adminNote.length > 500) return fail(res, 400, 'Note is too long.');
    patch.adminNote = body.adminNote;
  }
  if (!db.updateRegistration(code, patch)) return fail(res, 404, 'Registration not found.');
  json(res, 200, { ok: true });
}, { admin: true });

route('DELETE', /^\/api\/admin\/registrations\/(YM-[A-HJ-NP-Z2-9]{6})$/, async (_req, res, _me, [code]) => {
  if (!db.deleteRegistration(code)) return fail(res, 404, 'Registration not found.');
  json(res, 200, { ok: true });
}, { admin: true });

route('GET', /^\/api\/admin\/wishes$/, async (_req, res) => json(res, 200, { wishes: db.allWishes() }), { admin: true });

route('PATCH', /^\/api\/admin\/wishes\/(\d+)$/, async (req, res, _me, [id]) => {
  const body = await readBody(req);
  if (typeof body.approved !== 'boolean') return fail(res, 400, 'approved must be true or false.');
  if (!db.setWishApproved(Number(id), body.approved)) return fail(res, 404, 'Wish not found.');
  json(res, 200, { ok: true });
}, { admin: true });

route('DELETE', /^\/api\/admin\/wishes\/(\d+)$/, async (_req, res, _me, [id]) => {
  if (!db.deleteWish(Number(id))) return fail(res, 404, 'Wish not found.');
  json(res, 200, { ok: true });
}, { admin: true });

route('GET', /^\/api\/admin\/admins$/, async (_req, res) => json(res, 200, { admins: db.allAdmins() }), { admin: true });

route('POST', /^\/api\/admin\/admins$/, async (req, res) => {
  const body = await readBody(req);
  const email = cleanText(body.email, 200).toLowerCase();
  if (!/^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/.test(email)) return fail(res, 400, 'Enter a valid email address.');
  const token = db.inviteAdmin(email);
  json(res, 201, { email, inviteUrl: `${SITE_URL}/admin?invite=${token}` });
}, { admin: true });

route('DELETE', /^\/api\/admin\/admins\/([^/]+)$/, async (_req, res, me, [email]) => {
  const target = decodeURIComponent(email).toLowerCase();
  if (target === me) return fail(res, 400, 'You cannot remove yourself.');
  if (!db.removeAdmin(target)) return fail(res, 404, 'Admin not found.');
  json(res, 200, { ok: true });
}, { admin: true });

async function handleApi(req, res, path) {
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = path.match(r.pattern);
    if (!m) continue;
    if (method !== 'GET' && !sameOrigin(req)) return fail(res, 403, 'Cross-site request refused.');
    let me = null;
    if (r.admin) {
      me = db.sessionAdmin(auth.readSessionCookie(req));
      if (!me) return fail(res, 401, 'Please sign in.');
    }
    return r.handler(req, res, me, m.slice(1));
  }
  return fail(res, 404, 'Not found');
}

/* ------------------------------------------------------------------ static site */

function fileFor(path) {
  let decoded;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  const full = normalize(join(DIST, decoded));
  if (full !== DIST && !full.startsWith(DIST + sep)) return null;
  const candidates = [full, join(full, 'index.html')];
  for (const c of candidates) {
    try {
      if (statSync(c).isFile()) return c;
    } catch {
      /* try the next one */
    }
  }
  return null;
}

function serveFile(req, res, file, status = 200) {
  const ext = extname(file).toLowerCase();
  const stat = statSync(file);
  const immutable = file.startsWith(join(DIST, 'assets') + sep);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : ext === '.html' ? 'no-cache' : 'public, max-age=86400',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).pipe(res);
}

function handleStatic(req, res, path) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  const file = fileFor(path);
  if (file) return serveFile(req, res, file);
  // Anything that is not a file, such as /admin, is the app itself.
  const index = join(DIST, 'index.html');
  if (!existsSync(index)) return send(res, 503, 'The site has not been built yet. Run npm run build.');
  return serveFile(req, res, index, /\.[a-z0-9]{2,5}$/i.test(path) ? 404 : 200);
}

/* ------------------------------------------------------------------ server */

const server = createServer(async (req, res) => {
  const path = new URL(req.url || '/', 'http://local').pathname;
  try {
    if (path.startsWith('/api/')) await handleApi(req, res, path);
    else handleStatic(req, res, path);
  } catch (err) {
    if (res.headersSent) return res.destroy();
    if (err && err.status) return fail(res, err.status, err.message);
    console.error(err);
    fail(res, 500, 'Something went wrong on the server.');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`YAMISHTA server on http://${HOST}:${PORT}  (data: ${DATA_DIR})`);
  if (db.adminCount() === 0) {
    console.log('No admins yet. Create the first one with: npm run admin:invite -- you@example.com');
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
