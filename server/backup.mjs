/*
 * Writes a consistent copy of the database to DATA_DIR/backups/.
 *   npm run backup
 * Safe to run while the server is running. Keeps the newest 30 copies.
 */
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DATA_DIR = resolve(process.env.DATA_DIR || join(ROOT, 'data'));
const dir = join(DATA_DIR, 'backups');
mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = join(dir, `yamishta-${stamp}.db`);
const db = new DatabaseSync(join(DATA_DIR, 'yamishta.db'));
db.prepare('VACUUM INTO ?').run(target);
db.close();
const old = readdirSync(dir).filter((f) => f.endsWith('.db')).sort().reverse().slice(30);
for (const f of old) rmSync(join(dir, f));
console.log('Backup written:', target);
