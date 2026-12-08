/* The fest database: one SQLite file, using Node's built-in node:sqlite. */

import { DatabaseSync } from 'node:sqlite';
import { hashToken, newToken, SESSION_DAYS } from './auth.mjs';

const INVITE_DAYS = 7;

export function openDatabase(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS registrations (
      code              TEXT PRIMARY KEY,
      created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      team_name         TEXT NOT NULL,
      college           TEXT NOT NULL,
      leader_name       TEXT NOT NULL,
      leader_email      TEXT NOT NULL,
      leader_phone      TEXT NOT NULL,
      members           TEXT NOT NULL DEFAULT '[]',
      events            TEXT NOT NULL,
      accommodation     INTEGER NOT NULL DEFAULT 0,
      payment_reference TEXT NOT NULL DEFAULT '',
      message           TEXT NOT NULL DEFAULT '',
      status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
      admin_note        TEXT NOT NULL DEFAULT '',
      reviewed_at       TEXT
    );
    CREATE INDEX IF NOT EXISTS registrations_created ON registrations (created_at DESC);

    CREATE TABLE IF NOT EXISTS wishes (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      text       TEXT NOT NULL,
      approved   INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS admins (
      email          TEXT PRIMARY KEY,
      password_hash  TEXT,
      invite_hash    TEXT,
      invite_expires TEXT,
      added_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      email      TEXT NOT NULL REFERENCES admins (email) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
  `);

  const now = () => new Date().toISOString();
  const later = (days) => new Date(Date.now() + days * 86400_000).toISOString();

  const q = {
    insertReg: db.prepare(`INSERT INTO registrations
      (code, team_name, college, leader_name, leader_email, leader_phone, members, events, accommodation, payment_reference, message)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    importReg: db.prepare(`INSERT OR IGNORE INTO registrations
      (code, created_at, team_name, college, leader_name, leader_email, leader_phone, members, events, accommodation,
       payment_reference, message, status, admin_note, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    status: db.prepare('SELECT team_name, status FROM registrations WHERE code = ? AND leader_email = ?'),
    allRegs: db.prepare('SELECT * FROM registrations ORDER BY created_at DESC LIMIT 5000'),
    delReg: db.prepare('DELETE FROM registrations WHERE code = ?'),
    insertWish: db.prepare('INSERT INTO wishes (text) VALUES (?)'),
    approvedWishes: db.prepare('SELECT id, text FROM wishes WHERE approved = 1 ORDER BY created_at DESC LIMIT ?'),
    allWishes: db.prepare('SELECT id, text, approved, created_at FROM wishes ORDER BY created_at DESC LIMIT 1000'),
    setWish: db.prepare('UPDATE wishes SET approved = ? WHERE id = ?'),
    delWish: db.prepare('DELETE FROM wishes WHERE id = ?'),
    admin: db.prepare('SELECT email, password_hash FROM admins WHERE email = ?'),
    allAdmins: db.prepare('SELECT email, added_at, password_hash IS NOT NULL AS active FROM admins ORDER BY email'),
    adminCount: db.prepare('SELECT COUNT(*) AS n FROM admins'),
    upsertInvite: db.prepare(`INSERT INTO admins (email, invite_hash, invite_expires) VALUES (?, ?, ?)
      ON CONFLICT (email) DO UPDATE SET invite_hash = excluded.invite_hash, invite_expires = excluded.invite_expires`),
    inviteLookup: db.prepare('SELECT email FROM admins WHERE invite_hash = ? AND invite_expires > ?'),
    setPassword: db.prepare('UPDATE admins SET password_hash = ?, invite_hash = NULL, invite_expires = NULL WHERE email = ?'),
    removeAdmin: db.prepare('DELETE FROM admins WHERE email = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, email, expires_at) VALUES (?, ?, ?)'),
    session: db.prepare(`SELECT s.email FROM sessions s JOIN admins a ON a.email = s.email
      WHERE s.token_hash = ? AND s.expires_at > ? AND a.password_hash IS NOT NULL`),
    delSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    delAdminSessions: db.prepare('DELETE FROM sessions WHERE email = ?'),
    purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
  };

  const regOut = (r) => ({
    code: r.code,
    createdAt: r.created_at,
    teamName: r.team_name,
    college: r.college,
    leaderName: r.leader_name,
    leaderEmail: r.leader_email,
    leaderPhone: r.leader_phone,
    members: JSON.parse(r.members),
    events: JSON.parse(r.events),
    accommodation: r.accommodation === 1,
    paymentReference: r.payment_reference,
    message: r.message,
    status: r.status,
    adminNote: r.admin_note,
    reviewedAt: r.reviewed_at,
  });

  return {
    close: () => db.close(),

    insertRegistration(r) {
      q.insertReg.run(r.code, r.teamName, r.college, r.leaderName, r.leaderEmail, r.leaderPhone,
        JSON.stringify(r.members), JSON.stringify(r.events), r.accommodation ? 1 : 0, r.paymentReference, r.message);
    },
    importRegistration(r) {
      return q.importReg.run(r.code, r.createdAt, r.teamName, r.college, r.leaderName, r.leaderEmail, r.leaderPhone,
        JSON.stringify(r.members), JSON.stringify(r.events), r.accommodation ? 1 : 0, r.paymentReference, r.message,
        r.status, r.adminNote, r.status === 'pending' ? null : now()).changes > 0;
    },
    registrationStatus: (code, email) => q.status.get(code, email) ?? null,
    allRegistrations: () => q.allRegs.all().map(regOut),
    updateRegistration(code, patch) {
      const sets = [];
      const args = [];
      if (patch.status) {
        sets.push('status = ?', 'reviewed_at = ?');
        args.push(patch.status, patch.status === 'pending' ? null : now());
      }
      if (patch.adminNote !== undefined) {
        sets.push('admin_note = ?');
        args.push(patch.adminNote);
      }
      if (sets.length === 0) return Boolean(db.prepare('SELECT 1 FROM registrations WHERE code = ?').get(code));
      return db.prepare(`UPDATE registrations SET ${sets.join(', ')} WHERE code = ?`).run(...args, code).changes > 0;
    },
    deleteRegistration: (code) => q.delReg.run(code).changes > 0,

    insertWish: (text) => q.insertWish.run(text),
    approvedWishes: (n) => q.approvedWishes.all(n).map((w) => ({ id: String(w.id), text: w.text })),
    allWishes: () => q.allWishes.all().map((w) => ({ id: w.id, text: w.text, approved: w.approved === 1, createdAt: w.created_at })),
    setWishApproved: (id, approved) => q.setWish.run(approved ? 1 : 0, id).changes > 0,
    deleteWish: (id) => q.delWish.run(id).changes > 0,

    admin: (email) => q.admin.get(email) ?? null,
    allAdmins: () => q.allAdmins.all().map((a) => ({ email: a.email, addedAt: a.added_at, active: a.active === 1 })),
    adminCount: () => q.adminCount.get().n,
    /* Adds the email to the admin list (or renews its invite) and returns a one-time invite token. */
    inviteAdmin(email) {
      const token = newToken();
      q.upsertInvite.run(email, hashToken(token), later(INVITE_DAYS));
      return token;
    },
    adminForInvite: (token) => (token ? (q.inviteLookup.get(hashToken(token), now())?.email ?? null) : null),
    setPassword(email, hash) {
      q.setPassword.run(hash, email);
      q.delAdminSessions.run(email);
    },
    removeAdmin: (email) => q.removeAdmin.run(email).changes > 0,

    createSession(email) {
      q.purgeSessions.run(now());
      const token = newToken();
      q.insertSession.run(hashToken(token), email, later(SESSION_DAYS));
      return token;
    },
    sessionAdmin: (token) => (token ? (q.session.get(hashToken(token), now())?.email ?? null) : null),
    deleteSession: (token) => q.delSession.run(hashToken(token)),
  };
}
