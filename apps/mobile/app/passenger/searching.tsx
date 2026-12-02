import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../../lib/endpoints';
import { countdown, money } from '../../lib/format';
import { getSocket, subscribe, unsubscribe } from '../../lib/socket';
import {
  Badge,
  Button,
  Card,
  ErrorText,
  Header,
  Loading,
  Notice,
  Screen,
  colors,
  radius,
  toneForState,
} from '../../components/ui';

export default function Searching() {
  const params = useLocalSearchParams<{ requestId?: string }>();
  const requestId = Array.isArray(params.requestId) ? params.requestId[0] : params.requestId;
  const queryClient = useQueryClient();
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const request = useQuery({
    queryKey: ['request', requestId],
    queryFn: () => mobileApi.request(requestId!),
    enabled: !!requestId,
    refetchInterval: 3_000,
  });

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!requestId) return;
    const socket = getSocket();
    subscribe(`request/${requestId}`);
    const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['request', requestId] });
    const events = ['request.proposed_count', 'request.state_changed', 'request.accepted', 'request.widened', 'request.expired'];
    for (const event of events) socket?.on(event, invalidate);
    return () => {
      for (const event of events) socket?.off(event, invalidate);
      unsubscribe(`request/${requestId}`);
    };
  }, [requestId, queryClient]);

  useEffect(() => {
    const data = request.data;
    if (!data) return;
    if (data.ride_id && ['PICKUP_PENDING', 'ACCEPTED', 'ARRIVED', 'IN_PROGRESS'].includes(data.state)) {
      router.replace(`/ride/${data.ride_id}`);
    }
  }, [request.data]);

  const cancel = () => {
    if (!requestId) return;
    Alert.alert('Cancel request?', 'Riders will no longer see this request.', [
      { text: 'Keep searching', style: 'cancel' },
      {
        text: 'Cancel request',
        style: 'destructive',
        onPress: async () => {
          try {
            await mobileApi.cancelRequest(requestId);
            router.replace('/tabs/home');
          } catch (err) {
            setError(err);
          }
        },
      },
    ]);
  };

  const widen = async () => {
    if (!requestId) return;
    setBusy(true);
    setError(null);
    try {
      await mobileApi.widenRequest(requestId);
      await request.refetch();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const data = request.data;
  const remaining = data?.valid_until ? new Date(data.valid_until).getTime() - now : 0;
  const expired = data?.state === 'EXPIRED' || (data?.valid_until ? remaining <= 0 : false);
  const searching = data ? ['SEARCHING', 'OFFERED'].includes(data.state) : true;
  const proposalCount = data?.proposed_count ?? 0;

  return (
    <Screen>
      <Header title="Finding your ride" onBack={() => router.back()} />

      {request.error ? <ErrorText error={request.error} /> : null}
      {request.isLoading || !data ? (
        <Loading label="Loading request…" />
      ) : (
        <>
          <Card style={styles.hero}>
            <View style={[styles.pulse, expired ? styles.pulseExpired : null]}>
              <Ionicons name={expired ? 'time-outline' : 'search'} size={26} color={expired ? colors.warning : colors.primary} />
            </View>
            <Text style={styles.heroTitle}>
              {expired ? 'Search window ended' : proposalCount > 0 ? 'Riders are interested' : 'Scanning rides on your route'}
            </Text>
            <Text style={styles.heroSub}>
              {expired
                ? 'Widen the search or cancel and try a different time.'
                : proposalCount > 0
                  ? `${proposalCount} rider(s) received your request. Waiting for one to accept.`
                  : 'We are checking direction, timing and detour before showing your request to riders.'}
            </Text>
            {searching ? (
              <View style={styles.timer}>
                <Text style={styles.timerValue}>{countdown(remaining)}</Text>
                <Text style={styles.timerLabel}>left in this search window</Text>
              </View>
            ) : null}
            <Badge label={data.state} tone={toneForState(data.state)} />
          </Card>

          <Card style={{ gap: 10 }}>
            <Row icon="location-outline" label="Pickup" value={data.pickup.label ?? `${data.pickup.lat.toFixed(4)}, ${data.pickup.lng.toFixed(4)}`} />
            <Row icon="flag-outline" label="Drop" value={data.drop.label ?? `${data.drop.lat.toFixed(4)}, ${data.drop.lng.toFixed(4)}`} />
            <Row icon="people-outline" label="Seats" value={String(data.seats)} />
            {data.fare_estimate ? (
              <Row
                icon="cash-outline"
                label="Fare range"
                value={`${money(data.fare_estimate.min)} – ${money(data.fare_estimate.max)}`}
              />
            ) : null}
          </Card>

          {proposalCount === 0 && !expired ? (
            <Notice>
              No rider has responded yet. Keep the app open — the moment a rider accepts, this screen opens the live
              trip automatically.
            </Notice>
          ) : null}

          {expired ? (
            <Notice tone="warning">
              This search expired. Widen the radius and time margin, or cancel and request again.
            </Notice>
          ) : null}

          {error ? <ErrorText error={error} /> : null}

          <Button
            title={data.widening_level >= 5 ? 'Maximum search width reached' : 'Widen search'}
            icon="expand-outline"
            variant="secondary"
            onPress={widen}
            loading={busy}
            disabled={data.widening_level >= 5}
          />
          <Button title="Cancel request" variant="danger" onPress={cancel} />
        </>
      )}
    </Screen>
  );
}

function Row({ icon, label, value }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={17} color={colors.primary} />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 8, paddingVertical: 24, paddingHorizontal: 20 },
  pulse: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseExpired: { backgroundColor: colors.warningSoft },
  heroTitle: { fontSize: 19, fontWeight: '800', color: colors.text, textAlign: 'center' },
  heroSub: { fontSize: 12.5, color: colors.muted, textAlign: 'center', lineHeight: 18 },
  timer: { alignItems: 'center', marginVertical: 4 },
  timerValue: { fontSize: 34, fontWeight: '800', color: colors.primary, letterSpacing: -1 },
  timerLabel: { fontSize: 10.5, color: colors.faint, textTransform: 'uppercase', letterSpacing: 0.8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowLabel: { fontSize: 11.5, color: colors.muted, width: 66 },
  rowValue: { flex: 1, fontSize: 12.5, fontWeight: '600', color: colors.text, textAlign: 'right' },
});
