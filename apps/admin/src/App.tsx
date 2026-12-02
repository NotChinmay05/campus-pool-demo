import { useCallback, useEffect, useState } from 'react';

interface Health {
  status: 'ok' | 'degraded';
  checks: {
    api: 'ok';
    database: 'ok' | 'down';
    routing: 'ok' | 'down';
  };
  timestamp: string;
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; health: Health }
  | { kind: 'error'; message: string };

function StatusCard({ label, state }: { label: string; state: 'ok' | 'down' }) {
  return (
    <article className={`status-card status-card--${state}`}>
      <span className="status-card__dot" aria-hidden="true" />
      <div>
        <p className="status-card__label">{label}</p>
        <p className="status-card__value">{state === 'ok' ? 'Connected' : 'Unavailable'}</p>
      </div>
    </article>
  );
}

export function App() {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch('/health', { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(`Health endpoint returned HTTP ${response.status}`);
      const health = (await response.json()) as Health;
      setState({ kind: 'ready', health });
    } catch (error) {
      setState({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Could not reach the API',
      });
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(timer);
  }, [load]);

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
        <span className="pill">Operations</span>
      </header>

      <main className="main">
        <section className="intro">
          <p className="eyebrow">System status</p>
          <h1>Everything the engine depends on, in one place</h1>
          <p className="lede">
            This shell reports the live health of the API, PostgreSQL/PostGIS and the OSRM routing
            engine. Sign-in and the operational tools are added with their phases.
          </p>
        </section>

        <section className="panel" aria-live="polite">
          <div className="panel__head">
            <h2>Live checks</h2>
            <button className="button" onClick={() => void load()} disabled={refreshing}>
              {refreshing ? 'Checking…' : 'Refresh now'}
            </button>
          </div>

          {state.kind === 'loading' && <p className="message">Checking the services…</p>}

          {state.kind === 'error' && (
            <div className="message message--error">
              <strong>API unreachable.</strong> {state.message}
              <br />
              Start it with <code>npm run dev:api</code> and confirm the port.
            </div>
          )}

          {state.kind === 'ready' && (
            <>
              <div className="overall">
                <span
                  className={`overall__dot overall__dot--${state.health.status}`}
                  aria-hidden="true"
                />
                <div>
                  <p className="overall__title">
                    {state.health.status === 'ok' ? 'All systems operational' : 'Degraded service'}
                  </p>
                  <p className="overall__time">
                    Checked {new Date(state.health.timestamp).toLocaleString()} · refreshes every 10
                    seconds
                  </p>
                </div>
              </div>

              <div className="status-grid">
                <StatusCard label="API" state={state.health.checks.api} />
                <StatusCard label="Database (PostGIS)" state={state.health.checks.database} />
                <StatusCard label="Routing engine (OSRM)" state={state.health.checks.routing} />
              </div>

              {state.health.checks.routing === 'down' && (
                <p className="hint">
                  Routing is down. Check <code>docker compose ps</code> and run{' '}
                  <code>npm run routing:prepare</code> if the extract is missing.
                </p>
              )}
            </>
          )}
        </section>

        <p className="footnote">
          Vehicle verification, user control and the live ride map appear here as each phase is
          built. No placeholder actions are shown before they work.
        </p>
      </main>
    </div>
  );
}
