import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { CircleMarker, MapContainer, Popup, TileLayer, Tooltip, useMap } from 'react-leaflet';
import { api, time } from '../lib/api';
import { getSocket } from '../lib/socket';
import { Badge, Card, CardHeader, ErrorBox, Spinner, Stat, toneForState } from '../components/ui';

interface Point {
  lat: number;
  lng: number;
  label?: string;
}

interface LiveRide {
  ride_id: string;
  state: string;
  rider: string;
  passenger: string;
  position: Point | null;
  last_seen: string | null;
  pickup: Point;
  drop: Point;
}

interface LiveOffer {
  offer_id: string;
  rider: string;
  state: string;
  free_seats: number;
  start: Point;
  destination: Point;
}

interface LiveRequest {
  request_id: string;
  passenger: string;
  state: string;
  pickup: Point;
  drop: Point;
  created_at: string;
}

interface LiveMapData {
  rides: LiveRide[];
  offers: LiveOffer[];
  requests: LiveRequest[];
}

const CAMPUS: [number, number] = [12.9141, 77.6101];

function FitPoints({ data }: { data: LiveMapData }) {
  const map = useMap();
  useEffect(() => {
    const positions: Array<[number, number]> = [];
    for (const ride of data.rides) {
      if (ride.position) positions.push([ride.position.lat, ride.position.lng]);
      positions.push([ride.pickup.lat, ride.pickup.lng], [ride.drop.lat, ride.drop.lng]);
    }
    for (const offer of data.offers) positions.push([offer.start.lat, offer.start.lng], [offer.destination.lat, offer.destination.lng]);
    for (const request of data.requests) positions.push([request.pickup.lat, request.pickup.lng], [request.drop.lat, request.drop.lng]);
    if (positions.length >= 2) map.fitBounds(positions, { padding: [40, 40], maxZoom: 15 });
  }, [data, map]);
  return null;
}

export function LiveMapPage() {
  const queryClient = useQueryClient();
  const mapQuery = useQuery({
    queryKey: ['live-map'],
    queryFn: () => api<LiveMapData>('/admin/live/map'),
    refetchInterval: 10_000,
  });

  useEffect(() => {
    const socket = getSocket();
    const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['live-map'] });
    const events = [
      'ride.state_changed',
      'ride.location',
      'offer.state_changed',
      'request.state_changed',
      'request.accepted',
      'incident.created',
      'sos.created',
    ];
    for (const event of events) socket.on(event, invalidate);
    return () => {
      for (const event of events) socket.off(event, invalidate);
    };
  }, [queryClient]);

  const data = mapQuery.data ?? { rides: [], offers: [], requests: [] };
  const live = data.rides.filter((r) => r.state === 'IN_PROGRESS').length;
  const pending = data.rides.filter((r) => ['PICKUP_PENDING', 'ARRIVED'].includes(r.state)).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-800">Live operations map</h1>
          <p className="text-sm text-slate-500">
            Active offers, searching requests, rides in progress and the latest rider position.
          </p>
        </div>
        <p className="text-xs text-slate-400">Auto-refresh every 10 s · socket fan-out on admin:live</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Rides in progress" value={live} hint="State IN_PROGRESS" />
        <Stat label="Pickup phase" value={pending} hint="PICKUP_PENDING / ARRIVED" />
        <Stat label="Active offers" value={data.offers.length} hint="Indexed for matching" />
        <Stat label="Open requests" value={data.requests.length} hint="Searching / offered" />
      </div>

      {mapQuery.error ? <ErrorBox error={mapQuery.error} /> : null}

      <Card className="overflow-hidden">
        <CardHeader
          title="Bengaluru demo campus"
          subtitle="TODO(config): replace the placeholder campus coordinates with your real campus."
          action={
            <div className="flex flex-wrap gap-2 text-[11px]">
              <LegendDot color="#2563eb" label="Ride" />
              <LegendDot color="#059669" label="Offer" />
              <LegendDot color="#d97706" label="Request" />
            </div>
          }
        />
        <div className="h-[440px] w-full">
          <MapContainer center={CAMPUS} zoom={14} scrollWheelZoom className="h-full w-full">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <FitPoints data={data} />
            {data.offers.map((offer) => (
              <CircleMarker
                key={`offer-${offer.offer_id}`}
                center={[offer.start.lat, offer.start.lng]}
                radius={8}
                pathOptions={{ color: '#047857', fillColor: '#10b981', fillOpacity: 0.55 }}
              >
                <Tooltip direction="top">Offer · {offer.rider}</Tooltip>
                <Popup>
                  <strong>Active offer</strong>
                  <br />
                  {offer.rider} · {offer.free_seats} seat(s)
                  <br />
                  {offer.start.label ?? `${offer.start.lat.toFixed(4)}, ${offer.start.lng.toFixed(4)}`} →{' '}
                  {offer.destination.label ?? `${offer.destination.lat.toFixed(4)}, ${offer.destination.lng.toFixed(4)}`}
                  <br />
                  <span className="text-xs text-slate-500">{offer.offer_id}</span>
                </Popup>
              </CircleMarker>
            ))}
            {data.requests.map((request) => (
              <CircleMarker
                key={`request-${request.request_id}`}
                center={[request.pickup.lat, request.pickup.lng]}
                radius={8}
                pathOptions={{ color: '#b45309', fillColor: '#f59e0b', fillOpacity: 0.55, dashArray: '3 2' }}
              >
                <Tooltip direction="top">Request · {request.passenger}</Tooltip>
                <Popup>
                  <strong>Open request</strong>
                  <br />
                  {request.passenger} · {request.state}
                  <br />
                  {request.pickup.label ?? 'Pickup'} → {request.drop.label ?? 'Drop'}
                  <br />
                  <span className="text-xs text-slate-500">created {time(request.created_at)}</span>
                </Popup>
              </CircleMarker>
            ))}
            {data.rides.map((ride) => {
              const position = ride.position ?? ride.pickup;
              return (
                <CircleMarker
                  key={`ride-${ride.ride_id}`}
                  center={[position.lat, position.lng]}
                  radius={10}
                  pathOptions={{ color: '#1d4ed8', fillColor: '#3b82f6', fillOpacity: 0.65 }}
                >
                  <Tooltip direction="top">
                    {ride.rider} → {ride.passenger} · {ride.state}
                  </Tooltip>
                  <Popup>
                    <strong>Ride {ride.state}</strong>
                    <br />
                    Rider: {ride.rider}
                    <br />
                    Passenger: {ride.passenger}
                    <br />
                    Last GPS: {time(ride.last_seen)}
                    <br />
                    <span className="text-xs text-slate-500">{ride.ride_id}</span>
                  </Popup>
                </CircleMarker>
              );
            })}
          </MapContainer>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader title="Rides" subtitle="Latest first · click map pins for details" />
          {mapQuery.isLoading ? (
            <Spinner />
          ) : data.rides.length === 0 ? (
            <p className="px-4 py-6 text-sm text-slate-500">No live rides. Start one with the simulators.</p>
          ) : (
            <ul className="max-h-72 divide-y divide-slate-100 overflow-auto">
              {data.rides.map((ride) => (
                <li key={ride.ride_id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-slate-700">
                      {ride.rider} → {ride.passenger}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {ride.pickup.label ?? 'Pickup'} → {ride.drop.label ?? 'Drop'} · last GPS {time(ride.last_seen)}
                    </p>
                  </div>
                  <Badge tone={toneForState(ride.state)}>{ride.state}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader title="Open requests" subtitle="Waiting for rider acceptance" />
          {data.requests.length === 0 ? (
            <p className="px-4 py-6 text-sm text-slate-500">No open requests right now.</p>
          ) : (
            <ul className="max-h-72 divide-y divide-slate-100 overflow-auto">
              {data.requests.map((request) => (
                <li key={request.request_id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-slate-700">{request.passenger}</p>
                    <p className="text-[11px] text-slate-400">
                      {request.pickup.label ?? 'Pickup'} → {request.drop.label ?? 'Drop'} · {time(request.created_at)}
                    </p>
                  </div>
                  <Badge tone={toneForState(request.state)}>{request.state}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-slate-500">
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}
