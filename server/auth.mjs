/* Passwords, session cookies and tokens. Uses only node:crypto. */

import { createHash, randomBytes as rb, scrypt, timingSafeEqual } from 'node:crypto';

export const randomBytes = (n) => rb(n);
export const newToken = () => rb(32).toString('base64url');
export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;

const derive = (password, salt) =>
  new Promise((ok, no) =>
    scrypt(password, salt, KEYLEN, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? no(err) : ok(key))),
  );

export async function hashPassword(password) {
  const salt = rb(16);
  const key = await derive(password, salt);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

/* Always does the same work, so a wrong email takes as long as a wrong password. */
const DUMMY = `scrypt$${N}$${R}$${P}$${rb(16).toString('base64')}$${rb(KEYLEN).toString('base64')}`;

export async function verifyPassword(password, stored) {
  const parts = String(stored || DUMMY).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const key = await derive(String(password), Buffer.from(parts[4], 'base64'));
  const expected = Buffer.from(parts[5], 'base64');
  return Boolean(stored) && expected.length === key.length && timingSafeEqual(expected, key);
}

export const COOKIE = 'ym_admin';
export const SESSION_DAYS = 7;

function secure(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '');
  const visitor = String(req.headers['cf-visitor'] || '');
  return proto.includes('https') || visitor.includes('https') || Boolean(req.socket.encrypted);
}

export function sessionCookie(token, req) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}${secure(req) ? '; Secure' : ''}`;
}

export function clearCookie(req) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure(req) ? '; Secure' : ''}`;
}

export function readSessionCookie(req) {
  const header = String(req.headers.cookie || '');
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=') || null;
  }
  return null;
}
