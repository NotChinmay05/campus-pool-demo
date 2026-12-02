import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet';
import { INCIDENT_STATES, INCIDENT_TYPES } from '@campus-pool/shared';
import { api, time } from '../lib/api';
import { getSocket } from '../lib/socket';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorBox,
  Select,
  Spinner,
  Textarea,
  toneForState,
} from '../components/ui';

interface IncidentRow {
  id: string;
  ride_id: string | null;
  type: string;
  severity: string;
  state: string;
  lat: number | null;
  lng: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  reporter: string | null;
  ride: { ride_id: string; rider: string; passenger: string; state: string } | null;
}

interface IncidentDetail {
  id: string;
  ride_id: string | null;
  type: string;
  severity: string;
  state: string;
  lat: number | null;
  lng: number | null;
  notes: string | null;
  classification: string | null;
  created_at: string;
  updated_at: string;
  reporter: { id: string; name: string; phone: string | null } | null;
  ride: {
    ride_id: string;
    state: string;
    rider: { name: string; phone: string | null };
    passenger: { name: string; phone: string | null };
    pickup: { lat: number; lng: number };
    drop: { lat: number; lng: number };
    recent_locations: Array<{ lat: number; lng: number; ts: string; actor: string }>;
  } | null;
}

type Action = 'acknowledge' | 'escalate' | 'resolve' | 'false_alarm' | 'note';

const ACTIONS: Array<{ action: Action; label: string; variant: 'primary' | 'secondary' | 'danger' }> = [
  { action: 'acknowledge', label: 'Acknowledge', variant: 'secondary' },
  { action: 'escalate', label: 'Escalate', variant: 'danger' },
  { action: 'resolve', label: 'Resolve', variant: 'primary' },
  { action: 'false_alarm', label: 'False alarm', variant: 'secondary' },
];

const SEVERITY_TONE: Record<string, 'red' | 'amber' | 'blue' | 'slate'> = {
  CRITICAL: 'red',
  HIGH: 'red',
  MEDIUM: 'amber',
  LOW: 'blue',
};

function severityTone(severity: string): 'red' | 'amber' | 'blue' | 'slate' {
  return SEVERITY_TONE[severity.toUpperCase()] ?? 'slate';
}

function MapFocus({ detail }: { detail: IncidentDetail }) {
  const map = useMap();
  useEffect(() => {
    if (detail.ride) {
      const points: Array<[number, number]> = [
        [detail.ride.pickup.lat, detail.ride.pickup.lng],
        [detail.ride.drop.lat, detail.ride.drop.lng],
        ...detail.ride.recent_locations.map((l) => [l.lat, l.lng] as [number, number]),
      ];
      if (detail.lat !== null && detail.lng !== null) points.push([detail.lat, detail.lng]);
      if (points.length >= 2) map.fitBounds(points, { padding: [40, 40], maxZoom: 16 });
    } else if (detail.lat !== null && detail.lng !== null) {
      map.setView([detail.lat, detail.lng], 16);
    }
  }, [detail, map]);
  return null;
}

export function IncidentsPage() {
  const queryClient = useQueryClient();
  const [stateFilter, setStateFilter] = useState<string>('OPEN');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [action, setAction] = useState<Action>('note');
  const [notes, setNotes] = useState('');
  const [classification, setClassification] = useState('');

  const list = useQuery({
    queryKey: ['incidents', stateFilter, typeFilter],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '100' });
      if (stateFilter !== 'ALL') params.set('state', stateFilter);
      if (typeFilter !== 'ALL') params.set('type', typeFilter);
      return api<{ incidents: IncidentRow[] }>(`/admin/incidents?${params.toString()}`);
    },
    refetchInterval: 10_000,
  });

  const detail = useQuery({
    queryKey: ['incident', selectedId],
    queryFn: () => api<IncidentDetail>(`/admin/incidents/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  useEffect(() => {
    const socket = getSocket();
    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: ['incidents'] });
      if (selectedId) void queryClient.invalidateQueries({ queryKey: ['incident', selectedId] });
    };
    socket.on('incident.created', invalidate);
    socket.on('sos.created', invalidate);
    socket.on('incident.updated', invalidate);
    return () => {
      socket.off('incident.created', invalidate);
      socket.off('sos.created', invalidate);
      socket.off('incident.updated', invalidate);
    };
  }, [queryClient, selectedId]);

  const act = useMutation({
    mutationFn: (payload: { action: Action; notes?: string; classification?: string }) =>
      api(`/admin/incidents/${selectedId}/actions`, { method: 'POST', body: payload }),
    onSuccess: () => {
      setNotes('');
      setClassification('');
      setAction('note');
      void queryClient.invalidateQueries({ queryKey: ['incidents'] });
      if (selectedId) void queryClient.invalidateQueries({ queryKey: ['incident', selectedId] });
    },
  });

  const rows = list.data?.incidents ?? [];
  const current = detail.data ?? null;

  const submit = () => {
    if (!selectedId) return;
    act.mutate({
      action,
      notes: notes.trim() || undefined,
      classification: classification.trim() || undefined,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-800">Incidents &amp; SOS</h1>
          <p className="text-sm text-slate-500">
            Safety signals from rides. Acknowledge, escalate and resolve with a full audit trail.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="ALL">All types</option>
            {INCIDENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {type.replaceAll('_', ' ')}
              </option>
            ))}
          </Select>
          <Select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
            <option value="ALL">All states</option>
            {INCIDENT_STATES.map((state) => (
              <option key={state} value={state}>
                {state.replaceAll('_', ' ')}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {list.error ? <ErrorBox error={list.error} /> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card className="overflow-hidden">
          <CardHeader
            title={`${rows.length} incident${rows.length === 1 ? '' : 's'}`}
            subtitle="Newest first · live updates on incident.created"
            action={list.isFetching ? <span className="text-[11px] text-slate-400">Refreshing…</span> : null}
          />
          {list.isLoading ? (
            <Spinner />
          ) : rows.length === 0 ? (
            <EmptyState title="No incidents in this filter" hint="Try All states to see resolved history." />
          ) : (
            <ul className="max-h-[560px] divide-y divide-slate-100 overflow-auto">
              {rows.map((row) => (
                <li key={row.id}>
                  <button
                    onClick={() => setSelectedId(row.id)}
                    className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50 ${
                      selectedId === row.id ? 'bg-brand-50' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-medium text-slate-800">{row.type.replaceAll('_', ' ')}</span>
                        <Badge tone={severityTone(row.severity)}>{row.severity}</Badge>
                        <Badge tone={toneForState(row.state)}>{row.state}</Badge>
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-500">
                        {row.ride
                          ? `${row.ride.rider} → ${row.ride.passenger}`
                          : row.reporter
                            ? `Reported by ${row.reporter}`
                            : 'No linked ride'}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">{time(row.created_at)}</p>
                    </div>
                    <span className="mt-1 text-slate-300">›</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Incident detail" subtitle="Map, ride context and response actions" />
          {!selectedId ? (
            <EmptyState title="Select an incident" hint="Pick a row on the left to review and act." />
          ) : detail.isLoading ? (
            <Spinner />
          ) : detail.error ? (
            <div className="p-4">
              <ErrorBox error={detail.error} />
            </div>
          ) : current ? (
            <div className="space-y-4 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={severityTone(current.severity)}>{current.severity}</Badge>
                <Badge tone={toneForState(current.state)}>{current.state}</Badge>
                <span className="text-xs text-slate-500">{current.id}</span>
              </div>

              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">Type</dt>
                  <dd className="text-slate-700">{current.type.replaceAll('_', ' ')}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">Reported</dt>
                  <dd className="text-slate-700">{time(current.created_at)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">Reporter</dt>
                  <dd className="text-slate-700">
                    {current.reporter ? `${current.reporter.name}${current.reporter.phone ? ` · ${current.reporter.phone}` : ''}` : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">Classification</dt>
                  <dd className="text-slate-700">{current.classification ?? '—'}</dd>
                </div>
              </dl>

              {current.ride ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                  <p className="font-medium text-slate-700">
                    Ride {current.ride.state} · {current.ride.rider.name} → {current.ride.passenger.name}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Rider {current.ride.rider.phone ?? '—'} · Passenger {current.ride.passenger.phone ?? '—'}
                  </p>
                </div>
              ) : null}

              {current.lat !== null && current.lng !== null ? (
                <div className="h-60 overflow-hidden rounded-lg border border-slate-200">
                  <MapContainer
                    center={[current.lat, current.lng]}
                    zoom={15}
                    scrollWheelZoom
                    className="h-full w-full"
                  >
                    <TileLayer
                      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                      url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />
                    <MapFocus detail={current} />
                    {current.ride ? (
                      <>
                        <Polyline
                          positions={[
                            [current.ride.pickup.lat, current.ride.pickup.lng],
                            [current.ride.drop.lat, current.ride.drop.lng],
                          ]}
                          pathOptions={{ color: '#64748b', dashArray: '4 4', weight: 2 }}
                        />
                        {current.ride.recent_locations.map((l, i) => (
                          <CircleMarker
                            key={`${l.ts}-${i}`}
                            center={[l.lat, l.lng]}
                            radius={4}
                            pathOptions={{ color: '#2563eb', fillColor: '#3b82f6', fillOpacity: 0.7 }}
                          >
                            <Tooltip direction="top">
                              {l.actor} · {time(l.ts)}
                            </Tooltip>
                          </CircleMarker>
                        ))}
                      </>
                    ) : null}
                    <CircleMarker
                      center={[current.lat, current.lng]}
                      radius={11}
                      pathOptions={{ color: '#be123c', fillColor: '#f43f5e', fillOpacity: 0.75 }}
                    >
                      <Tooltip direction="top" permanent>
                        {current.type}
                      </Tooltip>
                    </CircleMarker>
                  </MapContainer>
                </div>
              ) : (
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  This incident has no location attached.
                </p>
              )}

              {current.notes ? (
                <div>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Notes</h3>
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                    {current.notes}
                  </pre>
                </div>
              ) : null}

              <div className="space-y-2 rounded-lg border border-slate-200 p-3">
                <div className="flex flex-wrap gap-2">
                  {ACTIONS.map((item) => (
                    <Button
                      key={item.action}
                      size="sm"
                      variant={action === item.action ? item.variant : 'secondary'}
                      onClick={() => setAction(item.action)}
                    >
                      {item.label}
                    </Button>
                  ))}
                </div>
                <input
                  value={classification}
                  onChange={(e) => setClassification(e.target.value)}
                  placeholder="Classification (optional, e.g. route_deviation)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                />
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  placeholder="Add a response note for the audit trail…"
                />
                {act.error ? <ErrorBox error={act.error} /> : null}
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-400">
                    Action: <span className="font-medium text-slate-600">{action.replaceAll('_', ' ')}</span>
                  </p>
                  <Button onClick={submit} disabled={act.isPending}>
                    {act.isPending ? 'Saving…' : 'Apply action'}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
