/*
 * The dashboard's connection to the fest server. Signing in sets a
 * private session cookie; every call below sends it automatically.
 */
import { api } from '../lib/backend';

export type Status = 'pending' | 'verified' | 'rejected';

export type Registration = {
  code: string;
  createdAt: string;
  teamName: string;
  college: string;
  leaderName: string;
  leaderEmail: string;
  leaderPhone: string;
  members: { name: string; email?: string; phone?: string }[];
  events: { slug: string; name: string }[];
  accommodation: boolean;
  paymentReference: string;
  message: string;
  status: Status;
  adminNote: string;
};

export type WishRow = { id: number; text: string; approved: boolean; createdAt: string };
export type AdminRow = { email: string; addedAt: string; active: boolean };

class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
  ) {
    super(message);
  }
}

export const errorCode = (err: unknown) => (err instanceof ApiError ? err.code : 'network');

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let result: { status: number; data: unknown };
  try {
    result = await api(path, init);
  } catch {
    throw new ApiError('The server could not be reached.', 'network');
  }
  const { status, data } = result;
  if (status >= 200 && status < 300) return data as T;
  const message = (data as { error?: string } | null)?.error ?? `Request failed (${status}).`;
  const code = status === 401 ? 'unauthenticated' : status === 403 ? 'forbidden' : status === 429 ? 'rate-limited' : status === 404 ? 'not-found' : `http-${status}`;
  throw new ApiError(message, code);
}

/* ---- session ---- */

export async function currentAdmin(): Promise<string | null> {
  try {
    return (await call<{ email: string }>('/admin/me')).email;
  } catch (err) {
    if (errorCode(err) === 'unauthenticated') return null;
    throw err;
  }
}

export const signIn = async (email: string, password: string) =>
  (await call<{ email: string }>('/admin/login', { method: 'POST', body: { email, password } })).email;

export const signOut = () => call('/admin/logout', { method: 'POST', body: {} });

export const acceptInvite = async (token: string, password: string) =>
  (await call<{ email: string }>('/admin/invite/accept', { method: 'POST', body: { token, password } })).email;

/* ---- data ---- */

export const loadRegistrations = async () => (await call<{ registrations: Registration[] }>('/admin/registrations')).registrations;

/* Returns true once saved. */
export async function reviewRegistration(row: Registration, patch: { status?: Status; adminNote?: string }): Promise<boolean> {
  await call(`/admin/registrations/${encodeURIComponent(row.code)}`, { method: 'PATCH', body: patch });
  return true;
}

export const deleteRegistration = (row: Registration) =>
  call(`/admin/registrations/${encodeURIComponent(row.code)}`, { method: 'DELETE' });

export const loadWishes = async () => (await call<{ wishes: WishRow[] }>('/admin/wishes')).wishes;
export const setWishApproved = (id: number, approved: boolean) => call(`/admin/wishes/${id}`, { method: 'PATCH', body: { approved } });
export const deleteWish = (id: number) => call(`/admin/wishes/${id}`, { method: 'DELETE' });

export const loadAdmins = async () => (await call<{ admins: AdminRow[] }>('/admin/admins')).admins;
/* Adds the email to the admin list and returns a one-time invite link to pass on. */
export const addAdmin = async (email: string) =>
  (await call<{ email: string; inviteUrl: string }>('/admin/admins', { method: 'POST', body: { email } })).inviteUrl;
export const removeAdmin = (email: string) => call(`/admin/admins/${encodeURIComponent(email)}`, { method: 'DELETE' });

const cell = (value: unknown) => {
  let text = String(value ?? '');
  /* stop spreadsheet apps from treating participant text as a formula */
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

export function toCsv(rows: Registration[]): string {
  const head = ['Code', 'Submitted', 'Status', 'Team', 'College', 'Leader', 'Leader email', 'Leader phone', 'Team size', 'Members', 'Events', 'Accommodation', 'Payment reference', 'Message', 'Committee note'];
  const lines = rows.map((r) =>
    [
      r.code,
      new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      r.status,
      r.teamName,
      r.college,
      r.leaderName,
      r.leaderEmail,
      r.leaderPhone,
      r.members.length + 1,
      r.members.map((m) => [m.name, m.email, m.phone].filter(Boolean).join(' / ')).join('; '),
      r.events.map((e) => e.name).join('; '),
      r.accommodation ? 'Yes' : 'No',
      r.paymentReference,
      r.message,
      r.adminNote,
    ]
      .map(cell)
      .join(','),
  );
  return [head.map(cell).join(','), ...lines].join('\r\n');
}

export function download(name: string, text: string, type: string) {
  const href = URL.createObjectURL(new Blob(['﻿', text], { type }));
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}
