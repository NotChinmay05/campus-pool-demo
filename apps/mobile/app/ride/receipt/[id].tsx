import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../../../lib/endpoints';
import { dateTime, money } from '../../../lib/format';
import {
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
} from '../../../components/ui';

const TAGS = ['Safe driving', 'On time', 'Friendly', 'Clean vehicle', 'Good route', 'Respectful'];

export default function ReceiptScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [rated, setRated] = useState(false);

  const receipt = useQuery({
    queryKey: ['receipt', id],
    queryFn: () => mobileApi.receipt(id!),
    enabled: !!id,
    retry: 0,
  });

  const toggleTag = (tag: string) =>
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));

  const submitRating = async () => {
    if (!id || stars === 0) {
      Alert.alert('Add a rating', 'Choose 1 to 5 stars before submitting.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await mobileApi.rate(id, stars, tags, comment.trim() || undefined);
      setRated(true);
      Alert.alert('Thanks for the feedback', 'Your rating helps keep campus rides safe and reliable.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (!id) {
    return (
      <Screen>
        <Header title="Receipt" onBack={() => router.back()} />
        <ErrorText error="Missing ride id" />
      </Screen>
    );
  }

  if (receipt.isLoading) {
    return (
      <Screen>
        <Header title="Receipt" onBack={() => router.back()} />
        <Loading label="Preparing receipt…" />
      </Screen>
    );
  }

  if (receipt.error || !receipt.data) {
    return (
      <Screen>
        <Header title="Receipt" onBack={() => router.back()} />
        <ErrorText error={receipt.error ?? 'Receipt unavailable'} />
        <Button title="Back to rides" variant="secondary" onPress={() => router.replace('/tabs/rides')} />
      </Screen>
    );
  }

  const data = receipt.data;

  return (
    <Screen>
      <Header title="Trip receipt" subtitle="Cost-sharing fare, settled from your wallet." onBack={() => router.back()} />

      <Card style={styles.totalCard}>
        <View style={styles.receiptIcon}>
          <Ionicons name="checkmark-done" size={28} color={colors.success} />
        </View>
        <Text style={styles.totalLabel}>Total fare</Text>
        <Text style={styles.totalValue}>{money(data.fare_final)}</Text>
        <Badge label={data.paid_at ? 'PAID' : 'SETTLED'} tone="green" />
        <Text style={styles.hint}>
          {data.passenger ?? 'Passenger'} · {data.rider ?? 'Rider'}
        </Text>
      </Card>

      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Fare breakdown</Text>
          <Text style={styles.hint}>{data.currency}</Text>
        </View>
        <Divider />
        {data.breakdown.map((line, index) => (
          <View key={`${line.label}-${index}`} style={styles.rowBetween}>
            <Text style={styles.lineLabel}>{line.label}</Text>
            <Text style={[styles.lineValue, line.amount < 0 ? { color: colors.muted } : null]}>
              {money(line.amount)}
            </Text>
          </View>
        ))}
        <Divider />
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Paid</Text>
          <Text style={styles.cardTitle}>{money(data.fare_final)}</Text>
        </View>
        <View style={styles.rowBetween}>
          <Text style={styles.hint}>Settled at</Text>
          <Text style={styles.hint}>{dateTime(data.paid_at)}</Text>
        </View>
      </Card>

      <Notice tone="info">
        All money movements are simulated double-entry ledger entries in this demo. No real payment was taken.
      </Notice>

      <SectionTitle>Rate this ride</SectionTitle>
      {rated ? (
        <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 22 }}>
          <Ionicons name="heart" size={28} color={colors.danger} />
          <Text style={styles.cardTitle}>Rating submitted</Text>
          <Text style={styles.hint}>Thanks for helping the campus community travel safely.</Text>
        </Card>
      ) : (
        <Card style={{ gap: 14 }}>
          <Text style={styles.hint}>Your rating is visible to the other person as an average, not as an individual score.</Text>
          <View style={styles.starRow}>
            {[1, 2, 3, 4, 5].map((value) => (
              <Pressable key={value} onPress={() => setStars(value)} hitSlop={6}>
                <Ionicons
                  name={value <= stars ? 'star' : 'star-outline'}
                  size={34}
                  color={value <= stars ? '#f59e0b' : colors.faint}
                />
              </Pressable>
            ))}
          </View>
          <View style={styles.tagWrap}>
            {TAGS.map((tag) => {
              const active = tags.includes(tag);
              return (
                <Pressable
                  key={tag}
                  onPress={() => toggleTag(tag)}
                  style={[styles.tag, active ? styles.tagActive : null]}
                >
                  <Text style={[styles.tagText, active ? styles.tagTextActive : null]}>{tag}</Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput
            value={comment}
            onChangeText={setComment}
            placeholder="Add a short comment (optional)"
            placeholderTextColor={colors.faint}
            style={styles.comment}
            maxLength={500}
            multiline
          />
          {error ? <ErrorText error={error} /> : null}
          <Button title="Submit rating" icon="star-outline" onPress={submitRating} loading={busy} disabled={stars === 0} />
        </Card>
      )}

      <Button title="Back to home" variant="secondary" icon="home-outline" onPress={() => router.replace('/tabs/home')} />
      <Button title="View all rides" variant="ghost" onPress={() => router.replace('/tabs/rides')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  hint: { fontSize: 11, color: colors.muted, lineHeight: 16 },
  totalCard: { alignItems: 'center', gap: 6, paddingVertical: 24 },
  receiptIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.successSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totalLabel: { fontSize: 11, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 1 },
  totalValue: { fontSize: 36, fontWeight: '800', color: colors.text, letterSpacing: -1 },
  lineLabel: { fontSize: 12.5, color: colors.muted, flex: 1 },
  lineValue: { fontSize: 12.5, fontWeight: '700', color: colors.text },
  starRow: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  tagWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#fff',
  },
  tagActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  tagText: { fontSize: 11.5, fontWeight: '600', color: colors.muted },
  tagTextActive: { color: colors.primaryDark },
  comment: {
    minHeight: 74,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: colors.text,
    textAlignVertical: 'top',
  },
});
