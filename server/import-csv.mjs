/*
 * Imports registrations from a CSV exported by the admin dashboard
 * ("Export CSV"). Used once, to bring registrations across from Firebase.
 *   npm run import:csv -- path/to/yamishta-registrations.csv
 * Registrations whose code already exists are skipped, so it is safe to
 * run twice.
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DATA_DIR = resolve(process.env.DATA_DIR || join(ROOT, 'data'));
const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run import:csv -- path/to/export.csv');
  process.exit(1);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/* The export prefixed cells starting with = + - @ with an apostrophe. */
const unguard = (v) => (/^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v);

/* "13/11/2026, 7:03:12 pm" in Indian time, as written by the export. */
function parseIndianDate(v) {
  const m = String(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return new Date().toISOString();
  let h = Number(m[4]) % 12;
  if ((m[7] || '').toLowerCase() === 'pm') h += 12;
  const utc = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), h, Number(m[5]), Number(m[6] || 0)) - 330 * 60_000;
  return new Date(utc).toISOString();
}

let events = [];
try {
  events = JSON.parse(readFileSync(join(ROOT, 'dist', 'events.json'), 'utf8'));
} catch {
  console.warn('dist/events.json not found: run npm run build first so event names map to the right events.');
}
const slugFor = (name) => events.find((e) => e.name === name)?.slug ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

const rows = parseCsv(readFileSync(file, 'utf8').replace(/^﻿/, '')).filter((r) => r.length > 1);
const head = rows.shift().map((h) => h.trim().toLowerCase());
const col = (name) => head.indexOf(name);
const need = ['code', 'submitted', 'status', 'team', 'college', 'leader', 'leader email', 'leader phone', 'members', 'events', 'accommodation', 'payment reference', 'message'];
for (const n of need) if (col(n) < 0) { console.error(`Column "${n}" is missing. Is this the dashboard's CSV export?`); process.exit(1); }
const noteCol = col('committee note') >= 0 ? col('committee note') : col('admin note');

mkdirSync(DATA_DIR, { recursive: true });
const db = openDatabase(join(DATA_DIR, 'yamishta.db'));
let added = 0;
let skipped = 0;
for (const raw of rows) {
  const r = raw.map(unguard);
  const get = (n) => (col(n) >= 0 ? r[col(n)] ?? '' : '');
  const members = get('members')
    .split(';')
    .map((m) => m.trim())
    .filter(Boolean)
    .map((m) => {
      const parts = m.split(' / ').map((x) => x.trim());
      return {
        name: parts[0] || '',
        email: parts.find((x) => x.includes('@')) || '',
        phone: parts.slice(1).find((x) => /^\+?[0-9]{7,15}$/.test(x)) || '',
      };
    });
  const evs = get('events').split(';').map((e) => e.trim()).filter(Boolean).map((name) => ({ slug: slugFor(name), name }));
  const status = ['pending', 'verified', 'rejected'].includes(get('status')) ? get('status') : 'pending';
  const ok = db.importRegistration({
    code: get('code').trim().toUpperCase(),
    createdAt: parseIndianDate(get('submitted')),
    teamName: get('team'),
    college: get('college'),
    leaderName: get('leader'),
    leaderEmail: get('leader email').toLowerCase(),
    leaderPhone: get('leader phone'),
    members,
    events: evs,
    accommodation: /^y/i.test(get('accommodation')),
    paymentReference: get('payment reference'),
    message: get('message'),
    status,
    adminNote: noteCol >= 0 ? r[noteCol] ?? '' : '',
  });
  if (ok) added++;
  else skipped++;
}
db.close();
console.log(`Imported ${added} registration(s). Skipped ${skipped} already present.`);
