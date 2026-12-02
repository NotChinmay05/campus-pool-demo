import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import type { ProposalSummary } from '@campus-pool/shared';
import { mobileApi } from '../../../lib/endpoints';
import { dateTime, minutes, money } from '../../../lib/format';
import { useLocationWatcher } from '../../../hooks/useLocation';
import { getSocket, subscribe, unsubscribe } from '../../../lib/socket';
import { AppMap } from '../../../components/Map';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Divider,
  EmptyState,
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

export default function OfferDetail() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const offer = useQuery({
    queryKey: ['offer', id],
    queryFn: () => mobileApi.offer(id!),
    enabled: !!id,
    refetchInterval: 20_000,
  });
  const proposals = useQuery({
    queryKey: ['offer-proposals', id],
    queryFn: () => mobileApi.proposalsForOffer(id!),
    enabled: !!id,
    refetchInterval: 8_000,
  });
  const preview = useQuery({
    queryKey: ['offer-preview', offer.data?.start.lat, offer.data?.start.lng, offer.data?.destination.lat, offer.data?.destination.lng],
    queryFn: () => mobileApi.previewRoute(offer.data!.start, offer.data!.destination),
    enabled: !!offer.data,
    staleTime: 120_000,
  });

  const live = offer.data?.accepting && ['ACTIVE', 'PARTIALLY_FILLED'].includes(offer.data.state);
  useLocationWatcher(!!live, 6_000, (coords) => {
    if (!id) return;
    void mobileApi.offerLocation(id, coords.lat, coords.lng).catch(() => undefined);
  });

  useEffect(() => {
    if (!id) return;
    const socket = getSocket();
    subscribe(`offer/${id}`);
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['offer', id] });
      void queryClient.invalidateQueries({ queryKey: ['offer-proposals', id] });
    };
    const events = ['proposal.created', 'proposal.withdrawn', 'offer.state_changed', 'request.state_changed'];
    for (const event of events) socket?.on(event, refresh);
    return () => {
      for (const event of events) socket?.off(event, refresh);
      unsubscribe(`offer/${id}`);
    };
  }, [id, queryClient]);

  const data = offer.data;
  const routePoints = useMemo(
    () => (preview.data?.coordinates ?? []).map((point) => ({ lat: point.lat, lng: point.lng })),
    [preview.data],
  );
  const mapPoints = useMemo(() => {
    if (!data) return [];
    return [
      { lat: data.start.lat, lng: data.start.lng, title: 'Start', color: colors.warning },
      { lat: data.destination.lat, lng: data.destination.lng, title: 'Destination', color: colors.success },
    ];
  }, [data]);

  const setAccepting = (accepting: boolean) =>
    run(accepting ? 'activate' : 'deactivate', async () => {
      if (!id) return;
      if (accepting) await mobileApi.activateOffer(id);
      else await mobileApi.deactivateOffer(id);
      await queryClient.invalidateQueries({ queryKey: ['offer', id] });
      await queryClient.invalidateQueries({ queryKey: ['offers'] });
    });

  const accept = (proposal: ProposalSummary) =>
    run(proposal.proposal_id, async () => {
      const result = await mobileApi.acceptProposal(proposal.proposal_id);
      await queryClient.invalidateQueries({ queryKey: ['offer', id] });
      router.push(`/ride/${result.ride_id}`);
    });

  const reject = (proposal: ProposalSummary) => {
    Alert.alert('Reject this passenger?', 'Rejecting removes this recommendation.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Too far', onPress: () => void rejectWith(proposal, 'too_far') },
      { text: 'Wrong timing', onPress: () => void rejectWith(proposal, 'wrong_timing') },
    ]);
  };

  const rejectWith = (proposal: ProposalSummary, reason: 'too_far' | 'wrong_timing' | 'uncomfortable' | 'other') =>
    run(proposal.proposal_id, async () => {
      await mobileApi.rejectProposal(proposal.proposal_id, reason);
      await queryClient.invalidateQueries({ queryKey: ['offer-proposals', id] });
    });

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  if (!id) {
    return (
      <Screen>
        <Header title="Offer" onBack={() => router.back()} />
        <ErrorText error="Missing offer id" />
      </Screen>
    );
  }

  if (offer.isLoading) {
    return (
      <Screen>
        <Header title="Offer" onBack={() => router.back()} />
        <Loading label="Loading offer…" />
      </Screen>
    );
  }

  if (offer.error || !data) {
    return (
      <Screen>
        <Header title="Offer" onBack={() => router.back()} />
        <ErrorText error={offer.error ?? 'Offer not found'} />
      </Screen>
    );
  }

  const recommendations = proposals.data ?? [];

  return (
    <Screen>
      <Header
        title="Your offer"
        subtitle={`${data.start.label ?? 'Start'} → ${data.destination.label ?? 'Destination'}`}
        onBack={() => router.back()}
        right={<Badge label={data.state} tone={toneForState(data.state)} />}
      />

      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>
              {dateTime(data.depart_time)} · {data.free_seats}/{data.total_seats} seat(s) free
            </Text>
            <Text style={styles.cardSub}>
              Max detour {(data.max_detour_m / 1000).toFixed(1)} km ·{' '}
              {data.preferences.women_only ? 'Women-only' : 'Open matching'}
              {data.preferences.same_department ? ' · Same department' : ''}
            </Text>
          </View>
          <View style={styles.liveDot}>
            <Ionicons
              name={data.accepting ? 'radio-button-on' : 'radio-button-off'}
              size={16}
              color={data.accepting ? colors.success : colors.faint}
            />
            <Text style={[styles.cardSub, { color: data.accepting ? colors.success : colors.faint }]}>
              {data.accepting ? 'Accepting' : 'Paused'}
            </Text>
          </View>
        </View>
        <AppMap points={mapPoints} route={routePoints} height={190} interactive={false} />
        {preview.data ? (
          <Text style={styles.hint}>
            {(preview.data.distance_m / 1000).toFixed(1)} km · about {minutes(preview.data.duration_s)} ·{' '}
            {preview.data.source === 'fallback' ? 'straight-line route' : 'OSRM route'}
          </Text>
        ) : null}
        <View style={styles.buttonRow}>
          {data.accepting ? (
            <Button
              title="Pause matching"
              variant="secondary"
              icon="pause-outline"
              onPress={() => setAccepting(false)}
              loading={busy === 'deactivate'}
              style={{ flex: 1 }}
            />
          ) : (
            <Button
              title="Start matching"
              icon="play-outline"
              onPress={() => setAccepting(true)}
              loading={busy === 'activate'}
              disabled={data.free_seats <= 0}
              style={{ flex: 1 }}
            />
          )}
          <Button title="New offer" icon="add" variant="secondary" onPress={() => router.push('/rider/offer/new')} />
        </View>
        {data.accepting ? (
          <Text style={styles.hint}>
            Keep the app open while accepting so your live route position stays fresh. The matcher checks direction,
            detour and timing.
          </Text>
        ) : (
          <Text style={styles.hint}>Matching is paused. Reactivate when you are ready to take passengers.</Text>
        )}
      </Card>

      <SectionTitle
        right={<Text style={styles.hint}>{recommendations.length} waiting</Text>}
      >
        Passenger recommendations
      </SectionTitle>

      {proposals.isLoading ? <Loading label="Checking matches…" /> : null}
      {proposals.error ? <ErrorText error={proposals.error} /> : null}
      {recommendations.length === 0 ? (
        <EmptyState
          title="No passengers yet"
          hint={
            data.accepting
              ? 'We will show passengers whose trip is on your route and within your detour limit.'
              : 'Start matching to receive passenger recommendations.'
          }
        />
      ) : (
        recommendations.map((proposal) => (
          <Card key={proposal.proposal_id} style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <View style={styles.rowGap}>
                <Avatar name={proposal.passenger.name} size={38} />
                <View>
                  <Text style={styles.cardTitle}>{proposal.passenger.name}</Text>
                  <Text style={styles.cardSub}>
                    {proposal.passenger.department ?? 'Student'}
                    {proposal.passenger.rating ? ` · ${proposal.passenger.rating.toFixed(1)} ★` : ''}
                  </Text>
                </View>
              </View>
              <Badge label={`${money(proposal.fare.amount)} share`} tone="green" />
            </View>

            <View style={styles.routeRow}>
              <View style={styles.nodeLine}>
                <View style={[styles.dot, { backgroundColor: colors.warning }]} />
                <View style={styles.verticalLine} />
                <View style={[styles.dot, { backgroundColor: colors.success }]} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.nodeTitle} numberOfLines={1}>
                  {proposal.pickup.label ?? 'Pickup'} · {Math.round(proposal.walk_to_pickup_m)} m walk
                </Text>
                <Text style={styles.nodeSub}>Pickup in about {minutes(proposal.pickup_eta_s)}</Text>
                <Text style={[styles.nodeTitle, { marginTop: 8 }]} numberOfLines={1}>
                  {proposal.drop.label ?? 'Drop'} · {Math.round(proposal.walk_from_drop_m)} m walk
                </Text>
                <Text style={styles.nodeSub}>
                  {proposal.seats} seat(s) · {Math.round(proposal.detour.distance_m)} m detour ·{' '}
                  {minutes(proposal.detour.duration_s)}
                </Text>
              </View>
            </View>

            <Divider />
            <View style={styles.buttonRow}>
              <Button
                title="Accept"
                icon="checkmark"
                small
                onPress={() => accept(proposal)}
                loading={busy === proposal.proposal_id}
                style={{ flex: 1 }}
              />
              <Button title="Reject" variant="secondary" small onPress={() => reject(proposal)} />
            </View>
          </Card>
        ))
      )}

      {error ? <ErrorText error={error} /> : null}

      <Notice tone="info">
        A passenger is only confirmed after your accept call wins the seat atomically. The app opens the live ride
        screen and only then should you begin pickup.
      </Notice>
      <Text style={styles.footer}>© OpenStreetMap contributors · Campus Pool demo</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  cardSub: { fontSize: 11.5, color: colors.muted, marginTop: 2, lineHeight: 16 },
  hint: { fontSize: 11, color: colors.muted, lineHeight: 16 },
  liveDot: { alignItems: 'center', gap: 2 },
  buttonRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  routeRow: { flexDirection: 'row', gap: 10 },
  nodeLine: { width: 14, alignItems: 'center', paddingTop: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  verticalLine: { width: 2, flex: 1, backgroundColor: colors.border, marginVertical: 2 },
  nodeTitle: { fontSize: 12.5, fontWeight: '700', color: colors.text },
  nodeSub: { fontSize: 10.5, color: colors.muted, marginTop: 1 },
  footer: { fontSize: 10, color: colors.faint, textAlign: 'center' },
});
