import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { events as festEvents, site } from '../data/site';
import { Crescent } from '../components/Ornaments';
import {
  acceptInvite,
  addAdmin as addAdminRequest,
  currentAdmin,
  deleteRegistration,
  deleteWish,
  download,
  errorCode,
  loadAdmins,
  loadRegistrations,
  loadWishes,
  removeAdmin as removeAdminRequest,
  reviewRegistration,
  setWishApproved,
  signIn,
  signOut,
  toCsv,
  type AdminRow,
  type Registration,
  type Status,
  type WishRow,
} from './client';
import './admin.css';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/* ------------------------------------------------------------------ sign in */

function SignIn({ onSignedIn }: { onSignedIn: (email: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote('');
    try {
      onSignedIn(await signIn(email.trim().toLowerCase(), password));
    } catch (err) {
      setNote(errorCode(err) === 'network' ? 'The server could not be reached.' : (err as Error).message);
    }
    setBusy(false);
  };

  return (
    <form className="adm-card adm-signin" onSubmit={submit}>
      <Crescent className="adm-signin__moon" />
      <h1>{site.name} Admin</h1>
      <p>Sign in with your committee account. New admins join through an invite link from an existing admin.</p>
      <label htmlFor="adm-email">Email</label>
      <input id="adm-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
      <label htmlFor="adm-password">Password</label>
      <input id="adm-password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      <button type="submit" className="btn btn--primary" disabled={busy}>
        {busy ? 'Please wait' : 'Sign in'}
      </button>
      <p className="adm-note" role="status">
        {note}
      </p>
    </form>
  );
}

/* Opened from an invite link: the new admin chooses their password. */
function AcceptInvite({ token, onSignedIn }: { token: string; onSignedIn: (email: string) => void }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 10) return setNote('Choose a password of at least 10 characters.');
    if (password !== again) return setNote('The two passwords do not match.');
    setBusy(true);
    setNote('');
    try {
      const email = await acceptInvite(token, password);
      window.history.replaceState({}, '', '/admin');
      onSignedIn(email);
    } catch (err) {
      setNote(errorCode(err) === 'network' ? 'The server could not be reached.' : (err as Error).message);
    }
    setBusy(false);
  };

  return (
    <form className="adm-card adm-signin" onSubmit={submit}>
      <Crescent className="adm-signin__moon" />
      <h1>Welcome to {site.name} Admin</h1>
      <p>Choose a password for your committee account. You will use it with your email to sign in.</p>
      <label htmlFor="adm-new-password">New password (at least 10 characters)</label>
      <input id="adm-new-password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      <label htmlFor="adm-new-password-2">Type it again</label>
      <input id="adm-new-password-2" type="password" required value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
      <button type="submit" className="btn btn--primary" disabled={busy}>
        {busy ? 'Please wait' : 'Set password and sign in'}
      </button>
      <p className="adm-note" role="status">
        {note}
      </p>
    </form>
  );
}

/* ------------------------------------------------------------------ registrations */

function RegistrationRow({ row, onChange, onDelete }: { row: Registration; onChange: (row: Registration, patch: { status?: Status; adminNote?: string }) => Promise<string>; onDelete: (row: Registration) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(row.adminNote);
  const [busy, setBusy] = useState(false);

  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const act = async (patch: { status?: Status; adminNote?: string }) => {
    setBusy(true);
    setFeedback(null);
    const problem = await onChange(row, patch);
    setFeedback(
      problem
        ? { ok: false, text: problem }
        : { ok: true, text: patch.status ? `Saved. Marked as ${patch.status}.` : 'Note saved.' },
    );
    setBusy(false);
  };

  return (
    <li className={`adm-reg adm-reg--${row.status} ${open ? 'is-open' : ''}`}>
      <button type="button" className="adm-reg__head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="adm-reg__code">{row.code}</span>
        <span className="adm-reg__team">
          <strong>{row.teamName}</strong>
          <span>{row.college}</span>
        </span>
        <span className="adm-reg__events">{row.events.map((e) => e.name).join(', ')}</span>
        <span className="adm-reg__size">{row.members.length + 1}</span>
        <span className="adm-reg__time">{when(row.createdAt)}</span>
        <span className={`adm-status adm-status--${row.status}`}>{row.status}</span>
      </button>
      {open ? (
        <div className="adm-reg__body">
          <dl>
            <div>
              <dt>Leader</dt>
              <dd>
                {row.leaderName}
                <br />
                <a href={`mailto:${row.leaderEmail}`}>{row.leaderEmail}</a>
                <br />
                <a href={`tel:${row.leaderPhone}`}>{row.leaderPhone}</a>
              </dd>
            </div>
            <div>
              <dt>Members ({row.members.length})</dt>
              <dd>
                {row.members.length === 0
                  ? 'None'
                  : row.members.map((m, i) => (
                      <span key={i} className="adm-member">
                        {[m.name, m.email, m.phone].filter(Boolean).join(', ')}
                      </span>
                    ))}
              </dd>
            </div>
            <div>
              <dt>Payment reference</dt>
              <dd>{row.paymentReference || 'Not provided'}</dd>
            </div>
            <div>
              <dt>Accommodation</dt>
              <dd>{row.accommodation ? 'Requested' : 'Not requested'}</dd>
            </div>
            {row.message ? (
              <div className="adm-wide">
                <dt>Message</dt>
                <dd>{row.message}</dd>
              </div>
            ) : null}
          </dl>
          <div className="adm-reg__note">
            <label htmlFor={`note-${row.code}`}>Committee note (not shown to the team)</label>
            <textarea id={`note-${row.code}`} value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="adm-reg__actions">
            <button type="button" className="btn btn--primary" disabled={busy || row.status === 'verified'} onClick={() => act({ status: 'verified', adminNote: note })}>
              Verify
            </button>
            <button type="button" className="btn btn--ink" disabled={busy || row.status === 'rejected'} onClick={() => act({ status: 'rejected', adminNote: note })}>
              Reject
            </button>
            <button type="button" className="btn btn--ink" disabled={busy || row.status === 'pending'} onClick={() => act({ status: 'pending', adminNote: note })}>
              Back to pending
            </button>
            <button type="button" className="btn btn--ink" disabled={busy || note === row.adminNote} onClick={() => act({ adminNote: note })}>
              Save note
            </button>
            <button type="button" className="adm-link adm-link--danger" disabled={busy} onClick={() => onDelete(row)}>
              Delete
            </button>
          </div>
          <p className={`adm-feedback ${feedback && !feedback.ok ? 'is-error' : ''}`} role="status">
            {busy ? 'Saving' : (feedback?.text ?? '')}
          </p>
        </div>
      ) : null}
    </li>
  );
}

/* ------------------------------------------------------------------ dashboard */

type Tab = 'registrations' | 'wishes' | 'admins';

function Dashboard({ me, onSignedOut }: { me: string; onSignedOut: () => void }) {
  const [tab, setTab] = useState<Tab>('registrations');
  const [rows, setRows] = useState<Registration[]>([]);
  const [wishes, setWishes] = useState<WishRow[]>([]);
  const [admins, setAdmins] = useState<AdminRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | Status>('all');
  const [eventFilter, setEventFilter] = useState('all');
  const [newAdmin, setNewAdmin] = useState('');
  const [invite, setInvite] = useState<{ email: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setError('');
    const [r, w, a] = await Promise.allSettled([loadRegistrations(), loadWishes(), loadAdmins()]);
    if (r.status === 'fulfilled') setRows(r.value);
    if (w.status === 'fulfilled') setWishes(w.value);
    if (a.status === 'fulfilled') setAdmins(a.value);
    const failed = [r, w, a].filter((x): x is PromiseRejectedResult => x.status === 'rejected');
    if (failed.some((x) => errorCode(x.reason) === 'unauthenticated')) return onSignedOut();
    if (failed.length) setError('Some data could not be loaded. Check your connection and refresh.');
    setLoading(false);
  }, [onSignedOut]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(id);
  }, [load]);

  /* Returns an empty string on success, or a message to show beside the buttons. */
  const change = async (row: Registration, patch: { status?: Status; adminNote?: string }): Promise<string> => {
    try {
      await reviewRegistration(row, patch);
      setRows((list) => list.map((r) => (r.code === row.code ? { ...r, ...patch } : r)));
      return '';
    } catch (err) {
      if (errorCode(err) === 'unauthenticated') {
        onSignedOut();
        return 'Your session ended. Please sign in again.';
      }
      return `The change could not be saved (${(err as Error).message}).`;
    }
  };

  const remove = async (row: Registration) => {
    if (!window.confirm(`Delete the registration for ${row.teamName} (${row.code})? This cannot be undone.`)) return;
    try {
      await deleteRegistration(row);
      setRows((list) => list.filter((r) => r.code !== row.code));
    } catch {
      setError('That registration could not be deleted.');
    }
  };

  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      rows.filter(
        (r) =>
          (status === 'all' || r.status === status) &&
          (eventFilter === 'all' || r.events.some((e) => e.slug === eventFilter)) &&
          (!q || `${r.code} ${r.teamName} ${r.college} ${r.leaderName} ${r.leaderEmail} ${r.leaderPhone} ${r.paymentReference}`.toLowerCase().includes(q)),
      ),
    [rows, status, eventFilter, q],
  );

  const count = (s: Status) => rows.filter((r) => r.status === s).length;
  const people = rows.filter((r) => r.status !== 'rejected').reduce((n, r) => n + r.members.length + 1, 0);
  const perEvent = festEvents.map((e) => ({
    ...e,
    teams: rows.filter((r) => r.status !== 'rejected' && r.events.some((x) => x.slug === e.slug)).length,
  }));
  const busiest = Math.max(1, ...perEvent.map((e) => e.teams));
  const pendingWishes = wishes.filter((w) => !w.approved);

  const moderate = async (w: WishRow, approved: boolean) => {
    try {
      await setWishApproved(w.id, approved);
      setWishes((list) => list.map((x) => (x.id === w.id ? { ...x, approved } : x)));
    } catch {
      setError('That wish could not be updated.');
    }
  };
  const removeWish = async (w: WishRow) => {
    try {
      await deleteWish(w.id);
      setWishes((list) => list.filter((x) => x.id !== w.id));
    } catch {
      setError('That wish could not be removed.');
    }
  };

  const makeInvite = async (email: string) => {
    try {
      const url = await addAdminRequest(email);
      setInvite({ email, url });
      setCopied(false);
      setAdmins(await loadAdmins());
    } catch (err) {
      setError(`An invite could not be created (${(err as Error).message}).`);
    }
  };

  const addAdmin = async (e: FormEvent) => {
    e.preventDefault();
    const email = newAdmin.trim().toLowerCase();
    if (!/^[^@/\s]+@[^@/\s]+\.[^@/\s]+$/.test(email)) return setError('Enter a valid email address.');
    if (admins.some((a) => a.email === email && a.active)) return setError('That email is already an admin.');
    await makeInvite(email);
    setNewAdmin('');
  };
  const removeAdmin = async (a: AdminRow) => {
    if (!window.confirm(`Remove ${a.email} from the admin list?`)) return;
    try {
      await removeAdminRequest(a.email);
      setAdmins((list) => list.filter((x) => x.email !== a.email));
    } catch {
      setError('That admin could not be removed.');
    }
  };

  return (
    <>
      <header className="adm-top">
        <a className="adm-brand" href="/">
          <Crescent className="adm-brand__moon" />
          <span>{site.name}</span>
          <em>Admin</em>
        </a>
        <span className="adm-top__user">{me}</span>
        <button type="button" className="btn btn--ghost" onClick={() => void load()}>
          Refresh
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => void signOut().finally(onSignedOut)}>
          Sign out
        </button>
      </header>

      <main className="adm-main">
        {error ? (
          <p className="adm-error" role="alert">
            {error}
          </p>
        ) : null}

        <section className="adm-stats" aria-label="Overview">
          {[
            { label: 'Registrations', value: rows.length },
            { label: 'Awaiting review', value: count('pending') },
            { label: 'Verified', value: count('verified') },
            { label: 'Rejected', value: count('rejected') },
            { label: 'Participants', value: people },
          ].map((s) => (
            <div className="adm-stat" key={s.label}>
              <span>{s.label}</span>
              <strong>{loading ? '·' : s.value}</strong>
            </div>
          ))}
        </section>

        <section className="adm-card adm-events" aria-label="Teams per event">
          <h2>Teams per event</h2>
          <ul>
            {perEvent.map((e) => (
              <li key={e.slug}>
                <span>{e.name}</span>
                <i>
                  <b style={{ width: `${(e.teams / busiest) * 100}%` }} />
                </i>
                <strong>{e.teams}</strong>
              </li>
            ))}
          </ul>
        </section>

        <div className="adm-tabs" role="tablist">
          {(
            [
              ['registrations', `Registrations (${rows.length})`],
              ['wishes', `Wish lanterns (${pendingWishes.length} to review)`],
              ['admins', `Admins (${admins.length})`],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>

        {tab === 'registrations' ? (
          <section className="adm-card">
            <div className="adm-tools">
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search code, team, college, leader, payment reference" aria-label="Search registrations" />
              <select value={status} onChange={(e) => setStatus(e.target.value as 'all' | Status)} aria-label="Filter by status">
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="verified">Verified</option>
                <option value="rejected">Rejected</option>
              </select>
              <select value={eventFilter} onChange={(e) => setEventFilter(e.target.value)} aria-label="Filter by event">
                <option value="all">All events</option>
                {festEvents.map((e) => (
                  <option key={e.slug} value={e.slug}>
                    {e.name}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn--ink" disabled={shown.length === 0} onClick={() => download(`yamishta-registrations-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(shown), 'text/csv;charset=utf-8')}>
                Export CSV ({shown.length})
              </button>
            </div>
            <div className="adm-reg adm-reg--legend" aria-hidden="true">
              <div className="adm-reg__head">
                <span>Code</span>
                <span>Team</span>
                <span>Events</span>
                <span>Size</span>
                <span>Submitted</span>
                <span>Status</span>
              </div>
            </div>
            {loading ? (
              <p className="adm-empty">Loading registrations.</p>
            ) : shown.length === 0 ? (
              <p className="adm-empty">{rows.length === 0 ? 'No registrations yet. They will appear here as teams sign up.' : 'No registrations match those filters.'}</p>
            ) : (
              <ul className="adm-list">
                {shown.map((r) => (
                  <RegistrationRow key={r.code} row={r} onChange={change} onDelete={remove} />
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {tab === 'wishes' ? (
          <section className="adm-card">
            <h2>Wish lanterns</h2>
            <p className="adm-muted">A wish appears on the public site only after it is approved here.</p>
            {wishes.length === 0 ? (
              <p className="adm-empty">No wishes have been sent yet.</p>
            ) : (
              <ul className="adm-wishes">
                {[...pendingWishes, ...wishes.filter((w) => w.approved)].map((w) => (
                  <li key={w.id} className={w.approved ? 'is-approved' : ''}>
                    <span className="adm-wishes__text">{w.text}</span>
                    <span className="adm-wishes__time">{when(w.createdAt)}</span>
                    <span className={`adm-status adm-status--${w.approved ? 'verified' : 'pending'}`}>{w.approved ? 'shown' : 'waiting'}</span>
                    <button type="button" className="btn btn--ink" onClick={() => moderate(w, !w.approved)}>
                      {w.approved ? 'Hide' : 'Approve'}
                    </button>
                    <button type="button" className="adm-link adm-link--danger" onClick={() => removeWish(w)}>
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {tab === 'admins' ? (
          <section className="adm-card">
            <h2>Admins</h2>
            <p className="adm-muted">
              Anyone on this list can read every registration. Adding an email creates a one-time invite link, valid for
              seven days. Send it to that person yourself; they open it and choose their password. To reset a forgotten
              password, create a new link for the same email.
            </p>
            <ul className="adm-admins">
              {admins.map((a) => (
                <li key={a.email}>
                  <span>
                    {a.email}
                    {!a.active ? <em className="adm-pending"> Invite not used yet</em> : null}
                  </span>
                  {a.email === me ? (
                    <em>You</em>
                  ) : (
                    <span className="adm-admins__actions">
                      <button type="button" className="adm-link" onClick={() => void makeInvite(a.email)}>
                        New invite link
                      </button>
                      <button type="button" className="adm-link adm-link--danger" onClick={() => removeAdmin(a)}>
                        Remove
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {invite ? (
              <div className="adm-invite" role="status">
                <p>
                  Invite link for <strong>{invite.email}</strong>. Send it to them privately; it works once and expires in seven days.
                </p>
                <input readOnly value={invite.url} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} />
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(invite.url);
                      setCopied(true);
                    } catch {
                      setCopied(false);
                    }
                  }}
                >
                  {copied ? 'Copied' : 'Copy link'}
                </button>
              </div>
            ) : null}
            <form className="adm-tools" onSubmit={addAdmin}>
              <input type="email" value={newAdmin} onChange={(e) => setNewAdmin(e.target.value)} placeholder="committee.member@example.com" aria-label="Email of the new admin" />
              <button type="submit" className="btn btn--primary">
                Create invite
              </button>
            </form>
          </section>
        ) : null}
      </main>
    </>
  );
}

/* ------------------------------------------------------------------ shell */

export default function Admin() {
  const [me, setMe] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [offline, setOffline] = useState(false);
  const invite = new URLSearchParams(window.location.search).get('invite');

  useEffect(() => {
    document.title = `Admin | ${site.name} ${site.year}`;
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex, nofollow';
    document.head.appendChild(robots);
    currentAdmin()
      .then(setMe)
      .catch(() => setOffline(true))
      .finally(() => setChecked(true));
    return () => robots.remove();
  }, []);

  const signedOut = useCallback(() => setMe(null), []);

  let body;
  if (!checked) {
    body = <p className="adm-wait">Opening the dashboard.</p>;
  } else if (offline && !me) {
    body = (
      <div className="adm-card adm-signin">
        <h1>{site.name} Admin</h1>
        <p>The fest server could not be reached. Check that it is running, then refresh this page.</p>
      </div>
    );
  } else if (invite && !me) {
    body = <AcceptInvite token={invite} onSignedIn={setMe} />;
  } else if (!me) {
    body = <SignIn onSignedIn={setMe} />;
  } else {
    body = <Dashboard me={me} onSignedOut={signedOut} />;
  }

  return <div className="adm">{body}</div>;
}
