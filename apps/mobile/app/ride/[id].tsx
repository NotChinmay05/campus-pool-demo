import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../../lib/endpoints';
import { money, minutes, time } from '../../lib/format';
import { useCurrentLocation, useLocationWatcher } from '../../hooks/useLocation';
import { getSocket, subscribe, unsubscribe } from '../../lib/socket';
import { useAuth } from '../../store/auth';
import { AppMap } from '../../components/Map';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Divider,
  ErrorText,
  Header,
  Loading,
  Notice,
  Screen,
  SectionTitle,
  colors,
  radius,
  toneForState,
} from '../../components/ui';

const STATE_COPY: Record<string, { title: string; body: string }> = {
  PICKUP_PENDING: {
    title: 'Rider is on the way',
    body: 'Confirm the rider name and vehicle plate before boarding. Share the OTP only at pickup.',
  },
  ARRIVED: {
    title: 'At the pickup point',
    body: 'The rider has arrived. Verify the plate and rider, then start the trip with the 4-digit code.',
  },
  IN_PROGRESS: {
    title: 'Trip in progress',
    body: 'Your live position is shared with your co-passenger and campus safety while the trip is active.',
  },
  COMPLETED: { title: 'Trip completed', body: 'The fare has been settled from the passenger wallet.' },
  CANCELLED: { title: 'Ride cancelled', body: 'No fare was charged. You can request a new pooled ride anytime.' },
  INTERRUPTED: { title: 'Trip ended early', body: 'The fare was recalculated for the distance actually travelled.' },
  DISPUTED: { title: 'Ride under review', body: 'Campus safety is reviewing this trip.' },
};

export default function RideScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { coords } = useCurrentLocation();
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [messageBody, setMessageBody] = useState('');
  const [sosIncident, setSosIncident] = useState<string | null>(null);

  const ride = useQuery({
    queryKey: ['ride', id],
    queryFn: () => mobileApi.ride(id!),
    enabled: !!id,
    refetchInterval: 10_000,
  });

  const active = !!ride.data && ['PICKUP_PENDING', 'ARRIVED', 'IN_PROGRESS'].includes(ride.data.state);
  const track = useQuery({
    queryKey: ['ride-track', id],
    queryFn: () => mobileApi.track(id!),
    enabled: !!id && active,
    refetchInterval: 4_000,
  });
  const messages = useQuery({
    queryKey: ['ride-messages', id],
    queryFn: () => mobileApi.messages(id!),
    enabled: !!id,
    refetchInterval: chatOpen ? 5_000 : 20_000,
  });
  const preview = useQuery({
    queryKey: ['ride-preview', ride.data?.pickup.lat, ride.data?.pickup.lng, ride.data?.drop.lat, ride.data?.drop.lng],
    queryFn: () => mobileApi.previewRoute(ride.data!.pickup, ride.data!.drop),
    enabled: !!ride.data,
    staleTime: 120_000,
  });

  const isRider = ride.data?.role === 'rider';
  useLocationWatcher(isRider && active, 4_000, (position) => {
    if (!id) return;
    void mobileApi
      .sendLocations(id, [
        {
          lat: position.lat,
          lng: position.lng,
          speed: position.speed,
          heading: position.heading,
          ts: new Date().toISOString(),
        },
      ])
      .catch(() => undefined);
  });

  useEffect(() => {
    if (!id) return;
    const socket = getSocket();
    subscribe(`ride/${id}`);
    const refreshRide = () => {
      void queryClient.invalidateQueries({ queryKey: ['ride', id] });
      void queryClient.invalidateQueries({ queryKey: ['ride-track', id] });
    };
    const refreshMessages = () => void queryClient.invalidateQueries({ queryKey: ['ride-messages', id] });
    const events: Array<[string, () => void]> = [
      ['ride.state_changed', refreshRide],
      ['ride.location', () => void queryClient.invalidateQueries({ queryKey: ['ride-track', id] })],
      ['ride.eta_updated', () => void queryClient.invalidateQueries({ queryKey: ['ride-track', id] })],
      ['ride.deviation', refreshRide],
      ['ride.message', refreshMessages],
      ['sos.created', refreshRide],
    ];
    for (const [event, handler] of events) socket?.on(event, handler);
    return () => {
      for (const [event, handler] of events) socket?.off(event, handler);
      unsubscribe(`ride/${id}`);
    };
  }, [id, queryClient]);

  const data = ride.data;
  const copy = STATE_COPY[data?.state ?? 'PICKUP_PENDING'] ?? STATE_COPY.PICKUP_PENDING;

  const routePoints = useMemo(
    () => (preview.data?.coordinates ?? []).map((point) => ({ lat: point.lat, lng: point.lng })),
    [preview.data],
  );
  const mapPoints = useMemo(() => {
    if (!data) return [];
    const points = [
      { lat: data.pickup.lat, lng: data.pickup.lng, title: 'Pickup', color: colors.warning },
      { lat: data.drop.lat, lng: data.drop.lng, title: 'Drop', color: colors.success },
    ];
    if (track.data?.position) {
      points.push({
        lat: track.data.position.lat,
        lng: track.data.position.lng,
        title: data.role === 'rider' ? 'You' : 'Rider',
        color: colors.primary,
      });
    }
    return points;
  }, [data, track.data]);

  async function run(key: string, fn: () => Promise<void>, successMessage?: string) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      if (successMessage) Alert.alert('Done', successMessage);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  const refresh = async () => {
    if (!id) return;
    await queryClient.invalidateQueries({ queryKey: ['ride', id] });
    await queryClient.invalidateQueries({ queryKey: ['ride-track', id] });
    await queryClient.invalidateQueries({ queryKey: ['active-rides'] });
    await queryClient.invalidateQueries({ queryKey: ['wallet'] });
  };

  const arrived = () =>
    run('arrived', async () => {
      await mobileApi.arrived(id!);
      await refresh();
    });

  const start = () =>
    run('start', async () => {
      if (!/^\d{4}$/.test(otp.trim())) {
        throw new Error('Enter the 4-digit pickup code from the passenger.');
      }
      await mobileApi.startRide(id!, otp.trim());
      setOtp('');
      await refresh();
    });

  const complete = () => {
    Alert.alert('Complete this trip?', 'The passenger wallet will be charged and the rider wallet credited.', [
      { text: 'Not yet', style: 'cancel' },
      {
        text: 'Complete ride',
        onPress: () =>
          void run('complete', async () => {
            await mobileApi.completeRide(id!, preview.data?.distance_m ?? data?.distance_m ?? undefined);
            await refresh();
            router.replace(`/ride/receipt/${id}`);
          }),
      },
    ]);
  };

  const cancel = () => {
    Alert.alert('Cancel this ride?', 'This cannot be undone. The other person will be notified.', [
      { text: 'Keep ride', style: 'cancel' },
      {
        text: 'Cancel ride',
        style: 'destructive',
        onPress: () =>
          void run('cancel', async () => {
            await mobileApi.cancelRide(id!, 'Cancelled from the mobile app');
            await refresh();
            router.replace('/tabs/rides');
          }),
      },
    ]);
  };

  const share = () =>
    run('share', async () => {
      const result = await mobileApi.shareRide(id!);
      await Share.share({
        title: 'Track my Campus Pool ride',
        message: `Track my live Campus Pool trip: ${result.url}\nExpires ${new Date(result.expires_at).toLocaleString()}.`,
        url: result.url,
      });
    });

  const sos = () => {
    Alert.alert(
      'Raise SOS?',
      'Campus safety is alerted immediately with your live location and trip details. Use only for a real emergency.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Raise SOS',
          style: 'destructive',
          onPress: () =>
            void run('sos', async () => {
              const location = coords ?? data?.pickup ?? { lat: 12.9141, lng: 77.6101 };
              const result = await mobileApi.sos(id, { lat: location.lat, lng: location.lng }, 'loud');
              setSosIncident(result.incident_id);
              Alert.alert(
                'SOS raised',
                `Campus safety has your location. Incident ${result.incident_id}.\n\nDEMO-STUB: no real emergency service was contacted.`,
              );
            }),
        },
      ],
    );
  };

  const sendMessage = () =>
    run('message', async () => {
      const body = messageBody.trim();
      if (!body) return;
      await mobileApi.sendMessage(id!, body);
      setMessageBody('');
      await queryClient.invalidateQueries({ queryKey: ['ride-messages', id] });
    });

  if (!id) {
    return (
      <Screen>
        <Header title="Ride" onBack={() => router.back()} />
        <ErrorText error="Missing ride id" />
      </Screen>
    );
  }

  if (ride.isLoading) {
    return (
      <Screen>
        <Header title="Ride" onBack={() => router.back()} />
        <Loading label="Loading your trip…" />
      </Screen>
    );
  }

  if (ride.error || !data) {
    return (
      <Screen>
        <Header title="Ride" onBack={() => router.back()} />
        <ErrorText error={ride.error ?? 'Ride not found'} />
      </Screen>
    );
  }

  const other = isRider ? data.passenger : data.rider;
  const eta = track.data?.eta_s ?? data.eta_s;
  const finished = ['COMPLETED', 'CANCELLED', 'INTERRUPTED', 'DISPUTED'].includes(data.state);

  return (
    <Screen>
      <Header
        title={copy.title}
        subtitle={`${data.pickup.label ?? 'Pickup'} → ${data.drop.label ?? 'Drop'}`}
        onBack={() => router.replace('/tabs/home')}
        right={<Badge label={data.state} tone={toneForState(data.state)} />}
      />

      <Card style={{ gap: 8 }}>
        <Text style={styles.stateBody}>{copy.body}</Text>
        {active ? (
          <View style={styles.metricRow}>
            <Metric label="ETA" value={minutes(eta)} icon="time-outline" />
            <Metric
              label="Live link"
              value={track.data?.connection === 'ok' ? 'Strong' : track.data?.connection === 'weak' ? 'Weak' : 'No data'}
              icon="radio-outline"
            />
            <Metric label="Fare" value={money(data.fare_final ?? data.fare_locked)} icon="cash-outline" />
          </View>
        ) : null}
        {sosIncident ? (
          <Notice tone="danger">
            SOS active · incident {sosIncident}. Campus safety can see your live location. Stay on this screen if it is
            safe to do so.
          </Notice>
        ) : null}
      </Card>

      <AppMap points={mapPoints} route={routePoints} height={220} interactive={false} />

      {data.state === 'COMPLETED' || data.state === 'INTERRUPTED' ? (
        <Card style={{ gap: 10 }}>
          <View style={styles.rowBetween}>
            <View>
              <Text style={styles.cardTitle}>Fare settled</Text>
              <Text style={styles.cardSub}>{money(data.fare_final ?? data.fare_locked)} from the passenger wallet</Text>
            </View>
            <Badge label={data.state} tone={toneForState(data.state)} />
          </View>
          <Button title="View receipt and rate" icon="receipt-outline" onPress={() => router.replace(`/ride/receipt/${id}`)} />
        </Card>
      ) : null}

      {data.state === 'CANCELLED' ? (
        <Notice tone="warning">This ride was cancelled. No fare was charged.</Notice>
      ) : null}

      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <View style={styles.rowGap}>
            <Avatar name={other.name} size={42} />
            <View>
              <Text style={styles.cardTitle}>{other.name}</Text>
              <Text style={styles.cardSub}>
                {isRider ? 'Passenger' : 'Rider'} · {other.department ?? 'Verified student'}
                {other.rating ? ` · ${other.rating.toFixed(1)} ★` : ''}
              </Text>
            </View>
          </View>
          <Badge label={other.verified === false ? 'Unverified' : 'Verified'} tone={other.verified === false ? 'amber' : 'green'} />
        </View>
        <Divider />
        <View style={styles.rowBetween}>
          <View style={styles.rowGap}>
            <Ionicons name="car-sport-outline" size={20} color={colors.primary} />
            <View>
              <Text style={styles.cardTitle}>
                {data.vehicle.make_model} · {data.vehicle.colour}
              </Text>
              <Text style={styles.cardSub}>{data.vehicle.plate}</Text>
            </View>
          </View>
          <Badge label={data.vehicle.type === 'TWO_WHEELER' ? 'Two-wheeler' : 'Car'} tone="blue" />
        </View>
        {other.phone_masked ? <Text style={styles.hint}>Contact: {other.phone_masked} (masked)</Text> : null}
      </Card>

      {data.role === 'passenger' && (data.state === 'PICKUP_PENDING' || data.state === 'ARRIVED') ? (
        <Card style={styles.otpCard}>
          <Text style={styles.otpLabel}>Pickup code</Text>
          <View style={styles.otpRow}>
            {(data.otp ?? '----').split('').map((digit, index) => (
              <View key={`${digit}-${index}`} style={styles.otpDigit}>
                <Text style={styles.otpDigitText}>{digit}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.otpHint}>
            Share these 4 digits only after the rider says your name and the plate matches. Never share them in chat.
          </Text>
        </Card>
      ) : null}

      {data.role === 'rider' ? (
        <Card style={{ gap: 12 }}>
          <Text style={styles.cardTitle}>Rider controls</Text>
          {data.state === 'PICKUP_PENDING' ? (
            <Button title="I have arrived at pickup" icon="location-outline" onPress={arrived} loading={busy === 'arrived'} />
          ) : null}
          {data.state === 'ARRIVED' ? (
            <>
              <Text style={styles.cardSub}>Ask the passenger for their 4-digit pickup code before starting.</Text>
              <TextInput
                value={otp}
                onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, 4))}
                keyboardType="number-pad"
                placeholder="4-digit code"
                placeholderTextColor={colors.faint}
                style={styles.otpInput}
                maxLength={4}
              />
              <Button title="Verify code and start ride" icon="play" onPress={start} loading={busy === 'start'} disabled={otp.length !== 4} />
            </>
          ) : null}
          {data.state === 'IN_PROGRESS' ? (
            <Button title="Complete trip" icon="checkmark-done" variant="success" onPress={complete} loading={busy === 'complete'} />
          ) : null}
          {!finished ? <Button title="Cancel ride" variant="danger" onPress={cancel} loading={busy === 'cancel'} /> : null}
        </Card>
      ) : null}

      {data.role === 'passenger' && !finished ? (
        <Button title="Cancel ride" variant="danger" onPress={cancel} loading={busy === 'cancel'} />
      ) : null}

      {error ? <ErrorText error={error} /> : null}

      <SectionTitle>Safety and contact</SectionTitle>
      <View style={styles.actionGrid}>
        <ActionTile icon="chatbubble-ellipses-outline" label="Message" onPress={() => setChatOpen((v) => !v)} active={chatOpen} />
        <ActionTile icon="share-social-outline" label="Share live trip" onPress={share} />
        <ActionTile icon="call-outline" label="Masked call" onPress={() => Alert.alert('Masked calling', 'DEMO-STUB: telephony is not configured. Use in-ride chat instead.')} />
        <ActionTile icon="warning-outline" label="SOS" onPress={sos} danger loading={busy === 'sos'} />
      </View>

      {chatOpen ? (
        <Card style={{ gap: 10 }}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>In-ride chat</Text>
            <Pressable onPress={() => setChatOpen(false)} hitSlop={10}>
              <Ionicons name="close" size={18} color={colors.muted} />
            </Pressable>
          </View>
          {(messages.data ?? []).length === 0 ? (
            <Text style={styles.hint}>No messages yet. Share pickup details without sending your OTP.</Text>
          ) : (
            (messages.data ?? []).map((message) => {
              const mine = message.sender_id === user?.id;
              return (
                <View key={message.id} style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOther]}>
                  <Text style={[styles.bubbleText, mine ? styles.bubbleTextMine : null]}>{message.body}</Text>
                  <Text style={[styles.bubbleTime, mine ? styles.bubbleTimeMine : null]}>{time(message.created_at)}</Text>
                </View>
              );
            })
          )}
          <View style={styles.chatInputRow}>
            <TextInput
              value={messageBody}
              onChangeText={setMessageBody}
              placeholder="Write a message…"
              placeholderTextColor={colors.faint}
              style={styles.chatInput}
              maxLength={1000}
              editable={!finished}
            />
            <Pressable
              onPress={sendMessage}
              disabled={!messageBody.trim() || busy === 'message' || finished}
              style={[styles.sendButton, (!messageBody.trim() || finished) && styles.sendButtonDisabled]}
            >
              <Ionicons name="send" size={17} color="#fff" />
            </Pressable>
          </View>
          <Text style={styles.hint}>Never send your pickup OTP in chat. The rider must ask for it in person.</Text>
        </Card>
      ) : null}

      <Notice tone="info">
        Trip data is retained for campus safety. DEMO-STUB: documents, OTP delivery and telephony are simulated; only use
        demo accounts and data.
      </Notice>
      <Text style={styles.footer}>
        Created {time(data.created_at)} · © OpenStreetMap contributors
      </Text>
    </Screen>
  );
}

function Metric({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
}) {
  return (
    <View style={styles.metric}>
      <Ionicons name={icon} size={15} color={colors.primary} />
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

function ActionTile({
  icon,
  label,
  onPress,
  danger,
  active,
  loading,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  danger?: boolean;
  active?: boolean;
  loading?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      style={[
        styles.actionTile,
        active ? styles.actionTileActive : null,
        danger ? styles.actionTileDanger : null,
      ]}
    >
      <Ionicons name={icon} size={20} color={danger ? colors.danger : colors.primary} />
      <Text style={[styles.actionLabel, danger ? { color: colors.danger } : null]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  cardSub: { fontSize: 11.5, color: colors.muted, marginTop: 2, lineHeight: 16 },
  stateBody: { fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  hint: { fontSize: 10.5, color: colors.muted, lineHeight: 15 },
  metricRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  metric: {
    flex: 1,
    backgroundColor: '#f5f8fc',
    borderRadius: radius.md,
    padding: 9,
    alignItems: 'center',
    gap: 2,
  },
  metricValue: { fontSize: 13, fontWeight: '800', color: colors.text },
  metricLabel: { fontSize: 9.5, color: colors.faint, textTransform: 'uppercase', letterSpacing: 0.5 },
  otpCard: { alignItems: 'center', gap: 8, backgroundColor: '#f0f7ff', borderColor: '#bfdbfe' },
  otpLabel: { fontSize: 11, fontWeight: '700', color: colors.primary, textTransform: 'uppercase', letterSpacing: 1 },
  otpRow: { flexDirection: 'row', gap: 8 },
  otpDigit: {
    width: 46,
    height: 54,
    borderRadius: radius.sm,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpDigitText: { fontSize: 26, fontWeight: '800', color: colors.primaryDark },
  otpHint: { fontSize: 10.5, color: colors.muted, textAlign: 'center', lineHeight: 15 },
  otpInput: {
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#fff',
    textAlign: 'center',
    fontSize: 22,
    letterSpacing: 8,
    fontWeight: '700',
    color: colors.text,
  },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionTile: {
    width: '48%',
    backgroundColor: '#fff',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 6,
  },
  actionTileActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  actionTileDanger: { backgroundColor: colors.dangerSoft, borderColor: '#fecaca' },
  actionLabel: { fontSize: 11.5, fontWeight: '700', color: colors.text },
  bubble: { maxWidth: '86%', borderRadius: radius.md, paddingHorizontal: 11, paddingVertical: 8 },
  bubbleMine: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  bubbleOther: { alignSelf: 'flex-start', backgroundColor: '#f1f5f9' },
  bubbleText: { fontSize: 13, color: colors.text, lineHeight: 18 },
  bubbleTextMine: { color: '#fff' },
  bubbleTime: { fontSize: 9, color: colors.faint, marginTop: 3 },
  bubbleTimeMine: { color: '#dbeafe' },
  chatInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chatInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    fontSize: 13.5,
    color: colors.text,
    backgroundColor: '#fff',
  },
  sendButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: { opacity: 0.4 },
  footer: { fontSize: 10, color: colors.faint, textAlign: 'center' },
});
