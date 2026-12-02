import React, { useEffect, useState } from 'react';
import { Alert, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../../lib/endpoints';
import { dateTime, money } from '../../lib/format';
import { getSocket } from '../../lib/socket';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorText,
  Header,
  Loading,
  Notice,
  Screen,
  SectionTitle,
  colors,
  radius,
} from '../../components/ui';

const TOPUPS = [10000, 25000, 50000];

export default function WalletTab() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const wallet = useQuery({ queryKey: ['wallet'], queryFn: mobileApi.wallet, refetchInterval: 30_000 });

  useEffect(() => {
    const socket = getSocket();
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ['wallet'] });
    socket?.on('wallet.updated', refresh);
    return () => {
      socket?.off('wallet.updated', refresh);
    };
  }, [queryClient]);

  const topup = (amount: number) => {
    Alert.alert(
      `Add ${money(amount)}?`,
      'This is a simulated wallet top-up. No payment provider or real money is involved.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Add money',
          onPress: async () => {
            setBusy(amount);
            setError(null);
            try {
              await mobileApi.topup(amount);
              await queryClient.invalidateQueries({ queryKey: ['wallet'] });
              Alert.alert('Wallet topped up', `${money(amount)} was added to your demo wallet.`);
            } catch (err) {
              setError(err);
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  const data = wallet.data;
  const entries = data?.entries ?? [];

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={wallet.isRefetching}
          onRefresh={() => void wallet.refetch()}
          tintColor={colors.primary}
        />
      }
    >
      <Header title="Wallet" subtitle="Simulated double-entry ledger for pooled ride fares." />

      {wallet.isLoading ? <Loading label="Loading wallet…" /> : null}
      {wallet.error ? <ErrorText error={wallet.error} /> : null}

      {data ? (
        <Card style={styles.balanceCard}>
          <View style={styles.rowBetween}>
            <View style={styles.rowGap}>
              <View style={styles.walletIcon}>
                <Ionicons name="wallet" size={22} color="#fff" />
              </View>
              <View>
                <Text style={styles.balanceLabel}>Available balance</Text>
                <Text style={styles.balanceValue}>{money(data.balance)}</Text>
              </View>
            </View>
            <Badge label={data.currency} tone="blue" />
          </View>
          <View style={styles.holdRow}>
            <Ionicons name="lock-closed-outline" size={13} color="#c7ddf3" />
            <Text style={styles.holdText}>
              {data.holds > 0 ? `${money(data.holds)} on hold` : 'No funds on hold'} · {entries.length} recent entries
            </Text>
          </View>
        </Card>
      ) : null}

      <SectionTitle>Add demo money</SectionTitle>
      <View style={styles.topupRow}>
        {TOPUPS.map((amount) => (
          <Pressable
            key={amount}
            onPress={() => topup(amount)}
            disabled={busy !== null}
            style={[styles.topupButton, busy === amount && styles.topupBusy]}
          >
            <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
            <Text style={styles.topupText}>{money(amount)}</Text>
          </Pressable>
        ))}
      </View>

      <SectionTitle right={<Text style={styles.hint}>Latest 20</Text>}>Activity</SectionTitle>
      {entries.length === 0 && data ? (
        <EmptyState title="No wallet activity yet" hint="Top up or complete a pooled ride to see ledger entries." />
      ) : null}
      <View style={styles.entryList}>
        {entries.map((entry) => {
          const credit = entry.direction === 'CREDIT';
          return (
            <View key={entry.id} style={styles.entryRow}>
              <View style={[styles.entryIcon, credit ? styles.entryIconCredit : styles.entryIconDebit]}>
                <Ionicons
                  name={credit ? 'arrow-down' : 'arrow-up'}
                  size={16}
                  color={credit ? colors.success : colors.danger}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.entryTitle} numberOfLines={1}>
                  {entry.description ?? entry.type.replaceAll('_', ' ')}
                </Text>
                <Text style={styles.entrySub}>
                  {dateTime(entry.created_at)} · {entry.status}
                  {entry.ride_id ? ` · ${entry.ride_id}` : ''}
                </Text>
              </View>
              <Text style={[styles.entryAmount, { color: credit ? colors.success : colors.text }]}>
                {credit ? '+' : '−'}
                {money(entry.amount)}
              </Text>
            </View>
          );
        })}
      </View>

      {error ? <ErrorText error={error} /> : null}

      <Notice tone="info">
        DEMO-STUB: card payments, payouts and UPI are out of scope. Top-ups are simulated credits, and ride settlement
        uses the same double-entry ledger as the server tests.
      </Notice>
      <Button title="Book a pooled ride" icon="navigate-outline" onPress={() => router.push('/passenger/request')} />
      <Button title="View rider offers" variant="secondary" onPress={() => router.push('/tabs/home')} />
      <Text style={styles.footer}>TODO(config): replace demo top-up limits with the campus finance policy.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  balanceCard: { backgroundColor: colors.primaryDark, borderColor: colors.primaryDark, gap: 12 },
  walletIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceLabel: { fontSize: 10.5, color: '#c7ddf3', fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 },
  balanceValue: { fontSize: 32, fontWeight: '800', color: '#fff', letterSpacing: -0.8, marginTop: 2 },
  holdRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  holdText: { fontSize: 10.5, color: '#c7ddf3' },
  topupRow: { flexDirection: 'row', gap: 8 },
  topupButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#fff',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
  },
  topupBusy: { opacity: 0.5 },
  topupText: { fontSize: 13, fontWeight: '800', color: colors.primary },
  hint: { fontSize: 10.5, color: colors.muted },
  entryList: { backgroundColor: '#fff', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  entryIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  entryIconCredit: { backgroundColor: colors.successSoft },
  entryIconDebit: { backgroundColor: colors.dangerSoft },
  entryTitle: { fontSize: 12.5, fontWeight: '700', color: colors.text },
  entrySub: { fontSize: 10, color: colors.muted, marginTop: 2 },
  entryAmount: { fontSize: 13, fontWeight: '800' },
  footer: { fontSize: 10, color: colors.faint, textAlign: 'center' },
});
