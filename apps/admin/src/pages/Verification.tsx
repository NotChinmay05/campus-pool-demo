import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { VerificationCase } from '@campus-pool/shared';
import { api, fileUrl, time } from '../lib/api';
import { getSocket } from '../lib/socket';
import { Badge, Button, Card, CardHeader, EmptyState, ErrorBox, Input, JsonBlock, Select, Spinner, Textarea, toneForState } from '../components/ui';

type Decision = 'approve' | 'reject' | 'request_changes';

const REASON_CODES = [
  'DOCUMENT_UNCLEAR',
  'REGISTRY_MISMATCH',
  'EXPIRED_DOCUMENT',
  'FACE_MATCH_LOW',
  'WRONG_DOCUMENT',
  'SELFIE_MISMATCH',
  'OTHER',
];

export function VerificationPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<'PENDING' | 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED'>('PENDING');
  const [type, setType] = useState<'ALL' | 'PASSENGER_ID' | 'RIDER'>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);

  const queue = useQuery({
    queryKey: ['verification-queue', status, type],
    queryFn: () =>
      api<{ cases: VerificationCase[] }>(
        `/admin/verification/queue?status=${status}${type === 'ALL' ? '' : `&type=${type}`}`,
      ),
    refetchInterval: 15_000,
  });

  const detail = useQuery({
    queryKey: ['verification-case', selectedId],
    queryFn: () =>
      api<VerificationCase & { history: Array<{ id: string; type: string; decision: string; created_at: string; notes: string | null }> }>(
        `/admin/verification/cases/${selectedId}`,
      ),
    enabled: Boolean(selectedId),
  });

  useEffect(() => {
    const socket = getSocket();
    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: ['verification-queue'] });
      if (selectedId) void queryClient.invalidateQueries({ queryKey: ['verification-case', selectedId] });
    };
    socket.on('verification.case_updated', invalidate);
    return () => {
      socket.off('verification.case_updated', invalidate);
    };
  }, [queryClient, selectedId]);

  const cases = queue.data?.cases ?? [];
  const current = detail.data ?? cases.find((c) => c.id === selectedId) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-800">Verification queue</h1>
          <p className="text-sm text-slate-500">Review identity, licence and vehicle documents. Every decision is audited.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={type} onChange={(e) => setType(e.target.value as typeof type)}>
            <option value="ALL">All case types</option>
            <option value="PASSENGER_ID">Passenger ID</option>
            <option value="RIDER">Rider / vehicle</option>
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="CHANGES_REQUESTED">Changes requested</option>
          </Select>
        </div>
      </div>

      {queue.error ? <ErrorBox error={queue.error} /> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <CardHeader title={`${cases.length} case${cases.length === 1 ? '' : 's'}`} subtitle="Oldest first · 24 h SLA" />
          {queue.isLoading ? (
            <Spinner />
          ) : cases.length === 0 ? (
            <EmptyState title="Nothing in this bucket" hint="New submissions appear here in real time." />
          ) : (
            <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-auto">
              {cases.map((item) => (
                <li key={item.id}>
                  <button
                    onClick={() => setSelectedId(item.id)}
                    className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50 ${
                      selectedId === item.id ? 'bg-brand-50' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">{item.user.display_name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {item.user.roll_no ?? item.user.college_email ?? '—'} · {item.type === 'RIDER' ? 'Rider' : 'Passenger ID'}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">Submitted {time(item.submitted_at)}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge tone={toneForState(item.status)}>{item.status.replaceAll('_', ' ')}</Badge>
                      {item.flags.length > 0 && <Badge tone="red">{item.flags.length} flag(s)</Badge>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="overflow-hidden">
          {!selectedId ? (
            <EmptyState title="Select a case" hint="Documents, extracted fields and registry match will appear here." />
          ) : detail.isLoading ? (
            <Spinner />
          ) : detail.error ? (
            <div className="p-4">
              <ErrorBox error={detail.error} />
            </div>
          ) : current ? (
            <CaseDetail
              key={current.id}
              verificationCase={current}
              history={detail.data?.history ?? []}
              onZoom={setZoom}
              onDecided={() => {
                void queryClient.invalidateQueries({ queryKey: ['verification-queue'] });
                void queryClient.invalidateQueries({ queryKey: ['verification-case', selectedId] });
              }}
              disabled={current.status !== 'PENDING'}
            />
          ) : null}
        </Card>
      </div>

      {zoom && (
        <button
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 p-6"
          onClick={() => setZoom(null)}
        >
          <img src={zoom} alt="Document preview" className="max-h-[90vh] max-w-full rounded-lg bg-white object-contain" />
        </button>
      )}
    </div>
  );
}

function CaseDetail({
  verificationCase,
  history,
  onZoom,
  onDecided,
  disabled,
}: {
  verificationCase: VerificationCase;
  history: Array<{ id: string; type: string; decision: string; created_at: string; notes: string | null }>;
  onZoom: (url: string) => void;
  onDecided: () => void;
  disabled: boolean;
}) {
  const [decision, setDecision] = useState<Decision>('approve');
  const [notes, setNotes] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);

  const submit = useMutation({
    mutationFn: () =>
      api(`/admin/verification/cases/${verificationCase.id}/decision`, {
        method: 'POST',
        body: {
          decision,
          reason_codes: decision === 'approve' ? [] : codes,
          notes: notes || undefined,
          type: verificationCase.type,
        },
      }),
    onSuccess: () => {
      setNotes('');
      setCodes([]);
      onDecided();
    },
    onError: setError,
  });

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-800">{verificationCase.user.display_name}</h2>
          <p className="text-xs text-slate-500">
            {verificationCase.user.college_email ?? ''} · {verificationCase.user.department ?? '—'} ·{' '}
            {verificationCase.user.roll_no ?? 'no roll no'}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={toneForState(verificationCase.status)}>{verificationCase.status.replaceAll('_', ' ')}</Badge>
          <Badge tone="purple">{verificationCase.type === 'RIDER' ? 'Rider' : 'Passenger ID'}</Badge>
          {verificationCase.registry_match === true && <Badge tone="green">Registry match</Badge>}
          {verificationCase.registry_match === false && <Badge tone="red">Registry mismatch</Badge>}
          {verificationCase.face_match_score !== null && verificationCase.face_match_score !== undefined && (
            <Badge tone={verificationCase.face_match_score >= 0.8 ? 'green' : 'amber'}>
              Face {(verificationCase.face_match_score * 100).toFixed(0)}%
            </Badge>
          )}
          <Badge tone="slate">Liveness: simulated</Badge>
        </div>
      </div>

      <div className="grid gap-4 p-4 xl:grid-cols-2">
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Documents</h3>
          {verificationCase.documents.length === 0 ? (
            <p className="rounded-lg bg-slate-50 px-3 py-4 text-sm text-slate-500">No documents uploaded.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {verificationCase.documents.map((doc) => (
                <button
                  key={doc.key}
                  onClick={() => onZoom(fileUrl(doc.url))}
                  className="group overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-left"
                >
                  <div className="flex h-32 items-center justify-center overflow-hidden bg-slate-100">
                    {doc.url.endsWith('.pdf') ? (
                      <a
                        href={fileUrl(doc.url)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-sm font-medium text-brand-600 underline"
                      >
                        Open PDF
                      </a>
                    ) : (
                      <img
                        src={fileUrl(doc.url)}
                        alt={doc.label}
                        className="h-full w-full object-cover transition group-hover:scale-105"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    )}
                  </div>
                  <p className="px-2 py-1.5 text-[11px] font-medium text-slate-600">{doc.label}</p>
                </button>
              ))}
            </div>
          )}

          <h3 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">Extracted fields</h3>
          <JsonBlock value={verificationCase.extracted} />

          {verificationCase.flags.length > 0 && (
            <>
              <h3 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">Flags</h3>
              <div className="flex flex-wrap gap-1.5">
                {verificationCase.flags.map((flag) => (
                  <Badge key={flag} tone="red">
                    {flag.replaceAll('_', ' ')}
                  </Badge>
                ))}
              </div>
            </>
          )}
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Decision</h3>
          {disabled ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-600">
              This case is already {verificationCase.status.toLowerCase().replaceAll('_', ' ')}.
              {verificationCase.notes ? <p className="mt-2 text-xs text-slate-500">Notes: {verificationCase.notes}</p> : null}
            </div>
          ) : (
            <div className="space-y-3">
              <Select value={decision} onChange={(e) => setDecision(e.target.value as Decision)}>
                <option value="approve">Approve</option>
                <option value="reject">Reject</option>
                <option value="request_changes">Request changes</option>
              </Select>
              {decision !== 'approve' && (
                <div className="flex flex-wrap gap-1.5">
                  {REASON_CODES.map((code) => {
                    const active = codes.includes(code);
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setCodes(active ? codes.filter((c) => c !== code) : [...codes, code])}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                          active
                            ? 'border-rose-300 bg-rose-50 text-rose-700'
                            : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                        }`}
                      >
                        {code.replaceAll('_', ' ')}
                      </button>
                    );
                  })}
                </div>
              )}
              <Textarea
                rows={3}
                placeholder="Reviewer notes (shown in the audit log)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              {error ? <ErrorBox error={error} /> : null}
              <Button
                className="w-full"
                variant={decision === 'approve' ? 'primary' : 'danger'}
                disabled={submit.isPending || (decision !== 'approve' && codes.length === 0)}
                onClick={() => submit.mutate()}
              >
                {submit.isPending ? 'Saving…' : decision === 'approve' ? 'Approve case' : decision === 'reject' ? 'Reject case' : 'Request changes'}
              </Button>
              <p className="text-[11px] text-slate-400">
                Approving a rider activates licence and vehicle eligibility. The user receives a live socket update.
              </p>
            </div>
          )}

          <h3 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-400">History</h3>
          {history.length === 0 ? (
            <p className="text-xs text-slate-400">No previous cases.</p>
          ) : (
            <ul className="space-y-1.5">
              {history.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                  <span className="text-xs text-slate-600">
                    {row.type} · {time(row.created_at)}
                  </span>
                  <Badge tone={toneForState(row.decision)}>{row.decision}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
