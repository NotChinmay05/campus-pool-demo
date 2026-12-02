import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import type { RideDetail } from '@campus-pool/shared';
import { mobileApi } from '../../lib/endpoints';
import { dateTime, money } from '../../lib/format';
import {
  Badge,
  Card,
  EmptyState,
  ErrorText,
  Header,
  Loading,
  Screen,
  SectionTitle,
  colors,
  radius,
  toneForState,
} from '../../components/ui';

type Filter = 'all' | 'passenger' | 'rider';

const ACTIVE_STATES = ['PICKUP_PENDING', 'ARRIVED', 'IN_PROGRESS'];

export default function RidesTab() {
  const [filter, setFilter] = useState<Filter>('all');
  const rides = useQuery({
    queryKey: ['rides', filter],
    queryFn: () => mobileApi.rides(filter),
    refetchInterval: 25_000,
  });

  const [active, history] = useMemo(() => {
    const all = rides.data ?? [];
    return [all.filter((ride) => ACTIVE_STATES.includes(ride.state)), all.filter((ride) => !ACTIVE_STATES.includes(ride.state))];
  }, [rides.data]);

  const open = (ride: RideDetail) => {
    if (['COMPLETED', 'INTERRUPTED'].includes(ride.state)) {
      router.push(`/ride/receipt/${ride.ride_id}`);
    } else {
      router.push(`/ride/${ride.ride_id}`);
    }
  };

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={rides.isRefetching}
          onRefresh={() => void rides.refetch()}
          tintColor={colors.primary}
        />
      }
    >
      <Header title="Your rides" subtitle="Live trips and ride history in one place." />

      <View style={styles.segment}>
        {(
          [
            ['all', 'All'],
            ['passenger', 'As passenger'],
            ['rider', 'As rider'],
          ] as const
        ).map(([value, label]) => (
          <Pressable
            key={value}
            onPress={() => setFilter(value)}
            style={[styles.segmentItem, filter === value && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, filter === value && styles.segmentTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {rides.isLoading ? <Loading label="Loading rides…" /> : null}
      {rides.error ? <ErrorText error={rides.error} /> : null}

      {active.length > 0 ? (
        <>
          <SectionTitle right={<Badge label={`${active.length} live`} tone="blue" />}>Active</SectionTitle>
          {active.map((ride) => (
            <RideCard key={ride.ride_id} ride={ride} onPress={() => open(ride)} live />
          ))}
        </>
      ) : null}

      <SectionTitle>History</SectionTitle>
      {!rides.isLoading && history.length === 0 ? (
        <EmptyState
          title={active.length > 0 ? 'No past rides yet' : 'No rides yet'}
          hint={
            active.length > 0
              ? 'Completed trips will appear here with receipts and ratings.'
              : 'Request a pooled ride from the Home tab, or offer a ride in rider mode.'
          }
        />
      ) : null}
      {history.map((ride) => (
        <RideCard key={ride.ride_id} ride={ride} onPress={() => open(ride)} />
      ))}

      <Text style={styles.footer}>
        Rides are retained for safety, disputes and receipts. TODO(config): set the campus retention policy.
      </Text>
    </Screen>
  );
}

function RideCard({ ride, onPress, live = false }: { ride: RideDetail; onPress: () => void; live?: boolean }) {
  const other = ride.role === 'passenger' ? ride.rider : ride.passenger;
  const isReceipt = ['COMPLETED', 'INTERRUPTED'].includes(ride.state);

  return (
    <Pressable onPress={onPress}>
      <Card style={[styles.rideCard, live ? styles.liveCard : null]}>
        <View style={styles.rowBetween}>
          <View style={styles.rowGap}>
            <View style={[styles.roleIcon, live ? styles.roleIconLive : null]}>
              <Ionicons name={ride.role === 'passenger' ? 'person-outline' : 'car-outline'} size={18} color={live ? '#fff' : colors.primary} />
            </View>
            <View>
              <Text style={styles.rideTitle} numberOfLines={1}>
                {ride.pickup.label ?? 'Pickup'} → {ride.drop.label ?? 'Drop'}
              </Text>
              <Text style={styles.rideSub}>
                {dateTime(ride.created_at)} · {other.name} · {ride.vehicle.plate}
              </Text>
            </View>
          </View>
          <Badge label={ride.state} tone={toneForState(ride.state)} />
        </View>

        <View style={styles.rowBetween}>
          <Text style={styles.rideMeta}>
            {ride.role === 'passenger' ? 'Passenger' : 'Rider'} · {ride.vehicle.make_model}
          </Text>
          <View style={styles.rowGap}>
            <Text style={styles.fare}>{money(ride.fare_final ?? ride.fare_locked)}</Text>
            <Ionicons name={isReceipt ? 'receipt-outline' : 'chevron-forward'} size={17} color={colors.faint} />
          </View>
        </View>

        {live ? (
          <View style={styles.liveRow}>
            <Ionicons name="radio-button-on" size={13} color={colors.success} />
            <Text style={styles.liveText}>Tap to open live tracking, OTP and safety tools</Text>
          </View>
        ) : null}
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', backgroundColor: '#e8eef6', borderRadius: radius.md, padding: 4, gap: 4 },
  segmentItem: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: radius.sm },
  segmentActive: { backgroundColor: '#fff' },
  segmentText: { fontSize: 12.5, fontWeight: '600', color: colors.muted },
  segmentTextActive: { color: colors.text, fontWeight: '700' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rideCard: { gap: 10 },
  liveCard: { borderColor: '#bfdbfe', backgroundColor: '#f8fbff' },
  roleIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleIconLive: { backgroundColor: colors.primary },
  rideTitle: { fontSize: 13.5, fontWeight: '800', color: colors.text, maxWidth: 200 },
  rideSub: { fontSize: 10.5, color: colors.muted, marginTop: 2 },
  rideMeta: { fontSize: 10.5, color: colors.muted, flex: 1 },
  fare: { fontSize: 13.5, fontWeight: '800', color: colors.text },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 5, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
  liveText: { fontSize: 10.5, color: colors.success, fontWeight: '600' },
  footer: { fontSize: 10, color: colors.faint, textAlign: 'center', lineHeight: 15, marginTop: 8 },
});
