import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { AuthTokens } from '@campus-pool/shared';
import { config } from '../../lib/config';
import { isDev } from '../../lib/dev';
import { mobileApi } from '../../lib/endpoints';
import { useAuth } from '../../store/auth';
import { Button, Card, ErrorText, Input, Notice, Screen, colors, radius } from '../../components/ui';

type Mode = 'signup' | 'signin';
type Step = 'email' | 'email_otp' | 'phone' | 'phone_otp';

export default function Login() {
  const { signIn } = useAuth();
  const [mode, setMode] = useState<Mode>('signup');
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<{ id: string; devCode?: string } | null>(null);
  const [signupToken, setSignupToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const health = useQuery({
    queryKey: ['health'],
    queryFn: mobileApi.health,
    retry: 1,
    refetchInterval: 30_000,
  });

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const requestEmail = () =>
    run(async () => {
      const result = await mobileApi.requestEmailOtp(email.trim().toLowerCase());
      setChallenge({ id: result.challenge_id, devCode: isDev ? result.dev_code : undefined });
      setCode('');
      setStep('email_otp');
    });

  const verifyEmail = () =>
    run(async () => {
      if (!challenge) return;
      const result = await mobileApi.verifyEmail(challenge.id, code.trim());
      setSignupToken(result.signup_token);
      setEmail(result.email);
      setCode('');
      setStep('phone');
    });

  const requestPhone = () =>
    run(async () => {
      const result = await mobileApi.requestPhoneOtp(phone.trim(), mode === 'signup' ? signupToken ?? undefined : undefined);
      setChallenge({ id: result.challenge_id, devCode: isDev ? result.dev_code : undefined });
      setCode('');
      setStep('phone_otp');
    });

  const verifyPhone = () =>
    run(async () => {
      if (!challenge) return;
      const tokens: AuthTokens = await mobileApi.verifyPhone(challenge.id, code.trim());
      await signIn(tokens);
      router.replace('/');
    });

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setCode('');
    setChallenge(null);
    setSignupToken(null);
    setStep(next === 'signin' ? 'phone' : 'email');
  };

  const title =
    step === 'email'
      ? 'Join with your college email'
      : step === 'email_otp'
        ? 'Check your email'
        : step === 'phone'
          ? 'Add your phone number'
          : 'Verify your phone';

  const subtitle =
    step === 'email'
      ? `Only @${config.collegeName.includes('Demo') ? 'college.edu' : 'college'} addresses can sign up.`
      : step === 'email_otp'
        ? `We sent a 6-digit code to ${email}.`
        : step === 'phone'
          ? 'Your phone number is used for ride safety and contact sharing.'
          : `Enter the code sent to ${phone}.`;

  return (
    <Screen>
      <View style={styles.hero}>
        <View style={styles.logo}>
          <Text style={styles.logoText}>CP</Text>
        </View>
        <Text style={styles.brand}>{config.collegeName}</Text>
        <Text style={styles.appName}>Campus Pool</Text>
        <Text style={styles.tagline}>Verified campus rides. Split the cost. Travel together.</Text>
      </View>

      <View style={styles.segment}>
        <Pressable
          onPress={() => switchMode('signup')}
          style={[styles.segmentItem, mode === 'signup' && styles.segmentActive]}
        >
          <Text style={[styles.segmentText, mode === 'signup' && styles.segmentTextActive]}>New account</Text>
        </Pressable>
        <Pressable
          onPress={() => switchMode('signin')}
          style={[styles.segmentItem, mode === 'signin' && styles.segmentActive]}
        >
          <Text style={[styles.segmentText, mode === 'signin' && styles.segmentTextActive]}>Sign in</Text>
        </Pressable>
      </View>

      <Card style={{ gap: 14 }}>
        <View>
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.cardSubtitle}>{subtitle}</Text>
        </View>

        {step === 'email' ? (
          <>
            <Input
              label="College email"
              value={email}
              onChangeText={setEmail}
              placeholder="you@college.edu"
              keyboardType="email-address"
              autoComplete="email"
            />
            {error ? <ErrorText error={error} /> : null}
            <Button title="Send email code" onPress={requestEmail} loading={busy} disabled={!email.includes('@')} />
          </>
        ) : null}

        {step === 'email_otp' ? (
          <>
            <Input
              label="Email code"
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              maxLength={8}
              placeholder="6-digit code"
            />
            {challenge?.devCode ? <Notice>Development code: {challenge.devCode}</Notice> : null}
            {error ? <ErrorText error={error} /> : null}
            <Button title="Verify email" onPress={verifyEmail} loading={busy} disabled={code.length < 4} />
            <Button title="Change email" variant="ghost" small onPress={() => setStep('email')} />
          </>
        ) : null}

        {step === 'phone' ? (
          <>
            <Input
              label="Phone number"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholder="+91 98765 43210"
              autoComplete="tel"
            />
            {error ? <ErrorText error={error} /> : null}
            <Button title="Send phone code" onPress={requestPhone} loading={busy} disabled={phone.replace(/\D/g, '').length < 8} />
            {mode === 'signup' ? (
              <Button title="Back to email" variant="ghost" small onPress={() => setStep('email')} />
            ) : null}
          </>
        ) : null}

        {step === 'phone_otp' ? (
          <>
            <Input
              label="Phone code"
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              maxLength={8}
              placeholder="6-digit code"
            />
            {challenge?.devCode ? <Notice>Development code: {challenge.devCode}</Notice> : null}
            {error ? <ErrorText error={error} /> : null}
            <Button title="Verify and continue" onPress={verifyPhone} loading={busy} disabled={code.length < 4} />
            <Button title="Change phone number" variant="ghost" small onPress={() => setStep('phone')} />
          </>
        ) : null}
      </Card>

      <View style={styles.serverRow}>
        <View
          style={[
            styles.serverDot,
            {
              backgroundColor: health.isSuccess
                ? colors.success
                : health.isError
                  ? colors.danger
                  : colors.faint,
            },
          ]}
        />
        <Text style={styles.serverText} numberOfLines={1}>
          {health.isSuccess
            ? 'Server OK'
            : health.isError
              ? 'Server unreachable — check EXPO_PUBLIC_API_URL'
              : 'Checking server…'}
        </Text>
      </View>

      <Text style={styles.legal}>
        By continuing you accept the campus safety code and terms. Identity documents are used only for
        verification. TODO(config): replace the placeholder college and campus details.
      </Text>

      <Pressable onPress={() => Alert.alert('Demo build', 'OTP codes are shown in development because no SMS/email provider is configured.')}>
        <Text style={styles.help}>Need help signing in?</Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingTop: 24, paddingBottom: 8 },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { color: '#fff', fontSize: 23, fontWeight: '800' },
  brand: { marginTop: 14, fontSize: 11, fontWeight: '700', color: colors.muted, letterSpacing: 1, textTransform: 'uppercase' },
  appName: { fontSize: 30, fontWeight: '800', color: colors.text, letterSpacing: -0.6 },
  tagline: { marginTop: 4, fontSize: 12.5, color: colors.muted, textAlign: 'center', paddingHorizontal: 20 },
  segment: {
    flexDirection: 'row',
    backgroundColor: '#e8eef6',
    borderRadius: radius.md,
    padding: 4,
    gap: 4,
  },
  segmentItem: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: radius.sm },
  segmentActive: { backgroundColor: '#fff', shadowColor: '#0f172a', shadowOpacity: 0.06, shadowRadius: 4, elevation: 1 },
  segmentText: { fontSize: 13, fontWeight: '600', color: colors.muted },
  segmentTextActive: { color: colors.text },
  cardTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  cardSubtitle: { marginTop: 3, fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  legal: { fontSize: 10.5, color: colors.faint, lineHeight: 15, textAlign: 'center', paddingHorizontal: 6 },
  serverRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 4 },
  serverDot: { width: 7, height: 7, borderRadius: 4 },
  serverText: { fontSize: 10.5, color: colors.muted, maxWidth: '90%' },
  help: { fontSize: 12, color: colors.primary, fontWeight: '600', textAlign: 'center', paddingBottom: 16 },
});
