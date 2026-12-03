import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, Text } from 'react-native';
import { emailOtpRequestSchema, type EmailOtpRequest } from '@campus-pool/shared';
import { requestEmailOtp } from '../../src/api/auth';
import { friendlyErrorMessage } from '../../src/api/errors';
import { AuthShell } from '../../src/components/AuthShell';
import { FormField } from '../../src/components/FormField';
import { PrimaryButton } from '../../src/components/PrimaryButton';
import { theme } from '../../src/theme';

export default function EmailScreen() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const { control, handleSubmit } = useForm<EmailOtpRequest>({
    resolver: zodResolver(emailOtpRequestSchema),
    defaultValues: { email: '' },
  });

  const submit = handleSubmit(async (values) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await requestEmailOtp(values);
      router.push({
        pathname: '/(auth)/email-otp',
        params: {
          email: values.email,
          ...(result.devCode ? { devCode: result.devCode } : {}),
        },
      });
    } catch (error) {
      setMessage(friendlyErrorMessage(error));
    } finally {
      setBusy(false);
    }
  });

  return (
    <AuthShell
      eyebrow="Step 1 of 2"
      title="Sign in with your college email"
      subtitle="Only verified college email addresses can request or offer rides. We send a six-digit code that expires in ten minutes."
    >
      <Controller
        control={control}
        name="email"
        render={({ field, fieldState }) => (
          <FormField
            label="College email"
            placeholder="you@your-college.edu"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
          />
        )}
      />

      {message ? <Text style={styles.error}>{message}</Text> : null}

      <PrimaryButton label="Send code" onPress={() => void submit()} busy={busy} />

      <Text style={styles.hint}>
        Development mode: the email code is printed in the server console. Real email is a future
        enhancement.
      </Text>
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
  hint: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
    lineHeight: 16,
  },
});
