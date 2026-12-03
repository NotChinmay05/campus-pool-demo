import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  adminLoginResponseSchema,
  adminUserListResponseSchema,
  apiErrorSchema,
  type AdminLoginResponse,
  type Profile,
} from '@campus-pool/shared';

const TOKEN_KEY = 'campus-pool.admin.session';

interface AdminSession {
  token: string;
  admin: Profile;
}

interface Health {
  status: 'ok' | 'degraded';
  checks: { api: 'ok'; database: 'ok' | 'down'; routing: 'ok' | 'down' };
  timestamp: string;
}

type LoadState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; users: Profile[] }
  | { kind: 'error'; message: string };

function readStoredSession(): AdminSession | null {
  try {
    const raw = window.localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AdminSession>;
    if (typeof parsed.token !== 'string' || !parsed.admin) return null;
    return { token: parsed.token, admin: parsed.admin };
  } catch {
    return null;
  }
}

async function readError(response: Response): Promise<string> {
  try {
    const parsed = apiErrorSchema.safeParse(await response.json());
    if (parsed.success) return parsed.data.error.message;
  } catch {
    // ignore non-JSON bodies
  }
  return `Request failed with HTTP ${response.status}`;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString();
}

function LoginPanel({ onSignedIn }: { onSignedIn: (session: AdminLoginResponse) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/v1/admin/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!response.ok) throw new Error(await readError(response));
      onSignedIn(adminLoginResponseSchema.parse(await response.json()));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <section className="login__intro">
        <p className="eyebrow">Operations console</p>
        <h1>Sign in to review students</h1>
        <p className="lede">
          This console uses the seeded administrator account from <code>.env</code>. Student access
          tokens cannot open these pages.
        </p>
      </section>

      <form className="panel login__form" onSubmit={(event) => void submit(event)}>
        <div className="panel__head">
          <h2>Administrator login</h2>
        </div>

        <label className="field">
          <span>Email</span>
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="admin@your-college.edu"
          />
        </label>

        <label className="field">
          <span>Password</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="From ADMIN_SEED_PASSWORD"
          />
        </label>

        {error ? <p className="message message--error">{error}</p> : null}

        <button className="button button--primary" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>

        <p className="footnote">
          Admin tokens last 8 hours and are kept in this browser only. They are never written to the
          repository.
        </p>
      </form>
    </div>
  );
}

function ServiceHealth() {
  const [health, setHealth] = useState<Health | null>(null);
  const [unreachable, setUnreachable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      try {
        const response = await fetch('/health', { headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error('health failed');
        const body = (await response.json()) as Health;
        if (!cancelled) {
          setHealth(body);
          setUnreachable(false);
        }
      } catch {
        if (!cancelled) setUnreachable(true);
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  if (unreachable) return <span className="health health--down">API unreachable</span>;
  if (!health) return <span className="health">Checking services…</span>;
  return (
    <span className={`health health--${health.status}`}>
      API {health.checks.api === 'ok' ? 'ok' : 'down'} · DB {health.checks.database} · Routing{' '}
      {health.checks.routing}
    </span>
  );
}

export function App() {
  const [session, setSession] = useState<AdminSession | null>(null);
  const [checking, setChecking] = useState(true);
  const [state, setState] = useState<LoadState>({ kind: 'idle' });
  const [query, setQuery] = useState('');

  const loadUsers = useCallback(async (token: string) => {
    setState({ kind: 'loading' });
    try {
      const response = await fetch('/v1/admin/users', {
        headers: { accept: 'application/json', authorization: `Bearer ${token}` },
      });
      if (response.status === 401 || response.status === 403) {
        window.localStorage.removeItem(TOKEN_KEY);
        setSession(null);
        setState({ kind: 'idle' });
        return;
      }
      if (!response.ok) throw new Error(await readError(response));
      const body = adminUserListResponseSchema.parse(await response.json());
      setState({ kind: 'ready', users: body.users });
    } catch (caught) {
      setState({
        kind: 'error',
        message: caught instanceof Error ? caught.message : 'Could not load users.',
      });
    }
  }, []);

  useEffect(() => {
    const stored = readStoredSession();
    if (!stored) {
      setChecking(false);
      return;
    }
    setSession(stored);
    void loadUsers(stored.token).finally(() => setChecking(false));
  }, [loadUsers]);

  const signIn = (login: AdminLoginResponse): void => {
    const next: AdminSession = { token: login.accessToken, admin: login.admin };
    window.localStorage.setItem(TOKEN_KEY, JSON.stringify(next));
    setSession(next);
    void loadUsers(login.accessToken);
  };

  const signOut = (): void => {
    window.localStorage.removeItem(TOKEN_KEY);
    setSession(null);
    setState({ kind: 'idle' });
    setQuery('');
  };

  const filtered = useMemo(() => {
    if (state.kind !== 'ready') return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return state.users;
    return state.users.filter((user) =>
      [user.name, user.email, user.phone, user.department]
        .filter(Boolean)
        .some((value) => value?.toLowerCase().includes(needle)),
    );
  }, [state, query]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand__mark" aria-hidden="true">
            CP
          </span>
          <div>
            <p className="brand__name">Campus Pool</p>
            <p className="brand__sub">Admin console</p>
          </div>
        </div>
        {session ? (
          <div className="topbar__right">
            <ServiceHealth />
            <span className="pill">{session.admin.email}</span>
            <button className="button" type="button" onClick={signOut}>
              Sign out
            </button>
          </div>
        ) : (
          <span className="pill">Operations</span>
        )}
      </header>

      <main className="main">
        {checking ? (
          <section className="panel">
            <p className="message">Restoring your admin session…</p>
          </section>
        ) : session ? (
          <>
            <section className="intro">
              <p className="eyebrow">Users</p>
              <h1>Verified college identities</h1>
              <p className="lede">
                Read-only view of users created through the college-email OTP flow, including demo
                accounts. Passwords and refresh tokens are never returned by the API.
              </p>
            </section>

            <section className="panel">
              <div className="panel__head">
                <h2>
                  Users
                  {state.kind === 'ready' ? <span className="count"> {state.users.length}</span> : null}
                </h2>
                <div className="panel__actions">
                  <input
                    className="search"
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search name, email, phone or department"
                    aria-label="Search users"
                  />
                  <button
                    className="button"
                    type="button"
                    onClick={() => void loadUsers(session.token)}
                    disabled={state.kind === 'loading'}
                  >
                    {state.kind === 'loading' ? 'Refreshing…' : 'Refresh'}
                  </button>
                </div>
              </div>

              {state.kind === 'loading' ? <p className="message">Loading users…</p> : null}

              {state.kind === 'error' ? (
                <div className="message message--error">
                  <strong>Could not load users.</strong> {state.message}
                </div>
              ) : null}

              {state.kind === 'ready' && state.users.length === 0 ? (
                <p className="message">
                  No users yet. Run <code>npm run db:seed</code> and sign up through the mobile app.
                </p>
              ) : null}

              {state.kind === 'ready' && state.users.length > 0 && filtered.length === 0 ? (
                <p className="message">No user matches “{query}”.</p>
              ) : null}

              {state.kind === 'ready' && filtered.length > 0 ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>User</th>
                        <th>Email</th>
                        <th>Phone</th>
                        <th>Department</th>
                        <th>Verification</th>
                        <th>Status</th>
                        <th>Joined</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((user) => (
                        <tr key={user.id}>
                          <td>
                            <span className="user-name">{user.name ?? '—'}</span>
                            {user.isAdmin ? <span className="tag tag--admin">admin</span> : null}
                            {user.isDemo ? <span className="tag">demo</span> : null}
                          </td>
                          <td>{user.email}</td>
                          <td>{user.phone ?? '—'}</td>
                          <td>{user.department ?? '—'}</td>
                          <td>
                            <span className={`tag ${user.emailVerified ? 'tag--ok' : 'tag--warn'}`}>
                              email {user.emailVerified ? 'verified' : 'pending'}
                            </span>
                            <span className={`tag ${user.phoneVerified ? 'tag--ok' : 'tag--warn'}`}>
                              phone {user.phoneVerified ? 'verified' : 'pending'}
                            </span>
                          </td>
                          <td>{user.status.toLowerCase()}</td>
                          <td>{formatDate(user.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </section>
          </>
        ) : (
          <LoginPanel onSignedIn={signIn} />
        )}
      </main>
    </div>
  );
}
