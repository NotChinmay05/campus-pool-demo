import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, Text } from 'react-native';
import { phoneOtpRequestSchema, type PhoneOtpRequest } from '@campus-pool/shared';
import { requestPhoneOtp } from '../../src/api/auth';
import { friendlyErrorMessage } from '../../src/api/errors';
import { AuthShell } from '../../src/components/AuthShell';
import { DevelopmentNotice } from '../../src/components/DevelopmentNotice';
import { FormField } from '../../src/components/FormField';
import { PrimaryButton } from '../../src/components/PrimaryButton';
import { theme } from '../../src/theme';

export default function PhoneScreen() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const { control, handleSubmit } = useForm<PhoneOtpRequest>({
    resolver: zodResolver(phoneOtpRequestSchema),
    defaultValues: { phone: '' },
  });

  const submit = handleSubmit(async (values) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await requestPhoneOtp(values);
      router.push({
        pathname: '/(auth)/phone-otp',
        params: {
          phone: values.phone,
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
      eyebrow="Step 2 of 2"
      title="Add your phone number"
      subtitle="Your college email is verified. Add a phone number so riders and passengers can coordinate a pickup."
    >
      <DevelopmentNotice />

      <Controller
        control={control}
        name="phone"
        render={({ field, fieldState }) => (
          <FormField
            label="Phone number"
            placeholder="+91 98765 43210"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
          />
        )}
      />

      {message ? <Text style={styles.error}>{message}</Text> : null}

      <PrimaryButton label="Send phone code" onPress={() => void submit()} busy={busy} />

      <Text style={styles.hint}>
        There is no SMS provider in this project. The code is printed in the server console.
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
