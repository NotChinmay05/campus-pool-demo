import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../store/auth';
import { mobileApi } from '../../lib/endpoints';
import { dateTime } from '../../lib/format';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Divider,
  ErrorText,
  Header,
  ListRow,
  Notice,
  Screen,
  SectionTitle,
  colors,
  radius,
  toneForState,
} from '../../components/ui';

export default function ProfileTab() {
  const { user, verified, riderVerified, signOut, refreshMe } = useAuth();
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ['verification-status'], queryFn: mobileApi.verificationStatus });
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(user?.display_name ?? '');
  const [department, setDepartment] = useState(user?.department ?? '');
  const [year, setYear] = useState(user?.year ? String(user.year) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.display_name);
    setDepartment(user.department ?? '');
    setYear(user.year ? String(user.year) : '');
  }, [user]);

  const save = async () => {
    if (!displayName.trim()) {
      Alert.alert('Name required', 'Display name cannot be empty.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await mobileApi.updateMe({
        display_name: displayName.trim(),
        department: department.trim() || undefined,
        year: year ? Number(year) : undefined,
      });
      await refreshMe();
      await queryClient.invalidateQueries({ queryKey: ['verification-status'] });
      setEditing(false);
      Alert.alert('Profile updated', 'Your profile changes have been saved.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const logout = () => {
    Alert.alert('Sign out?', 'Your session will end on this device.', [
      { text: 'Stay signed in', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => void signOut().then(() => router.replace('/auth/login')),
      },
    ]);
  };

  if (!user) {
    return (
      <Screen>
        <Header title="Profile" />
        <Notice tone="warning">You are signed out. Please sign in again.</Notice>
      </Screen>
    );
  }

  const passengerDecision = status.data?.passenger.decision ?? (verified ? 'APPROVED' : 'PENDING');
  const riderDecision = status.data?.rider.decision ?? (riderVerified ? 'APPROVED' : 'PENDING');

  return (
    <Screen>
      <Header title="Profile" subtitle="Your verified campus identity and account settings." />

      <Card style={{ gap: 12 }}>
        <View style={styles.rowGap}>
          <Avatar name={user.display_name} size={58} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{user.display_name}</Text>
            <Text style={styles.meta}>
              {user.roll_no ?? 'Roll number not set'}
              {user.department ? ` · ${user.department}` : ''}
              {user.year ? ` · Year ${user.year}` : ''}
            </Text>
            <View style={styles.badgeRow}>
              <Badge label={user.status} tone={toneForState(user.status)} />
              <Badge label={riderVerified ? 'RIDER' : verified ? 'PASSENGER' : 'UNVERIFIED'} tone={riderVerified ? 'purple' : verified ? 'green' : 'amber'} />
            </View>
          </View>
        </View>
        <Divider />
        <View style={styles.infoRow}>
          <Ionicons name="mail-outline" size={16} color={colors.primary} />
          <Text style={styles.infoText}>{user.college_email}</Text>
          <Ionicons name={user.email_verified ? 'checkmark-circle' : 'alert-circle'} size={15} color={user.email_verified ? colors.success : colors.warning} />
        </View>
        <View style={styles.infoRow}>
          <Ionicons name="call-outline" size={16} color={colors.primary} />
          <Text style={styles.infoText}>{user.phone}</Text>
          <Ionicons name={user.phone_verified ? 'checkmark-circle' : 'alert-circle'} size={15} color={user.phone_verified ? colors.success : colors.warning} />
        </View>
        <View style={styles.infoRow}>
          <Ionicons name="star-outline" size={16} color={colors.primary} />
          <Text style={styles.infoText}>
            {user.rating_avg ? `${user.rating_avg.toFixed(2)} average rating` : 'No rides rated yet'}
          </Text>
          <Text style={styles.infoSmall}>Joined {dateTime(user.created_at)}</Text>
        </View>
        <Button
          title={editing ? 'Cancel editing' : 'Edit profile'}
          variant="secondary"
          icon={editing ? 'close-outline' : 'create-outline'}
          small
          onPress={() => setEditing((v) => !v)}
        />
      </Card>

      {editing ? (
        <Card style={{ gap: 12 }}>
          <Field label="Display name" value={displayName} onChangeText={setDisplayName} placeholder="Meera Sharma" />
          <Field label="Department" value={department} onChangeText={setDepartment} placeholder="Computer Science" />
          <Field label="Year" value={year} onChangeText={setYear} keyboardType="number-pad" placeholder="3" />
          {error ? <ErrorText error={error} /> : null}
          <Button title="Save profile" icon="save-outline" onPress={save} loading={busy} />
        </Card>
      ) : null}

      <SectionTitle>Verification</SectionTitle>
      <Card style={{ gap: 10 }}>
        <VerificationRow
          icon="person-circle-outline"
          title="Student ID"
          subtitle={status.data?.passenger.reason ?? 'Required to request pooled rides.'}
          decision={passengerDecision}
        />
        <Divider />
        <VerificationRow
          icon="car-sport-outline"
          title="Rider profile"
          subtitle={status.data?.rider.reason ?? 'Licence, vehicle and insurance review.'}
          decision={riderDecision}
        />
        <Button
          title={verified ? 'View verification details' : 'Complete student verification'}
          variant={verified ? 'secondary' : 'primary'}
          icon="shield-checkmark-outline"
          onPress={() => router.push('/verification')}
        />
        {!riderVerified ? (
          <Button
            title="Become a verified rider"
            variant="secondary"
            icon="car-outline"
            onPress={() => router.push('/verification/rider')}
          />
        ) : (
          <Button title="Offer a ride" icon="add" onPress={() => router.push('/rider/offer/new')} />
        )}
      </Card>

      <SectionTitle>Account</SectionTitle>
      <View style={styles.list}>
        <ListRow
          icon="wallet-outline"
          title="Wallet and ledger"
          subtitle="Balance, top-ups and fare activity"
          onPress={() => router.push('/tabs/wallet')}
        />
        <Divider />
        <ListRow
          icon="receipt-outline"
          title="Ride history"
          subtitle="Receipts, ratings and past trips"
          onPress={() => router.push('/tabs/rides')}
        />
        <Divider />
        <ListRow
          icon="shield-outline"
          title="Safety code"
          subtitle="Verify the plate, name and OTP before boarding"
          onPress={() =>
            Alert.alert(
              'Campus safety code',
              '1. Match the rider name and vehicle plate.\n2. Share the 4-digit OTP only in person.\n3. Use in-ride SOS if you feel unsafe.\n4. Rate the trip afterwards.',
            )
          }
        />
        <Divider />
        <ListRow
          icon="information-circle-outline"
          title="About this demo"
          subtitle="Placeholder campus, simulated KYC and wallet"
          onPress={() =>
            Alert.alert(
              'Campus Pool demo',
              'This build uses the Demo Institute of Technology placeholder campus near Bengaluru. Payment, OCR, liveness, telephony and push delivery are simulated. TODO(config): replace campus anchors and college policy.',
            )
          }
        />
      </View>

      <Notice tone="warning">
        Documents and personal data in this demo are placeholders. Do not upload real government IDs or personal
        documents. TODO(config): publish the real privacy and retention policy.
      </Notice>

      <Pressable onPress={logout} style={styles.signOut}>
        <Ionicons name="log-out-outline" size={17} color={colors.danger} />
        <Text style={styles.signOutText}>Sign out</Text>
      </Pressable>
      <Text style={styles.footer}>Campus Pool · © OpenStreetMap contributors</Text>
    </Screen>
  );
}

function VerificationRow({
  icon,
  title,
  subtitle,
  decision,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle: string;
  decision: string;
}) {
  return (
    <View style={styles.rowGap}>
      <View style={styles.iconCircle}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardSub}>{subtitle}</Text>
      </View>
      <Badge label={decision} tone={toneForState(decision)} />
    </View>
  );
}

function Field({ label, ...props }: React.ComponentProps<typeof TextInput> & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.faint}
        autoCapitalize="none"
        style={styles.input}
        {...props}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontSize: 20, fontWeight: '800', color: colors.text, letterSpacing: -0.3 },
  meta: { fontSize: 11.5, color: colors.muted, marginTop: 2 },
  badgeRow: { flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  infoText: { flex: 1, fontSize: 12.5, color: colors.text, fontWeight: '600' },
  infoSmall: { fontSize: 10, color: colors.faint },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: colors.muted },
  input: {
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#fff',
    paddingHorizontal: 14,
    fontSize: 14.5,
    color: colors.text,
  },
  cardTitle: { fontSize: 13.5, fontWeight: '800', color: colors.text },
  cardSub: { fontSize: 10.5, color: colors.muted, marginTop: 2, lineHeight: 15 },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { backgroundColor: '#fff', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
  },
  signOutText: { fontSize: 13, fontWeight: '700', color: colors.danger },
  footer: { fontSize: 10, color: colors.faint, textAlign: 'center' },
});
