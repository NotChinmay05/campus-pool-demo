import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, setSession, type LoginResponse } from '../lib/api';
import { Button, Card, ErrorBox, Input } from '../components/ui';

export function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('admin@college.edu');
  const [password, setPassword] = useState('CampusPool@123');
  const [mfa, setMfa] = useState<{ challengeId: string; devCode?: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function login(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api<LoginResponse>('/admin/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      if (result.mfa_required && result.challenge_id) {
        setMfa({ challengeId: result.challenge_id, devCode: result.dev_code });
        return;
      }
      if (!result.access_token || !result.admin) throw new Error('Login response was incomplete');
      setSession(result.access_token, result.admin);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function verifyMfa(event: FormEvent) {
    event.preventDefault();
    if (!mfa) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<LoginResponse>('/admin/auth/mfa', {
        method: 'POST',
        body: { challenge_id: mfa.challengeId, code },
      });
      if (!result.access_token || !result.admin) throw new Error('MFA response was incomplete');
      setSession(result.access_token, result.admin);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-900 via-brand-900 to-slate-800 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-lg font-bold text-white ring-1 ring-white/20">
            CP
          </div>
          <h1 className="mt-3 text-xl font-semibold text-white">Campus Pool Admin</h1>
          <p className="mt-1 text-sm text-slate-300">Verification, live operations &amp; safety</p>
        </div>
        <Card className="p-6">
          {!mfa ? (
            <form className="space-y-4" onSubmit={login}>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Email</label>
                <Input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required autoComplete="username" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Password</label>
                <Input
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  type="password"
                  required
                  autoComplete="current-password"
                />
              </div>
              {error ? <ErrorBox error={error} /> : null}
              <Button className="w-full" disabled={busy}>
                {busy ? 'Signing in…' : 'Sign in'}
              </Button>
              <p className="text-center text-[11px] text-slate-400">
                Seeded demo: admin@college.edu / CampusPool@123
              </p>
            </form>
          ) : (
            <form className="space-y-4" onSubmit={verifyMfa}>
              <p className="text-sm text-slate-600">Enter the one-time code sent to {email}.</p>
              {mfa.devCode && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
                  Development code: <span className="font-mono font-semibold">{mfa.devCode}</span>
                </p>
              )}
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                placeholder="6-digit code"
                required
              />
              {error ? <ErrorBox error={error} /> : null}
              <Button className="w-full" disabled={busy}>
                {busy ? 'Verifying…' : 'Verify code'}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
