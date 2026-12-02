import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import type { AdminConfigEntry } from '@campus-pool/shared';
import { api, time } from '../lib/api';
import { Badge, Button, Card, CardHeader, ErrorBox, Spinner, Textarea } from '../components/ui';

const KEY_META: Record<string, { title: string; description: string }> = {
  matching: {
    title: 'Matching engine',
    description:
      'Radius, walking distance, time margin, detour cap, decision timeout and adaptive search. Changes apply to new requests.',
  },
  service: {
    title: 'Service area',
    description:
      'Campus centre, campus radius and whether matching is anchored to campus. TODO(config): update the placeholder Bengaluru coordinates.',
  },
  fare: {
    title: 'Fare & payouts',
    description:
      'Base fare, per-km rates, platform fee and rider share. All money values are in paise (₹1 = 100).',
  },
  verification: {
    title: 'Verification policy',
    description: 'Auto-approval sampling and whether a registry match is required before approval.',
  },
};

function stringify(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function ConfigPage() {
  const queryClient = useQueryClient();
  const config = useQuery({
    queryKey: ['admin-config'],
    queryFn: () => api<{ config: AdminConfigEntry[] }>('/admin/config'),
  });

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [parseErrors, setParseErrors] = useState<Record<string, string | null>>({});

  const entries = useMemo(() => config.data?.config ?? [], [config.data]);

  useEffect(() => {
    if (entries.length === 0) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const entry of entries) {
        if (next[entry.key] === undefined) next[entry.key] = stringify(entry.value);
      }
      return next;
    });
  }, [entries]);

  const save = useMutation({
    mutationFn: ({ key, value, reason }: { key: string; value: unknown; reason: string }) =>
      api(`/admin/config/${key}`, { method: 'PUT', body: { value, reason } }),
    onSuccess: (_data, variables) => {
      setReasons((prev) => ({ ...prev, [variables.key]: '' }));
      void queryClient.invalidateQueries({ queryKey: ['admin-config'] });
    },
  });

  const onSave = (key: string) => {
    const raw = drafts[key] ?? '';
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      setParseErrors((prev) => ({ ...prev, [key]: err instanceof Error ? err.message : 'Invalid JSON' }));
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      setParseErrors((prev) => ({ ...prev, [key]: 'Config value must be a JSON object' }));
      return;
    }
    const reason = reasons[key]?.trim();
    if (!reason) {
      setParseErrors((prev) => ({ ...prev, [key]: 'A reason is required for the audit log' }));
      return;
    }
    setParseErrors((prev) => ({ ...prev, [key]: null }));
    save.mutate({ key, value: parsed, reason });
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-800">Configuration</h1>
        <p className="text-sm text-slate-500">
          Versioned runtime configuration. Every save requires a reason and is written to the audit log.
        </p>
      </div>

      {config.error ? <ErrorBox error={config.error} /> : null}
      {config.isLoading ? <Spinner /> : null}

      <div className="grid gap-4 xl:grid-cols-2">
        {entries.map((entry) => {
          const meta = KEY_META[entry.key] ?? { title: entry.key, description: '' };
          const draft = drafts[entry.key] ?? stringify(entry.value);
          const dirty = draft !== stringify(entry.value);
          const parseError = parseErrors[entry.key];
          const saving = save.isPending && save.variables?.key === entry.key;

          return (
            <Card key={entry.key}>
              <CardHeader
                title={meta.title}
                subtitle={meta.description}
                action={
                  <div className="flex items-center gap-2">
                    <Badge tone={entry.version > 0 ? 'green' : 'slate'}>v{entry.version}</Badge>
                    {dirty ? <Badge tone="amber">Unsaved</Badge> : null}
                  </div>
                }
              />
              <div className="space-y-3 p-4">
                <Textarea
                  value={draft}
                  onChange={(e) => {
                    setDrafts((prev) => ({ ...prev, [entry.key]: e.target.value }));
                    setParseErrors((prev) => ({ ...prev, [entry.key]: null }));
                  }}
                  rows={Math.min(22, Math.max(8, draft.split('\n').length + 1))}
                  spellCheck={false}
                />
                <p className="text-[11px] text-slate-400">
                  Last updated {time(entry.updated_at)}
                  {entry.changed_by ? ` by ${entry.changed_by}` : ' · defaults'}
                </p>
                {parseError ? <ErrorBox error={new Error(parseError)} /> : null}
                {save.error && save.variables?.key === entry.key ? <ErrorBox error={save.error} /> : null}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={reasons[entry.key] ?? ''}
                    onChange={(e) => setReasons((prev) => ({ ...prev, [entry.key]: e.target.value }))}
                    placeholder="Reason for change (audited)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                  />
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setDrafts((prev) => ({ ...prev, [entry.key]: stringify(entry.value) }));
                        setParseErrors((prev) => ({ ...prev, [entry.key]: null }));
                      }}
                      disabled={!dirty}
                    >
                      Revert
                    </Button>
                    <Button onClick={() => onSave(entry.key)} disabled={saving || !dirty || !(reasons[entry.key] ?? '').trim()}>
                      {saving ? 'Saving…' : 'Save'}
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
