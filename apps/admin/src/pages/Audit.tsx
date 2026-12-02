import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { AuditLogEntry } from '@campus-pool/shared';
import { api, time } from '../lib/api';
import { Badge, Button, Card, CardHeader, EmptyState, ErrorBox, Input, JsonBlock, Spinner } from '../components/ui';

function actionTone(action: string): 'red' | 'amber' | 'green' | 'blue' | 'slate' {
  if (action.startsWith('user.ban') || action.startsWith('incident.escalate')) return 'red';
  if (action.startsWith('verification.reject') || action.startsWith('incident.false_alarm')) return 'amber';
  if (action.startsWith('verification.approve') || action.startsWith('incident.resolve')) return 'green';
  if (action.startsWith('config.') || action.startsWith('refund.')) return 'blue';
  return 'slate';
}

export function AuditPage() {
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [target, setTarget] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['audit-log', action, actor, target, from, to],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '200' });
      if (action.trim()) params.set('action', action.trim());
      if (actor.trim()) params.set('actor', actor.trim());
      if (target.trim()) params.set('target', target.trim());
      if (from) params.set('from', new Date(from).toISOString());
      if (to) params.set('to', new Date(to).toISOString());
      return api<{ entries: AuditLogEntry[] }>(`/admin/audit-log?${params.toString()}`);
    },
  });

  const entries = query.data?.entries ?? [];

  const reset = () => {
    setAction('');
    setActor('');
    setTarget('');
    setFrom('');
    setTo('');
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-800">Audit log</h1>
        <p className="text-sm text-slate-500">
          Immutable record of every admin action, decision and configuration change.
        </p>
      </div>

      <Card>
        <CardHeader title="Filters" subtitle="All filters are optional and combine with AND" />
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="space-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Action contains</span>
            <Input value={action} onChange={(e) => setAction(e.target.value)} placeholder="verification.approve" />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Actor admin id</span>
            <Input value={actor} onChange={(e) => setActor(e.target.value)} placeholder="adm_…" />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Target id</span>
            <Input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="case / user / ride id" />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">From</span>
            <Input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">To</span>
            <Input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5">
          <p className="text-[11px] text-slate-400">
            {query.isFetching ? 'Refreshing…' : `${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`}
          </p>
          <Button variant="secondary" size="sm" onClick={reset}>
            Reset filters
          </Button>
        </div>
      </Card>

      {query.error ? <ErrorBox error={query.error} /> : null}

      <Card className="overflow-hidden">
        <CardHeader title="Entries" subtitle="Newest first · expand a row for before/after state" />
        {query.isLoading ? (
          <Spinner />
        ) : entries.length === 0 ? (
          <EmptyState title="No audit entries match" hint="Broaden the filters or take an admin action first." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {entries.map((entry) => (
              <li key={entry.id}>
                <button
                  onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}
                  className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={actionTone(entry.action)}>{entry.action}</Badge>
                      <span className="text-xs text-slate-500">
                        {entry.target_type} · {entry.target_id}
                      </span>
                    </div>
                    {entry.reason && <p className="mt-1 line-clamp-2 text-xs text-slate-600">{entry.reason}</p>}
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {time(entry.created_at)} · by {entry.admin_id}
                    </p>
                  </div>
                  <span className="mt-1 shrink-0 text-slate-300">{expanded === entry.id ? '▾' : '›'}</span>
                </button>
                {expanded === entry.id ? (
                  <div className="grid gap-3 border-t border-slate-100 bg-slate-50 px-4 py-3 lg:grid-cols-2">
                    <div>
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Before</p>
                      {entry.before === null || entry.before === undefined ? (
                        <p className="text-xs text-slate-400">—</p>
                      ) : (
                        <JsonBlock value={entry.before} />
                      )}
                    </div>
                    <div>
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">After</p>
                      {entry.after === null || entry.after === undefined ? (
                        <p className="text-xs text-slate-400">—</p>
                      ) : (
                        <JsonBlock value={entry.after} />
                      )}
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
