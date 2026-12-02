import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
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
  ErrorText,
  Header,
  Notice,
  Screen,
  SectionTitle,
  colors,
  radius,
  toneForState,
} from '../../components/ui';

type VehicleType = 'TWO_WHEELER' | 'FOUR_WHEELER';

const DECLARATIONS = [
  { id: 'documents_true', label: 'The documents I uploaded are genuine and belong to me.' },
  { id: 'safety_code', label: 'I will follow the campus safety code and share the pickup OTP at boarding.' },
  { id: 'owner_declaration', label: 'I am the owner of this vehicle or have permission to use it for pooled rides.' },
  { id: 'insurance_valid', label: 'The vehicle has valid insurance and I will keep it up to date.' },
] as const;

export default function RiderVerification() {
  const { user, refreshMe } = useAuth();
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ['verification-status'], queryFn: mobileApi.verificationStatus });
  const vehicles = useQuery({ queryKey: ['vehicles'], queryFn: mobileApi.vehicles });

  const [licenceNumber, setLicenceNumber] = useState('');
  const [licenceValidTill, setLicenceValidTill] = useState('');
  const [dob, setDob] = useState('');
  const [licenceFront, setLicenceFront] = useState<string | null>(null);
  const [licenceBack, setLicenceBack] = useState<string | null>(null);

  const [vehicleType, setVehicleType] = useState<VehicleType>('FOUR_WHEELER');
  const [plate, setPlate] = useState('');
  const [makeModel, setMakeModel] = useState('');
  const [colour, setColour] = useState('');
  const [rcRef, setRcRef] = useState<string | null>(null);
  const [insuranceRef, setInsuranceRef] = useState<string | null>(null);
  const [insuranceValidTill, setInsuranceValidTill] = useState('');
  const [vehiclePhoto, setVehiclePhoto] = useState<string | null>(null);

  const [declarations, setDeclarations] = useState<Record<string, boolean>>({
    documents_true: false,
    safety_code: false,
    owner_declaration: false,
    insurance_valid: false,
  });

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!user) return;
    setLicenceValidTill((v) => v || user.licence_valid_till || '');
  }, [user]);

  const rider = status.data?.rider;
  const approved = rider?.decision === 'APPROVED' || status.data?.verification_tier === 'RIDER' || user?.status === 'VERIFIED_RIDER';
  const licenceDone = rider?.steps.find((s) => s.key === 'licence')?.status === 'VERIFIED';
  const vehicleDone = rider?.steps.find((s) => s.key === 'vehicle')?.status === 'VERIFIED';
  const primaryVehicle = vehicles.data?.[0]?.status;

  const allDeclared = useMemo(() => DECLARATIONS.every((d) => declarations[d.id]), [declarations]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  };

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['verification-status'] });
    await queryClient.invalidateQueries({ queryKey: ['vehicles'] });
    await refreshMe();
  };

  const submitLicence = () =>
    run('licence', async () => {
      if (!licenceNumber.trim() || !licenceValidTill.trim() || !licenceFront || !licenceBack) {
        Alert.alert('Complete the licence section', 'Add the licence number, validity date and both photos.');
        return;
      }
      await mobileApi.submitLicence({
        front_ref: licenceFront,
        back_ref: licenceBack,
        licence_number: licenceNumber.trim().toUpperCase(),
        licence_classes: ['LMV'],
        valid_till: new Date(licenceValidTill).toISOString(),
        ...(dob.trim() ? { date_of_birth: new Date(dob).toISOString() } : {}),
        confirmed_fields: { licence_number: licenceNumber.trim().toUpperCase() },
      });
      await refresh();
      Alert.alert('Licence submitted', 'Your licence is with the verification team.');
    });

  const submitVehicle = () =>
    run('vehicle', async () => {
      if (!plate.trim() || !makeModel.trim() || !colour.trim() || !rcRef) {
        Alert.alert('Complete the vehicle section', 'Add the plate, model, colour and RC photo.');
        return;
      }
      if (!insuranceRef || !insuranceValidTill.trim()) {
        Alert.alert('Insurance required', 'Add your policy photo and insurance validity date.');
        return;
      }
      await mobileApi.submitVehicle({
        type: vehicleType,
        plate: plate.trim().toUpperCase(),
        make_model: makeModel.trim(),
        colour: colour.trim(),
        rc_ref: rcRef,
        insurance_ref: insuranceRef,
        insurance_valid_till: new Date(insuranceValidTill).toISOString(),
        photos: vehiclePhoto ? [vehiclePhoto] : [],
      });
      await refresh();
      Alert.alert('Vehicle submitted', 'Your vehicle and insurance are waiting for admin approval.');
    });

  const submitDeclarations = () =>
    run('declarations', async () => {
      const ids = DECLARATIONS.filter((d) => declarations[d.id]).map((d) => d.id);
      if (ids.length !== DECLARATIONS.length) {
        Alert.alert('Accept all declarations', 'Every rider declaration must be accepted before review.');
        return;
      }
      await mobileApi.submitDeclarations(ids);
      await refresh();
      Alert.alert('Submitted for review', 'An admin will verify your rider profile. You will get a notification once approved.');
    });

  if (approved) {
    return (
      <Screen>
        <Header title="Rider verification" onBack={() => router.back()} />
        <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}>
          <View style={styles.successIcon}>
            <Ionicons name="car-sport" size={34} color={colors.success} />
          </View>
          <Text style={styles.successTitle}>Rider mode is active</Text>
          <Text style={styles.successSub}>
            Your licence, vehicle and insurance are approved. Publish an offer and the matcher will find passengers on
            your route.
          </Text>
          <Button title="Offer a ride" icon="add" onPress={() => router.replace('/rider/offer/new')} />
          <Button title="Back to home" variant="secondary" onPress={() => router.replace('/tabs/home')} />
        </Card>
        {(vehicles.data ?? []).map((vehicle) => (
          <Card key={vehicle.id} style={{ gap: 6 }}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>
                {vehicle.make_model} · {vehicle.colour}
              </Text>
              <Badge label={vehicle.status} tone={toneForState(vehicle.status)} />
            </View>
            <Text style={styles.cardSub}>
              {vehicle.plate} · {vehicle.type === 'TWO_WHEELER' ? 'Two-wheeler' : 'Car'}
            </Text>
          </Card>
        ))}
      </Screen>
    );
  }

  return (
    <Screen>
      <Header
        title="Rider verification"
        subtitle="Drive safely. Get approved before publishing offers."
        onBack={() => router.back()}
      />

      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Rider review status</Text>
            <Text style={styles.cardSub}>
              {rider?.decision === 'PENDING'
                ? primaryVehicle === 'APPROVED'
                  ? 'Documents submitted. Waiting for final rider approval.'
                  : 'Complete each section below. Admin review is required.'
                : rider?.decision === 'REJECTED'
                  ? rider.reason ?? 'Your rider application was rejected. Fix the documents and resubmit.'
                  : 'Add your licence, vehicle and insurance to begin.'}
            </Text>
          </View>
          <Badge label={rider?.decision ?? 'PENDING'} tone={toneForState(rider?.decision)} />
        </View>
        {(rider?.steps ?? []).map((step) => (
          <View key={step.key} style={styles.stepRow}>
            <Ionicons
              name={
                step.status === 'VERIFIED'
                  ? 'checkmark-circle'
                  : step.status === 'REJECTED'
                    ? 'close-circle'
                    : step.status === 'SUBMITTED' || step.status === 'IN_REVIEW'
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
            <Badge label={step.status} tone={step.status === 'VERIFIED' ? 'green' : 'amber'} />
          </View>
        ))}
        {rider?.reason ? <Notice tone="warning">{rider.reason}</Notice> : null}
        {licenceDone && vehicleDone ? (
          <Notice tone="info">Documents look complete. Finish the declarations at the bottom.</Notice>
        ) : null}
      </Card>

      <SectionTitle>1 · Driving licence</SectionTitle>
      <Card style={{ gap: 12 }}>
        <Field label="Licence number" value={licenceNumber} onChangeText={(v) => setLicenceNumber(v.toUpperCase())} placeholder="KA0120210001234" />
        <Field label="Valid until (YYYY-MM-DD)" value={licenceValidTill} onChangeText={setLicenceValidTill} placeholder="2029-08-31" />
        <Field label="Date of birth (YYYY-MM-DD)" value={dob} onChangeText={setDob} placeholder="2003-04-18" />
        <DocumentUpload label="Licence — front" kind="licence_front" value={licenceFront} onChange={setLicenceFront} />
        <DocumentUpload label="Licence — back" kind="licence_back" value={licenceBack} onChange={setLicenceBack} />
        <Button
          title={licenceDone ? 'Licence approved' : 'Submit licence'}
          icon={licenceDone ? 'checkmark-circle-outline' : 'cloud-upload-outline'}
          onPress={submitLicence}
          loading={busy === 'licence'}
          disabled={licenceDone}
        />
      </Card>

      <SectionTitle>2 · Vehicle and insurance</SectionTitle>
      <Card style={{ gap: 12 }}>
        <View>
          <Text style={styles.fieldLabel}>Vehicle type</Text>
          <View style={styles.pillRow}>
            {(
              [
                ['TWO_WHEELER', 'Two-wheeler'],
                ['FOUR_WHEELER', 'Car'],
              ] as const
            ).map(([value, label]) => (
              <Pressable
                key={value}
                onPress={() => setVehicleType(value)}
                style={[styles.pill, vehicleType === value && styles.pillActive]}
              >
                <Text style={[styles.pillText, vehicleType === value && styles.pillTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <Field label="Registration plate" value={plate} onChangeText={(v) => setPlate(v.toUpperCase())} placeholder="KA01AB1234" autoCapitalize="characters" />
        <Field label="Make and model" value={makeModel} onChangeText={setMakeModel} placeholder="Maruti Swift" />
        <Field label="Colour" value={colour} onChangeText={setColour} placeholder="White" />
        <DocumentUpload label="Registration certificate (RC)" kind="rc" value={rcRef} onChange={setRcRef} />
        <DocumentUpload label="Insurance policy" kind="insurance" value={insuranceRef} onChange={setInsuranceRef} />
        <Field label="Insurance valid until (YYYY-MM-DD)" value={insuranceValidTill} onChangeText={setInsuranceValidTill} placeholder="2027-03-31" />
        <DocumentUpload label="Vehicle photo (optional)" kind="vehicle_photo" value={vehiclePhoto} onChange={setVehiclePhoto} />
        <Button
          title={vehicleDone ? 'Vehicle approved' : 'Submit vehicle'}
          icon={vehicleDone ? 'checkmark-circle-outline' : 'cloud-upload-outline'}
          onPress={submitVehicle}
          loading={busy === 'vehicle'}
          disabled={vehicleDone}
        />
      </Card>

      <SectionTitle>3 · Declarations</SectionTitle>
      <Card style={{ gap: 10 }}>
        {DECLARATIONS.map((declaration) => (
          <View key={declaration.id} style={styles.declarationRow}>
            <Switch
              value={!!declarations[declaration.id]}
              onValueChange={(value) => setDeclarations((prev) => ({ ...prev, [declaration.id]: value }))}
              trackColor={{ true: colors.primary }}
            />
            <Text style={styles.declarationText}>{declaration.label}</Text>
          </View>
        ))}
        <Notice tone="info">
          DEMO-STUB: document OCR and registry/licence checks are simulated. Admin review is real and recorded in the
          audit log. Do not upload real personal documents to this demo.
        </Notice>
        {error ? <ErrorText error={error} /> : null}
        <Button
          title="Accept and submit rider profile"
          icon="shield-checkmark-outline"
          onPress={submitDeclarations}
          loading={busy === 'declarations'}
          disabled={!allDeclared}
        />
      </Card>

      <Text style={styles.footer}>TODO(config): replace placeholder vehicle and campus rules before production.</Text>
    </Screen>
  );
}

function Field({
  label,
  ...props
}: React.ComponentProps<typeof TextInput> & { label: string }) {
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
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: colors.text },
  cardSub: { fontSize: 11.5, color: colors.muted, marginTop: 2, lineHeight: 16 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepLabel: { flex: 1, fontSize: 12.5, color: colors.text, fontWeight: '600' },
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
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: colors.muted },
  pillRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  pill: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#fff',
  },
  pillActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  pillText: { fontSize: 12.5, fontWeight: '700', color: colors.muted },
  pillTextActive: { color: colors.primaryDark },
  declarationRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  declarationText: { flex: 1, fontSize: 12, color: colors.text, lineHeight: 17 },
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
  footer: { fontSize: 10, color: colors.faint, textAlign: 'center', lineHeight: 15 },
});
