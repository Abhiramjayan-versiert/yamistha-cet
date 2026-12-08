/*
 * Talks to the fest's own server (server/server.mjs), which stores
 * registrations and wishes in its database. The website and the server
 * share one address, so every call goes to /api on the same site.
 */

export const backendReady = true;

export type Member = { name: string; email: string; phone: string };

export type RegistrationInput = {
  teamName: string;
  college: string;
  leaderName: string;
  leaderEmail: string;
  leaderPhone: string;
  members: Member[];
  events: { slug: string; name: string }[];
  accommodation: boolean;
  paymentReference: string;
  message: string;
};

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; data: T }> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers: init.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON, for example when the server is unreachable */
  }
  return { status: res.status, data: data as T };
}

const TRY_AGAIN = 'The registration could not be saved just now. Please try again in a moment.';

/* Stores a registration and returns its code. Throws with a readable message on failure. */
export async function submitRegistration(input: RegistrationInput): Promise<string> {
  let result: { status: number; data: { code?: string; error?: string } | null };
  try {
    result = await api<{ code?: string; error?: string }>('/registrations', { method: 'POST', body: input });
  } catch {
    throw new Error(TRY_AGAIN);
  }
  if (result.status === 201 && result.data?.code) return result.data.code;
  if (result.status === 400 || result.status === 403 || result.status === 429) {
    throw new Error(result.data?.error ?? 'Some details were not accepted. Please check the form and try again.');
  }
  throw new Error(TRY_AGAIN);
}

export type StatusResult = { teamName: string; status: 'pending' | 'verified' | 'rejected' };

export async function checkRegistration(code: string, email: string): Promise<StatusResult | null> {
  let result: { status: number; data: (StatusResult & { error?: string }) | null };
  try {
    result = await api<StatusResult & { error?: string }>('/registrations/status', { method: 'POST', body: { code, email } });
  } catch {
    throw new Error('The status could not be checked just now. Please try again in a moment.');
  }
  if (result.status === 404) return null;
  if (result.status !== 200 || !result.data) {
    throw new Error(result.data?.error ?? 'The status could not be checked just now. Please try again in a moment.');
  }
  return { teamName: result.data.teamName, status: result.data.status };
}

export async function fetchApprovedWishes(): Promise<{ id: string; text: string }[]> {
  const { status, data } = await api<{ wishes: { id: string; text: string }[] }>('/wishes');
  if (status !== 200 || !data) throw new Error(`wishes ${status}`);
  return data.wishes;
}

export async function sendWish(text: string): Promise<boolean> {
  const { status } = await api('/wishes', { method: 'POST', body: { text } });
  return status === 201;
}
