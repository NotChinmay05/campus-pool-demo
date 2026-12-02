import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import type { Place } from '@campus-pool/shared';
import { useCurrentLocation } from '../../../hooks/useLocation';
import { mobileApi } from '../../../lib/endpoints';
import { campus } from '../../../lib/dev';
import { AppMap } from '../../../components/Map';
import { PlacePicker } from '../../../components/PlacePicker';
import {
  Badge,
  Button,
  Card,
  ErrorText,
  Header,
  Loading,
  Notice,
  Screen,
  SectionTitle,
  colors,
  radius,
  toneForState,
} from '../../../components/ui';

const DEPART_CHOICES = [
  { label: 'In 15 min', minutes: 15 },
  { label: 'In 30 min', minutes: 30 },
  { label: 'In 1 hour', minutes: 60 },
  { label: 'In 2 hours', minutes: 120 },
];

const DETOUR_CHOICES = [500, 1000, 1500, 2500];

export default function NewOffer() {
  const { coords } = useCurrentLocation();
  const [start, setStart] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [departMinutes, setDepartMinutes] = useState(30);
  const [seats, setSeats] = useState(1);
  const [maxDetour, setMaxDetour] = useState(1500);
  const [womenOnly, setWomenOnly] = useState(false);
  const [sameDept, setSameDept] = useState(false);
  const [onRoute, setOnRoute] = useState(true);
  const [maxWalk, setMaxWalk] = useState(400);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const vehicles = useQuery({ queryKey: ['vehicles'], queryFn: mobileApi.vehicles });
  const approved = (vehicles.data ?? []).filter((v) => v.status === 'APPROVED');
  const selectedVehicle = approved.find((v) => v.id === vehicleId) ?? approved[0] ?? null;
  const maxSeats = selectedVehicle?.type === 'TWO_WHEELER' ? 1 : 3;

  useEffect(() => {
    if (!start && coords) setStart({ lat: coords.lat, lng: coords.lng, label: 'Current location' });
  }, [coords, start]);

  useEffect(() => {
    if (selectedVehicle && seats > maxSeats) setSeats(maxSeats);
  }, [selectedVehicle, maxSeats, seats]);

  const route = useQuery({
    queryKey: ['offer-route', start?.lat, start?.lng, destination?.lat, destination?.lng],
    queryFn: () => mobileApi.previewRoute(start!, destination!),
    enabled: !!start && !!destination,
    retry: 0,
  });

  const routePoints = useMemo(
    () => (route.data?.coordinates ?? []).map((p) => ({ lat: p.lat, lng: p.lng })),
    [route.data],
  );
  const mapPoints = useMemo(() => {
    const points = [];
    if (start) points.push({ lat: start.lat, lng: start.lng, title: 'Start', color: colors.warning });
    if (destination) points.push({ lat: destination.lat, lng: destination.lng, title: 'Destination', color: colors.success });
    return points;
  }, [start, destination]);

  const submit = async () => {
    if (!start || !destination) {
      Alert.alert('Add your route', 'Choose where you start and where you are going.');
      return;
    }
    if (!selectedVehicle) {
      Alert.alert('No approved vehicle', 'Complete rider verification and wait for admin approval first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const depart = new Date(Date.now() + departMinutes * 60_000);
      const offer = await mobileApi.createOffer({
        vehicle_id: selectedVehicle.id,
        start,
        destination,
        depart_time: depart.toISOString(),
        free_seats: seats,
        max_detour_m: maxDetour,
        preferences: {
          women_only: womenOnly,
          same_department: sameDept,
          must_be_on_route: onRoute,
          max_walk_m: maxWalk,
        },
      });
      await mobileApi.activateOffer(offer.offer_id);
      router.replace(`/rider/offer/${offer.offer_id}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header title="Offer a ride" subtitle="Publish your route and let matching find passengers." onBack={() => router.back()} />

      <Card style={{ gap: 12 }}>
        <PlacePicker label="Start" value={start} placeholder="Where does your trip start?" onChange={setStart} near={coords ?? campus} />
        <PlacePicker
          label="Destination"
          value={destination}
          placeholder="Where are you heading?"
          onChange={setDestination}
          near={coords ?? campus}
          showCurrentLocation={false}
        />
      </Card>

      <AppMap points={mapPoints} route={routePoints} height={220} interactive={false} />
      {route.error ? <ErrorText error={route.error} /> : null}
      {route.data ? (
        <Text style={styles.hint}>
          {(route.data.distance_m / 1000).toFixed(1)} km · {Math.round(route.data.duration_s / 60)} min ·{' '}
          {route.data.source === 'fallback' ? 'straight-line fallback' : 'OSRM route'}
        </Text>
      ) : null}

      <SectionTitle
        right={
          approved.length > 0 ? (
            <Badge label={`${approved.length} approved`} tone="green" />
          ) : (
            <Badge label="No vehicle" tone="red" />
          )
        }
      >
        Vehicle
      </SectionTitle>
      {vehicles.isLoading ? <Loading label="Loading vehicles…" /> : null}
      {vehicles.error ? <ErrorText error={vehicles.error} /> : null}
      {approved.length === 0 && !vehicles.isLoading ? (
        <Card style={{ gap: 10 }}>
          <Text style={styles.cardTitle}>An approved vehicle is required</Text>
          <Text style={styles.cardSub}>
            Add your licence, RC and insurance, then wait for an admin to approve your rider profile.
          </Text>
          <Button title="Open rider verification" icon="shield-checkmark-outline" onPress={() => router.push('/verification/rider')} />
        </Card>
      ) : (
        approved.map((vehicle) => {
          const active = selectedVehicle?.id === vehicle.id;
          return (
            <Pressable key={vehicle.id} onPress={() => setVehicleId(vehicle.id)}>
              <Card style={[styles.vehicleCard, active ? styles.vehicleActive : null]}>
                <View style={styles.rowGap}>
                  <Ionicons name="car-outline" size={22} color={active ? colors.primary : colors.muted} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>
                      {vehicle.make_model} · {vehicle.colour}
                    </Text>
                    <Text style={styles.cardSub}>
                      {vehicle.plate} · {vehicle.type === 'TWO_WHEELER' ? 'Two-wheeler' : 'Car'}
                    </Text>
                  </View>
                  <Badge label={vehicle.status} tone={toneForState(vehicle.status)} />
                </View>
              </Card>
            </Pressable>
          );
        })
      )}

      <SectionTitle>Departure</SectionTitle>
      <View style={styles.pillRow}>
        {DEPART_CHOICES.map((choice) => (
          <Pressable
            key={choice.minutes}
            onPress={() => setDepartMinutes(choice.minutes)}
            style={[styles.pill, departMinutes === choice.minutes && styles.pillActive]}
          >
            <Text style={[styles.pillText, departMinutes === choice.minutes && styles.pillTextActive]}>{choice.label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.hint}>
        Leaving {new Date(Date.now() + departMinutes * 60_000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
      </Text>

      <SectionTitle>Seats and detour</SectionTitle>
      <Card style={{ gap: 14 }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Passenger seats</Text>
            <Text style={styles.cardSub}>{selectedVehicle?.type === 'TWO_WHEELER' ? 'One passenger maximum.' : 'Up to three passengers.'}</Text>
          </View>
          <View style={styles.stepper}>
            <Pressable onPress={() => setSeats((s) => Math.max(1, s - 1))} style={styles.stepBtn} disabled={seats <= 1}>
              <Ionicons name="remove" size={18} color={seats <= 1 ? colors.faint : colors.primary} />
            </Pressable>
            <Text style={styles.stepValue}>{seats}</Text>
            <Pressable onPress={() => setSeats((s) => Math.min(maxSeats, s + 1))} style={styles.stepBtn} disabled={seats >= maxSeats}>
              <Ionicons name="add" size={18} color={seats >= maxSeats ? colors.faint : colors.primary} />
            </Pressable>
          </View>
        </View>

        <View>
          <Text style={styles.cardTitle}>Maximum detour</Text>
          <View style={styles.pillRow}>
            {DETOUR_CHOICES.map((value) => (
              <Pressable key={value} onPress={() => setMaxDetour(value)} style={[styles.pill, maxDetour === value && styles.pillActive]}>
                <Text style={[styles.pillText, maxDetour === value && styles.pillTextActive]}>{(value / 1000).toFixed(1)} km</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </Card>

      <SectionTitle>Match preferences</SectionTitle>
      <Card style={{ gap: 14 }}>
        <Toggle title="Women-only" sub="Only match with women passengers." value={womenOnly} onChange={setWomenOnly} />
        <Toggle title="Same department" sub="Prefer passengers from your department." value={sameDept} onChange={setSameDept} />
        <Toggle title="Must be on route" sub="Only pickups close to your route." value={onRoute} onChange={setOnRoute} />
        <View>
          <Text style={styles.cardTitle}>Maximum walk for passengers</Text>
          <View style={styles.pillRow}>
            {[200, 400, 800].map((value) => (
              <Pressable key={value} onPress={() => setMaxWalk(value)} style={[styles.pill, maxWalk === value && styles.pillActive]}>
                <Text style={[styles.pillText, maxWalk === value && styles.pillTextActive]}>{value} m</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </Card>

      {error ? <ErrorText error={error} /> : null}
      <Notice tone="info">
        Your offer is indexed within 75 m route nodes. The matcher checks rider direction, pickup/drop order, detour and
        time margin before showing you a passenger.
      </Notice>
      <Button title="Publish and start accepting" icon="checkmark-circle-outline" onPress={submit} loading={busy} disabled={!start || !destination || approved.length === 0} />
    </Screen>
  );
}

function Toggle({ title, sub, value, onChange }: { title: string; sub: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.rowBetween}>
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardSub}>{sub}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary }} />
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  cardSub: { fontSize: 11.5, color: colors.muted, marginTop: 2, lineHeight: 16 },
  hint: { fontSize: 11, color: colors.muted },
  vehicleCard: { padding: 12 },
  vehicleActive: { borderColor: colors.primary, backgroundColor: '#f5faff' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#fff',
  },
  pillActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  pillText: { fontSize: 12.5, fontWeight: '600', color: colors.muted },
  pillTextActive: { color: colors.primaryDark },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#f5f8fc', borderRadius: radius.md, padding: 4 },
  stepBtn: { width: 34, height: 34, borderRadius: radius.sm, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 28, textAlign: 'center', fontSize: 15, fontWeight: '800', color: colors.text },
});
