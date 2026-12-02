import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../store/auth';
import { useCurrentLocation } from '../../hooks/useLocation';
import { mobileApi } from '../../lib/endpoints';
import { getSocket, subscribe, unsubscribe } from '../../lib/socket';
import { getItem, setItem } from '../../lib/storage';
import { money, dateTime } from '../../lib/format';
import { campus } from '../../lib/dev';
import { AppMap } from '../../components/Map';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorText,
  Header,
  Screen,
  SectionTitle,
  colors,
  radius,
  toneForState,
} from '../../components/ui';

type RoleMode = 'passenger' | 'rider';

export default function Home() {
  const { user, riderVerified, refreshMe } = useAuth();
  const { coords } = useCurrentLocation();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<RoleMode>('passenger');

  useEffect(() => {
    (async () => {
      const saved = await getItem('cp.role_mode');
      if (saved === 'rider' || saved === 'passenger') setMode(saved);
    })();
  }, []);

  const changeMode = async (next: RoleMode) => {
    setMode(next);
    await setItem('cp.role_mode', next);
  };

  const activeRides = useQuery({ queryKey: ['active-rides'], queryFn: mobileApi.activeRides, refetchInterval: 15_000 });
  const wallet = useQuery({ queryKey: ['wallet'], queryFn: mobileApi.wallet });
  const offers = useQuery({
    queryKey: ['offers'],
    queryFn: mobileApi.offers,
    enabled: riderVerified,
    refetchInterval: 20_000,
  });
  const savedPlaces = useQuery({ queryKey: ['saved-places'], queryFn: mobileApi.savedPlaces });
  const pickupPoints = useQuery({
    queryKey: ['pickup-points', coords?.lat, coords?.lng],
    queryFn: () => mobileApi.pickupPoints(coords ?? undefined),
    staleTime: 60_000,
  });

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: ['active-rides'] });
      void queryClient.invalidateQueries({ queryKey: ['offers'] });
      void refreshMe();
    };
    const events = ['request.accepted', 'proposal.created', 'notification.created', 'wallet.updated', 'verification.updated'];
    for (const event of events) socket.on(event, invalidate);
    return () => {
      for (const event of events) socket.off(event, invalidate);
    };
  }, [queryClient, refreshMe]);

  useEffect(() => {
    if (!offers.data?.length) return;
    for (const offer of offers.data) {
      if (['ACTIVE', 'PARTIALLY_FILLED'].includes(offer.state)) subscribe(`offer/${offer.offer_id}`);
    }
    return () => {
      for (const offer of offers.data ?? []) unsubscribe(`offer/${offer.offer_id}`);
    };
  }, [offers.data]);

  const activeRide = activeRides.data?.[0] ?? null;
  const riderOffers = (offers.data ?? []).filter((o) => ['ACTIVE', 'PARTIALLY_FILLED', 'INACTIVE', 'IN_TRANSIT'].includes(o.state));
  const focus = coords ?? { lat: campus.lat, lng: campus.lng };
  const mapPoints = useMemo(() => {
    const points = [{ lat: focus.lat, lng: focus.lng, title: 'You', color: colors.primary }];
    if (activeRide) {
      points.push(
        { lat: activeRide.pickup.lat, lng: activeRide.pickup.lng, title: 'Pickup', color: colors.warning },
        { lat: activeRide.drop.lat, lng: activeRide.drop.lng, title: 'Drop', color: colors.success },
      );
    }
    return points;
  }, [focus.lat, focus.lng, activeRide]);

  const openRequest = (drop?: { lat: number; lng: number; label?: string }) => {
    router.push({
      pathname: '/passenger/request',
      params: {
        pickupLat: String(focus.lat),
        pickupLng: String(focus.lng),
        pickupLabel: 'Current location',
        ...(drop
          ? { dropLat: String(drop.lat), dropLng: String(drop.lng), dropLabel: drop.label ?? 'Selected place' }
          : {}),
      },
    });
  };

  const greeting = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={activeRides.isRefetching || wallet.isRefetching}
          onRefresh={() => {
            void activeRides.refetch();
            void wallet.refetch();
            void offers.refetch();
            void refreshMe();
          }}
          tintColor={colors.primary}
        />
      }
    >
      <Header
        title={`${greeting}, ${user?.display_name.split(' ')[0] ?? 'student'}`}
        subtitle="Verified campus rides, shared with people from your college."
        right={<Avatar name={user?.display_name ?? 'Campus Pool'} />}
      />

      <View style={styles.roleSwitch}>
        <Pressable
          onPress={() => changeMode('passenger')}
          style={[styles.roleItem, mode === 'passenger' && styles.roleItemActive]}
        >
          <Ionicons name="person-outline" size={16} color={mode === 'passenger' ? '#fff' : colors.muted} />
          <Text style={[styles.roleText, mode === 'passenger' && styles.roleTextActive]}>Passenger</Text>
        </Pressable>
        <Pressable
          onPress={() => changeMode('rider')}
          style={[styles.roleItem, mode === 'rider' && styles.roleItemActive]}
        >
          <Ionicons name="car-outline" size={16} color={mode === 'rider' ? '#fff' : colors.muted} />
          <Text style={[styles.roleText, mode === 'rider' && styles.roleTextActive]}>Rider</Text>
        </Pressable>
      </View>

      <View style={styles.quickRow}>
        <Pressable style={styles.walletChip} onPress={() => router.push('/tabs/wallet')}>
          <Ionicons name="wallet-outline" size={15} color={colors.primary} />
          <Text style={styles.walletText}>{wallet.data ? money(wallet.data.balance) : 'Wallet'}</Text>
        </Pressable>
        <Pressable style={styles.walletChip} onPress={() => router.push('/tabs/profile')}>
          <Ionicons name="shield-checkmark-outline" size={15} color={colors.success} />
          <Text style={[styles.walletText, { color: colors.success }]}>
            {riderVerified ? 'Rider verified' : 'Student verified'}
          </Text>
        </Pressable>
      </View>

      {activeRide ? (
        <Pressable onPress={() => router.push(`/ride/${activeRide.ride_id}`)}>
          <Card style={styles.activeCard}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.activeTitle}>
                  {activeRide.state === 'IN_PROGRESS' ? 'Ride in progress' : 'Ride is on the way'}
                </Text>
                <Text style={styles.activeSub}>
                  {activeRide.rider.name} · {activeRide.vehicle.make_model} · {activeRide.vehicle.plate}
                </Text>
              </View>
              <Badge label={activeRide.state} tone={toneForState(activeRide.state)} />
            </View>
            <View style={styles.rowBetween}>
              <Text style={styles.activeMeta}>
                {activeRide.pickup.label ?? 'Pickup'} → {activeRide.drop.label ?? 'Drop'}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={colors.primary} />
            </View>
          </Card>
        </Pressable>
      ) : null}

      {mode === 'passenger' ? (
        <>
          <Card style={styles.whereCard}>
            <Text style={styles.whereLabel}>Where to?</Text>
            <Pressable style={styles.whereInput} onPress={() => openRequest()}>
              <Ionicons name="search" size={19} color={colors.faint} />
              <Text style={styles.wherePlaceholder}>Search a campus block, gate or landmark</Text>
            </Pressable>
            <View style={styles.rowGap}>
              <Button title="Find a pooled ride" icon="navigate-outline" onPress={() => openRequest()} style={{ flex: 1 }} />
            </View>
            <Text style={styles.smallHint}>
              Pickup: {coords ? 'your current location' : 'TODO(config) campus centre until location is available'}
            </Text>
          </Card>

          <AppMap points={mapPoints} height={200} interactive={false} />

          <SectionTitle>Saved places</SectionTitle>
          <View style={styles.chipWrap}>
            {(savedPlaces.data ?? []).map((place) => (
              <Pressable key={place.place_id} onPress={() => openRequest(place)} style={styles.placeChip}>
                <Ionicons name="bookmark-outline" size={13} color={colors.primary} />
                <Text style={styles.placeChipText}>{place.label}</Text>
              </Pressable>
            ))}
            {(pickupPoints.data ?? []).slice(0, 4).map((point) => (
              <Pressable
                key={point.id}
                onPress={() => openRequest({ lat: point.lat, lng: point.lng, label: point.name })}
                style={styles.placeChip}
              >
                <Ionicons name="location-outline" size={13} color={colors.muted} />
                <Text style={styles.placeChipText}>{point.name}</Text>
              </Pressable>
            ))}
            {!savedPlaces.data?.length && !pickupPoints.data?.length ? (
              <Text style={styles.smallHint}>Saved places appear here once configured.</Text>
            ) : null}
          </View>

          <SectionTitle>How pooling works</SectionTitle>
          <Card style={{ gap: 10 }}>
            <Step n={1} title="Set pickup and drop" body="We snap you to the nearest safe pickup point." />
            <Step n={2} title="We find riders on your route" body="The matching engine checks direction, detour and timing." />
            <Step n={3} title="Meet, verify OTP, ride" body="Share your 4-digit code only after the plate and rider match." />
          </Card>
        </>
      ) : !riderVerified ? (
        <Card style={{ gap: 12 }}>
          <View style={styles.rowGap}>
            <View style={styles.iconCircle}>
              <Ionicons name="car-sport-outline" size={22} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Become a verified rider</Text>
              <Text style={styles.cardSub}>
                Add your driving licence, vehicle and insurance. An admin reviews every document.
              </Text>
            </View>
          </View>
          <Button title="Start rider verification" icon="shield-checkmark-outline" onPress={() => router.push('/verification/rider')} />
        </Card>
      ) : (
        <>
          <Card style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>Offer a ride</Text>
                <Text style={styles.cardSub}>Publish your route and let the matcher find passengers going your way.</Text>
              </View>
              <Button title="Create" icon="add" small onPress={() => router.push('/rider/offer/new')} />
            </View>
          </Card>

          <SectionTitle right={<Text style={styles.smallHint}>{riderOffers.length} offer(s)</Text>}>
            Your offers
          </SectionTitle>
          {offers.isLoading ? <Text style={styles.smallHint}>Loading offers…</Text> : null}
          {offers.error ? <ErrorText error={offers.error} /> : null}
          {riderOffers.length === 0 ? (
            <EmptyState title="No offers yet" hint="Create an offer for your next trip to campus." />
          ) : (
            riderOffers.map((offer) => (
              <Pressable key={offer.offer_id} onPress={() => router.push(`/rider/offer/${offer.offer_id}`)}>
                <Card style={{ gap: 8 }}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.offerRoute} numberOfLines={1}>
                      {offer.start.label ?? 'Start'} → {offer.destination.label ?? 'Destination'}
                    </Text>
                    <Badge label={offer.state} tone={toneForState(offer.state)} />
                  </View>
                  <Text style={styles.cardSub}>
                    {dateTime(offer.depart_time)} · {offer.free_seats}/{offer.total_seats} seats free
                  </Text>
                  <View style={styles.rowBetween}>
                    <View style={styles.rowGap}>
                      <Ionicons
                        name={offer.accepting ? 'radio-button-on' : 'radio-button-off'}
                        size={14}
                        color={offer.accepting ? colors.success : colors.faint}
                      />
                      <Text style={styles.smallHint}>{offer.accepting ? 'Accepting rides' : 'Paused'}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.faint} />
                  </View>
                </Card>
              </Pressable>
            ))
          )}

          <Card style={{ gap: 8 }}>
            <Text style={styles.cardTitle}>Rider mode tips</Text>
            <Tip icon="navigate-outline" text="Keep the app open while accepting rides so your route position stays fresh." />
            <Tip icon="people-outline" text="Check the passenger's name, department and rating before accepting." />
            <Tip icon="shield-checkmark-outline" text="Ask for the 4-digit OTP only after you arrive at pickup." />
          </Card>
        </>
      )}

      <Text style={styles.footer}>© OpenStreetMap contributors · Campus Pool demo</Text>
    </Screen>
  );
}

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <View style={styles.step}>
      <View style={styles.stepNumber}>
        <Text style={styles.stepNumberText}>{n}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.stepTitle}>{title}</Text>
        <Text style={styles.smallHint}>{body}</Text>
      </View>
    </View>
  );
}

function Tip({ icon, text }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string }) {
  return (
    <View style={styles.step}>
      <Ionicons name={icon} size={17} color={colors.primary} />
      <Text style={[styles.smallHint, { flex: 1 }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  roleSwitch: { flexDirection: 'row', backgroundColor: '#e8eef6', padding: 4, borderRadius: radius.md, gap: 4 },
  roleItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: radius.sm },
  roleItemActive: { backgroundColor: colors.primary },
  roleText: { fontSize: 13.5, fontWeight: '700', color: colors.muted },
  roleTextActive: { color: '#fff' },
  quickRow: { flexDirection: 'row', gap: 8 },
  walletChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fff',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  walletText: { fontSize: 12, fontWeight: '700', color: colors.primary },
  activeCard: { gap: 8, borderColor: '#bfdbfe', backgroundColor: '#eff6ff' },
  activeTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  activeSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  activeMeta: { fontSize: 11.5, color: colors.muted, flex: 1 },
  whereCard: { gap: 12 },
  whereLabel: { fontSize: 18, fontWeight: '800', color: colors.text, letterSpacing: -0.3 },
  whereInput: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f5f8fc',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  wherePlaceholder: { fontSize: 14, color: colors.faint },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  smallHint: { fontSize: 11.5, color: colors.muted, lineHeight: 16 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  placeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fff',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  placeChipText: { fontSize: 11.5, fontWeight: '600', color: colors.text },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  cardSub: { fontSize: 12, color: colors.muted, marginTop: 2, lineHeight: 17 },
  offerRoute: { fontSize: 14, fontWeight: '700', color: colors.text, flex: 1 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumberText: { fontSize: 11.5, fontWeight: '800', color: colors.primary },
  stepTitle: { fontSize: 12.5, fontWeight: '700', color: colors.text },
  footer: { fontSize: 10, color: colors.faint, textAlign: 'center', marginTop: 8 },
});
