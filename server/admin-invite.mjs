/*
 * Creates an admin invite link. Run on the server:
 *   npm run admin:invite -- someone@example.com
 * The person opens the link and chooses their own password.
 * Running it again for the same email gives a fresh link (and is how a
 * forgotten password is reset).
 */
import { join, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DATA_DIR = resolve(process.env.DATA_DIR || join(ROOT, 'data'));
const SITE_URL = (process.env.SITE_URL || 'https://yamishta.versiert.in').replace(/\/$/, '');

const email = String(process.argv[2] || '').trim().toLowerCase();
if (!/^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/.test(email)) {
  console.error('Usage: npm run admin:invite -- someone@example.com');
  process.exit(1);
}
mkdirSync(DATA_DIR, { recursive: true });
const db = openDatabase(join(DATA_DIR, 'yamishta.db'));
const token = db.inviteAdmin(email);
db.close();
console.log(`Invite for ${email} (valid for 7 days, works once):`);
console.log(`${SITE_URL}/admin?invite=${token}`);
