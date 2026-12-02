import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import type { Place } from '@campus-pool/shared';
import { useCurrentLocation } from '../../hooks/useLocation';
import { mobileApi } from '../../lib/endpoints';
import { money, minutes } from '../../lib/format';
import { campus } from '../../lib/dev';
import { AppMap } from '../../components/Map';
import { PlacePicker } from '../../components/PlacePicker';
import {
  Badge,
  Button,
  Card,
  ErrorText,
  Header,
  Notice,
  Screen,
  SectionTitle,
  colors,
  radius,
} from '../../components/ui';

type VehiclePref = 'any' | 'TWO_WHEELER' | 'FOUR_WHEELER';

function numberParam(value: string | string[] | undefined): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function textParam(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw ? decodeURIComponent(raw) : null;
}

export default function PassengerRequest() {
  const params = useLocalSearchParams<{
    pickupLat?: string;
    pickupLng?: string;
    pickupLabel?: string;
    dropLat?: string;
    dropLng?: string;
    dropLabel?: string;
  }>();
  const { coords, error: locationError } = useCurrentLocation();

  const [pickup, setPickup] = useState<Place | null>(() => {
    const lat = numberParam(params.pickupLat);
    const lng = numberParam(params.pickupLng);
    if (lat === null || lng === null) return null;
    return { lat, lng, label: textParam(params.pickupLabel) ?? 'Pickup' };
  });
  const [drop, setDrop] = useState<Place | null>(() => {
    const lat = numberParam(params.dropLat);
    const lng = numberParam(params.dropLng);
    if (lat === null || lng === null) return null;
    return { lat, lng, label: textParam(params.dropLabel) ?? 'Drop' };
  });
  const [seats, setSeats] = useState(1);
  const [vehicle, setVehicle] = useState<VehiclePref>('any');
  const [womenOnly, setWomenOnly] = useState(false);
  const [maxWalk, setMaxWalk] = useState(400);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (pickup || !coords) return;
    setPickup({ lat: coords.lat, lng: coords.lng, label: 'Current location' });
  }, [coords, pickup]);

  const route = useQuery({
    queryKey: ['preview-route', pickup?.lat, pickup?.lng, drop?.lat, drop?.lng],
    queryFn: () => mobileApi.previewRoute(pickup!, drop!),
    enabled: !!pickup && !!drop,
  });

  const estimate = useQuery({
    queryKey: ['estimate', pickup?.lat, pickup?.lng, drop?.lat, drop?.lng, seats, vehicle, womenOnly, maxWalk],
    queryFn: () =>
      mobileApi.estimate({
        pickup,
        drop,
        requested_time: new Date().toISOString(),
        seats,
        preferences: { vehicle, women_only: womenOnly, max_walk_m: maxWalk },
      }),
    enabled: !!pickup && !!drop,
    retry: 0,
  });

  const routePoints = useMemo(
    () => (route.data?.coordinates ?? []).map((p) => ({ lat: p.lat, lng: p.lng })),
    [route.data],
  );
  const mapPoints = useMemo(() => {
    const points = [];
    if (pickup) points.push({ lat: pickup.lat, lng: pickup.lng, title: 'Pickup', color: colors.warning });
    if (drop) points.push({ lat: drop.lat, lng: drop.lng, title: 'Drop', color: colors.success });
    return points;
  }, [pickup, drop]);

  const submit = async () => {
    if (!pickup || !drop) {
      Alert.alert('Add both places', 'Choose a pickup point and a destination first.');
      return;
    }
    if (estimate.error) {
      Alert.alert('Check the trip', estimate.error instanceof Error ? estimate.error.message : 'This trip cannot be matched yet.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const request = await mobileApi.createRequest({
        pickup,
        drop,
        requested_time: new Date().toISOString(),
        seats,
        preferences: { vehicle, women_only: womenOnly, max_walk_m: maxWalk },
        payment_method: 'wallet',
      });
      router.push(`/passenger/searching?requestId=${request.request_id}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header
        title="Request a pooled ride"
        subtitle="We match you with a verified rider already going your way."
        onBack={() => router.back()}
      />

      <Card style={{ gap: 12 }}>
        <PlacePicker label="Pickup" value={pickup} placeholder="Where should the rider meet you?" onChange={setPickup} near={coords ?? campus} />
        <View style={styles.dividerRow}>
          <View style={styles.line} />
          <Pressable
            onPress={() => {
              setPickup(drop);
              setDrop(pickup);
            }}
            style={styles.swap}
          >
            <Ionicons name="swap-vertical" size={16} color={colors.primary} />
          </Pressable>
          <View style={styles.line} />
        </View>
        <PlacePicker label="Drop" value={drop} placeholder="Where are you going?" onChange={setDrop} near={coords ?? campus} showCurrentLocation={false} />
        {locationError ? <Text style={styles.hint}>{locationError}</Text> : null}
      </Card>

      <AppMap points={mapPoints} route={routePoints} height={210} interactive={false} />

      <Card style={{ gap: 12 }}>
        <View style={styles.rowBetween}>
          <View>
            <Text style={styles.cardTitle}>Fare estimate</Text>
            <Text style={styles.cardSub}>Cost-sharing, not surge pricing.</Text>
          </View>
          {estimate.data ? <Badge label={`${estimate.data.potential_riders} rider(s) nearby`} tone="blue" /> : null}
        </View>
        {!pickup || !drop ? (
          <Text style={styles.hint}>Add pickup and drop to see a fare range.</Text>
        ) : estimate.isLoading || route.isLoading ? (
          <Text style={styles.hint}>Calculating route and fare…</Text>
        ) : estimate.error ? (
          <ErrorText error={estimate.error} />
        ) : estimate.data ? (
          <>
            <Text style={styles.fare}>
              {money(estimate.data.fare_estimate.min)} – {money(estimate.data.fare_estimate.max)}
            </Text>
            <Text style={styles.hint}>
              {(estimate.data.distance_m / 1000).toFixed(1)} km · about {minutes(estimate.data.duration_s)} ·{' '}
              {route.data?.source === 'fallback' ? 'straight-line estimate (OSRM offline)' : 'OSRM route'}
            </Text>
            {estimate.data.potential_riders === 0 ? (
              <Notice tone="warning">
                No riders match right now. You can still request and widen the search while we look.
              </Notice>
            ) : null}
          </>
        ) : null}
      </Card>

      <SectionTitle>Seats</SectionTitle>
      <Card style={styles.rowBetween}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>Passengers</Text>
          <Text style={styles.cardSub}>Four-wheelers can pool up to three seats.</Text>
        </View>
        <View style={styles.stepper}>
          <Pressable onPress={() => setSeats((s) => Math.max(1, s - 1))} style={styles.stepBtn} disabled={seats <= 1}>
            <Ionicons name="remove" size={18} color={seats <= 1 ? colors.faint : colors.primary} />
          </Pressable>
          <Text style={styles.stepValue}>{seats}</Text>
          <Pressable onPress={() => setSeats((s) => Math.min(3, s + 1))} style={styles.stepBtn} disabled={seats >= 3}>
            <Ionicons name="add" size={18} color={seats >= 3 ? colors.faint : colors.primary} />
          </Pressable>
        </View>
      </Card>

      <SectionTitle>Preferences</SectionTitle>
      <Card style={{ gap: 14 }}>
        <View>
          <Text style={styles.cardTitle}>Vehicle</Text>
          <View style={styles.pillRow}>
            {(
              [
                ['any', 'Any'],
                ['TWO_WHEELER', 'Two-wheeler'],
                ['FOUR_WHEELER', 'Car'],
              ] as const
            ).map(([value, label]) => (
              <Pressable
                key={value}
                style={[styles.pill, vehicle === value && styles.pillActive]}
                onPress={() => setVehicle(value)}
              >
                <Text style={[styles.pillText, vehicle === value && styles.pillTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Women-only match</Text>
            <Text style={styles.cardSub}>Only match with women riders and passengers.</Text>
          </View>
          <Switch value={womenOnly} onValueChange={setWomenOnly} trackColor={{ true: colors.primary }} />
        </View>

        <View>
          <Text style={styles.cardTitle}>Maximum walk</Text>
          <View style={styles.pillRow}>
            {[200, 400, 800].map((value) => (
              <Pressable
                key={value}
                style={[styles.pill, maxWalk === value && styles.pillActive]}
                onPress={() => setMaxWalk(value)}
              >
                <Text style={[styles.pillText, maxWalk === value && styles.pillTextActive]}>{value} m</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </Card>

      {error ? <ErrorText error={error} /> : null}
      <Button title="Request pooled ride" icon="search" onPress={submit} loading={busy} disabled={!pickup || !drop} />
      <Text style={styles.safety}>
        Only board after the rider says your name, the vehicle plate matches, and you share the 4-digit OTP at pickup.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  cardSub: { fontSize: 11.5, color: colors.muted, marginTop: 2, lineHeight: 16 },
  hint: { fontSize: 11.5, color: colors.muted, lineHeight: 16 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  line: { flex: 1, height: 1, backgroundColor: colors.border },
  swap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fare: { fontSize: 26, fontWeight: '800', color: colors.text, letterSpacing: -0.5 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#f5f8fc', borderRadius: radius.md, padding: 4 },
  stepBtn: { width: 34, height: 34, borderRadius: radius.sm, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 28, textAlign: 'center', fontSize: 15, fontWeight: '800', color: colors.text },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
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
  safety: { fontSize: 10.5, color: colors.faint, lineHeight: 15, textAlign: 'center', paddingHorizontal: 8 },
});
