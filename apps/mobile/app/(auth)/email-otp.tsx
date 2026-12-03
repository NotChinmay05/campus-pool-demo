import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, Text, View } from 'react-native';
import { z } from 'zod';
import { otpCodeSchema } from '@campus-pool/shared';
import { requestEmailOtp, verifyEmailOtp } from '../../src/api/auth';
import { friendlyErrorMessage } from '../../src/api/errors';
import { AuthShell } from '../../src/components/AuthShell';
import { DevelopmentNotice } from '../../src/components/DevelopmentNotice';
import { FormField } from '../../src/components/FormField';
import { PrimaryButton } from '../../src/components/PrimaryButton';
import { theme } from '../../src/theme';

const formSchema = z.object({ code: otpCodeSchema });
type FormValues = z.infer<typeof formSchema>;

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function EmailOtpScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string; devCode?: string }>();
  const email = single(params.email);
  const [devCode, setDevCode] = useState<string | undefined>(single(params.devCode));
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const { control, handleSubmit } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { code: '' },
  });

  useEffect(() => {
    if (!email) router.replace('/(auth)/email');
  }, [email, router]);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((value) => value - 1), 1_000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  if (!email) return null;

  const submit = handleSubmit(async (values) => {
    setBusy(true);
    setMessage(null);
    try {
      await verifyEmailOtp({ email, code: values.code });
      router.replace('/(auth)/phone');
    } catch (error) {
      setMessage(friendlyErrorMessage(error));
    } finally {
      setBusy(false);
    }
  });

  const resend = async (): Promise<void> => {
    setResending(true);
    setMessage(null);
    try {
      const result = await requestEmailOtp({ email });
      setDevCode(result.devCode);
      setSecondsLeft(result.resendAfterSeconds);
    } catch (error) {
      setMessage(friendlyErrorMessage(error));
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Check your email"
      title="Enter the six-digit code"
      subtitle={`We created a code for ${email}. It expires in ten minutes and allows five attempts.`}
    >
      <DevelopmentNotice code={devCode} />

      <Controller
        control={control}
        name="code"
        render={({ field, fieldState }) => (
          <FormField
            label="Email code"
            placeholder="123456"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            keyboardType="number-pad"
            maxLength={6}
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
          />
        )}
      />

      {message ? <Text style={styles.error}>{message}</Text> : null}

      <PrimaryButton label="Verify and continue" onPress={() => void submit()} busy={busy} />

      <View style={styles.resendRow}>
        <Text style={styles.resendText}>
          {secondsLeft > 0 ? `Resend available in ${secondsLeft}s` : 'Did not get the code?'}
        </Text>
        <PrimaryButton
          label={secondsLeft > 0 ? 'Wait' : 'Resend code'}
          tone="quiet"
          onPress={() => void resend()}
          busy={resending}
          disabled={secondsLeft > 0}
        />
      </View>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  error: {
    color: theme.colors.red,
    backgroundColor: theme.colors.redSoft,
    borderRadius: theme.radius.sm,
    padding: theme.spacing.md,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightMedium,
  },
  resendRow: {
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
  resendText: {
    color: theme.colors.muted,
    fontSize: theme.type.small,
  },
});
