import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../store/auth';
import { mobileApi } from '../../lib/endpoints';
import { DocumentUpload } from '../../components/DocumentUpload';
import {
  Badge,
  Button,
  Card,
  Divider,
  ErrorText,
  Header,
  Notice,
  Screen,
  SectionTitle,
  colors,
  radius,
  toneForState,
} from '../../components/ui';

export default function PassengerVerification() {
  const { user, refreshMe, signOut } = useAuth();
  const queryClient = useQueryClient();
  const [name, setName] = useState(user?.display_name ?? '');
  const [rollNo, setRollNo] = useState(user?.roll_no ?? '');
  const [department, setDepartment] = useState(user?.department ?? '');
  const [year, setYear] = useState(user?.year ? String(user.year) : '');
  const [frontRef, setFrontRef] = useState<string | null>(null);
  const [backRef, setBackRef] = useState<string | null>(null);
  const [selfieRef, setSelfieRef] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<{ decision: string; registry_match: boolean; face_match_score: number } | null>(
    null,
  );

  const status = useQuery({ queryKey: ['verification-status'], queryFn: mobileApi.verificationStatus });

  useEffect(() => {
    if (!user) return;
    setName((v) => v || user.display_name);
    setRollNo((v) => v || user.roll_no || '');
    setDepartment((v) => v || user.department || '');
    setYear((v) => v || (user.year ? String(user.year) : ''));
  }, [user]);

  const passenger = status.data?.passenger;
  const approved = passenger?.decision === 'APPROVED' || status.data?.status === 'VERIFIED_PASSENGER';
  const pending = passenger?.decision === 'PENDING' && !!passenger.submitted_at;
  const stepTone = (value: string) => (value === 'VERIFIED' ? 'green' : value === 'REJECTED' ? 'red' : 'amber');

  const submit = async () => {
    if (!name.trim() || !rollNo.trim()) {
      Alert.alert('Add your details', 'Enter the name and roll number exactly as printed on your student ID.');
      return;
    }
    if (!frontRef || !backRef || !selfieRef) {
      Alert.alert('Add all three photos', 'Upload the front and back of your ID card plus a selfie.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await mobileApi.submitId({
        front_ref: frontRef,
        back_ref: backRef,
        selfie_ref: selfieRef,
        liveness_session_id: `demo_${Date.now()}`,
        confirmed_fields: {
          name: name.trim(),
          roll_no: rollNo.trim().toUpperCase(),
          department: department.trim() || undefined,
          year: year ? Number(year) : undefined,
        },
      });
      setResult(response);
      await queryClient.invalidateQueries({ queryKey: ['verification-status'] });
      const me = await refreshMe();
      if (response.decision === 'APPROVED' || me?.status === 'VERIFIED_PASSENGER') {
        Alert.alert('Verified', 'Your student ID matched the college registry. You can start pooling rides.');
      } else {
        Alert.alert(
          'Submitted for review',
          response.registry_match
            ? 'An admin will review your documents shortly.'
            : 'Your details did not match the registry automatically. An admin will review the case.',
        );
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const steps = useMemo(
    () =>
      passenger?.steps ?? [
        { key: 'email', label: 'College email', status: 'NOT_STARTED' },
        { key: 'phone', label: 'Phone number', status: 'NOT_STARTED' },
        { key: 'id_front', label: 'ID card front', status: 'NOT_STARTED' },
        { key: 'id_back', label: 'ID card back', status: 'NOT_STARTED' },
        { key: 'selfie', label: 'Live selfie', status: 'NOT_STARTED' },
        { key: 'review', label: 'Review', status: 'NOT_STARTED' },
      ],
    [passenger],
  );

  if (approved) {
    return (
      <Screen>
        <Header title="Student verification" onBack={() => router.back()} />
        <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}>
          <View style={styles.successIcon}>
            <Ionicons name="shield-checkmark" size={34} color={colors.success} />
          </View>
          <Text style={styles.successTitle}>You are a verified student</Text>
          <Text style={styles.successSub}>
            Your college email, phone and student ID are verified. You can request pooled rides and, once approved as a
            rider, offer them.
          </Text>
          <Button title="Continue to Campus Pool" icon="arrow-forward" onPress={() => router.replace('/tabs/home')} />
        </Card>
        <Button title="Sign out" variant="ghost" onPress={() => void signOut().then(() => router.replace('/auth/login'))} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Header
        title="Student verification"
        subtitle="Only verified students can request or offer campus rides."
        onBack={() => router.back()}
      />

      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Verification status</Text>
            <Text style={styles.cardSub}>
              {status.data ? `Account: ${status.data.status.replaceAll('_', ' ').toLowerCase()}` : 'Loading status…'}
            </Text>
          </View>
          <Badge label={passenger?.decision ?? 'PENDING'} tone={toneForState(passenger?.decision)} />
        </View>
        {steps.map((step) => (
          <View key={step.key} style={styles.stepRow}>
            <Ionicons
              name={
                step.status === 'VERIFIED'
                  ? 'checkmark-circle'
                  : step.status === 'REJECTED'
                    ? 'close-circle'
                    : step.status === 'IN_REVIEW' || step.status === 'SUBMITTED'
                      ? 'time'
                      : 'ellipse-outline'
              }
              size={18}
              color={
                step.status === 'VERIFIED'
                  ? colors.success
                  : step.status === 'REJECTED'
                    ? colors.danger
                    : colors.warning
              }
            />
            <Text style={styles.stepLabel}>{step.label}</Text>
            <Badge label={step.status} tone={stepTone(step.status)} />
          </View>
        ))}
        {passenger?.reason ? <Notice tone="warning">{passenger.reason}</Notice> : null}
        {pending ? (
          <Notice>
            Your ID is already with the verification team. You can update the details below if something is wrong.
          </Notice>
        ) : null}
      </Card>

      {result ? (
        <Notice tone={result.decision === 'APPROVED' ? 'success' : 'info'}>
          {result.decision === 'APPROVED'
            ? 'Auto-approved: your name and roll number matched the college registry.'
            : result.registry_match
              ? 'Registry match found. Your case is queued for admin review.'
              : 'The registry could not confirm these details. An admin will review them manually.'}
        </Notice>
      ) : null}

      <SectionTitle>Your student ID</SectionTitle>
      <Card style={{ gap: 14 }}>
        <Input label="Full name (as on ID)" value={name} onChangeText={setName} placeholder="Meera Sharma" />
        <Input
          label="Roll number"
          value={rollNo}
          onChangeText={(v) => setRollNo(v.toUpperCase())}
          placeholder="CS21B001"
          autoCapitalize="characters"
        />
        <Input
          label="Department"
          value={department}
          onChangeText={setDepartment}
          placeholder="Computer Science"
        />
        <Input label="Year" value={year} onChangeText={setYear} keyboardType="number-pad" placeholder="3" />
      </Card>

      <SectionTitle>Photos</SectionTitle>
      <View style={{ gap: 10 }}>
        <DocumentUpload label="ID card — front" kind="id_front" value={frontRef} onChange={setFrontRef} />
        <DocumentUpload label="ID card — back" kind="id_back" value={backRef} onChange={setBackRef} />
        <DocumentUpload
          label="Live selfie"
          kind="selfie"
          value={selfieRef}
          onChange={setSelfieRef}
          allowCamera
          hint="Face the camera in good light. Liveness is simulated in this demo."
        />
      </View>

      <Notice tone="info">
        Demo build: OCR and liveness checks are simulated. If your name and roll number match the seeded college
        registry, the case can be auto-approved; otherwise an admin reviews it. Never upload a real government ID.
      </Notice>

      {error ? <ErrorText error={error} /> : null}
      <Button title="Submit for verification" icon="shield-checkmark-outline" onPress={submit} loading={busy} />
      {status.isLoading ? <ActivityIndicator color={colors.primary} /> : null}

      <SectionTitle>Want to drive?</SectionTitle>
      <Card style={{ gap: 10 }}>
        <Text style={styles.cardTitle}>Rider verification is a separate review</Text>
        <Text style={styles.cardSub}>
          Add your licence, vehicle RC and insurance. An admin must approve every rider before they can publish offers.
        </Text>
        <Button title="Open rider verification" variant="secondary" onPress={() => router.push('/verification/rider')} />
      </Card>

      <Pressable onPress={() => void signOut().then(() => router.replace('/auth/login'))}>
        <Text style={styles.signOut}>Sign out</Text>
      </Pressable>
    </Screen>
  );
}

function Input({
  label,
  ...props
}: React.ComponentProps<typeof TextInput> & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.inputLabel}>{label}</Text>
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
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: colors.text },
  cardSub: { fontSize: 11.5, color: colors.muted, marginTop: 2, lineHeight: 16 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepLabel: { flex: 1, fontSize: 12.5, color: colors.text, fontWeight: '600' },
  inputLabel: { fontSize: 12.5, fontWeight: '600', color: colors.muted },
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
  successIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.successSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: { fontSize: 19, fontWeight: '800', color: colors.text, textAlign: 'center' },
  successSub: { fontSize: 12.5, color: colors.muted, textAlign: 'center', lineHeight: 18, marginBottom: 8 },
  signOut: { textAlign: 'center', color: colors.danger, fontWeight: '700', fontSize: 12.5, paddingVertical: 12 },
});
