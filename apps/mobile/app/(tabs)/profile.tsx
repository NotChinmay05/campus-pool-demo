import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  updateProfileSchema,
  type Gender,
  type UpdateProfile,
} from '@campus-pool/shared';
import { fetchMe, logout, updateMe } from '../../src/api/auth';
import { friendlyErrorMessage } from '../../src/api/errors';
import { useAuthStore } from '../../src/auth/store';
import { FormField } from '../../src/components/FormField';
import { PrimaryButton } from '../../src/components/PrimaryButton';
import { theme } from '../../src/theme';

const GENDERS: Array<{ value: Gender | null; label: string }> = [
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'OTHER', label: 'Other' },
  { value: null, label: 'Prefer not to say' },
];

export default function ProfileScreen() {
  const queryClient = useQueryClient();
  const storedUser = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const [saved, setSaved] = useState<string | null>(null);

  const me = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
    staleTime: 10_000,
  });

  const {
    control,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<UpdateProfile>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: {
      name: storedUser?.name ?? '',
      gender: storedUser?.gender ?? null,
      department: storedUser?.department ?? '',
    },
  });

  const selectedGender = watch('gender');

  useEffect(() => {
    if (!me.data) return;
    reset({
      name: me.data.name ?? '',
      gender: me.data.gender,
      department: me.data.department ?? '',
    });
  }, [me.data, reset]);

  const mutation = useMutation({
    mutationFn: updateMe,
    onSuccess: (profile) => {
      setUser(profile);
      queryClient.setQueryData(['me'], profile);
      setSaved('Profile saved.');
    },
    onError: (error) => {
      setSaved(friendlyErrorMessage(error));
    },
  });

  const user = me.data ?? storedUser;

  const submit = handleSubmit((values) => {
    setSaved(null);
    mutation.mutate({
      ...(values.name !== undefined ? { name: values.name } : {}),
      ...(values.gender !== undefined ? { gender: values.gender } : {}),
      ...(values.department !== undefined ? { department: values.department } : {}),
    });
  });

  const confirmSignOut = (): void => {
    Alert.alert('Sign out?', 'You will need a new email code to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void logout() },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.eyebrow}>Your account</Text>
          <Text style={styles.title}>Profile</Text>
          <Text style={styles.subtitle}>
            Your college identity is verified by email OTP. Only verified students can request or
            offer rides.
          </Text>
        </View>

        {me.isLoading && !user ? (
          <View style={styles.centered}>
            <ActivityIndicator color={theme.colors.brandStrong} />
            <Text style={styles.muted}>Loading your profile…</Text>
          </View>
        ) : null}

        {me.isError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorTitle}>Could not load your profile</Text>
            <Text style={styles.errorBody}>{friendlyErrorMessage(me.error)}</Text>
            <PrimaryButton label="Try again" tone="quiet" onPress={() => void me.refetch()} />
          </View>
        ) : null}

        {user ? (
          <>
            <View style={styles.card}>
              <View style={styles.identityRow}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials(user.name ?? user.email)}</Text>
                </View>
                <View style={styles.identityText}>
                  <Text style={styles.name}>{user.name ?? 'Add your name'}</Text>
                  <Text style={styles.email}>{user.email}</Text>
                </View>
              </View>
              <View style={styles.badges}>
                <Badge label={user.emailVerified ? 'College email verified' : 'Email not verified'} ok={user.emailVerified} />
                <Badge label={user.phoneVerified ? 'Phone verified' : 'Phone not verified'} ok={user.phoneVerified} />
              </View>
              <Text style={styles.meta}>
                {user.phone ?? 'No phone number'} · {user.department ?? 'No department'}
              </Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Edit details</Text>
              <Controller
                control={control}
                name="name"
                render={({ field, fieldState }) => (
                  <FormField
                    label="Full name"
                    placeholder="Your name"
                    value={field.value ?? ''}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                    autoCapitalize="words"
                    autoComplete="name"
                    textContentType="name"
                  />
                )}
              />

              <Controller
                control={control}
                name="department"
                render={({ field, fieldState }) => (
                  <FormField
                    label="Department"
                    placeholder="Computer Science"
                    value={field.value ?? ''}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                    autoCapitalize="words"
                  />
                )}
              />

              <View style={styles.genderGroup}>
                <Text style={styles.label}>Gender (optional, self-declared)</Text>
                <View style={styles.genderOptions}>
                  {GENDERS.map((option) => {
                    const active = selectedGender === option.value;
                    return (
                      <Pressable
                        key={option.label}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() =>
                          setValue('gender', option.value, { shouldValidate: true, shouldDirty: true })
                        }
                        style={[styles.genderChip, active ? styles.genderChipActive : null]}
                      >
                        <Text style={[styles.genderText, active ? styles.genderTextActive : null]}>
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {errors.gender ? <Text style={styles.fieldError}>{errors.gender.message}</Text> : null}
              </View>

              {saved ? <Text style={styles.saved}>{saved}</Text> : null}

              <PrimaryButton
                label="Save profile"
                onPress={() => void submit()}
                busy={mutation.isPending}
              />
            </View>
          </>
        ) : null}

        <PrimaryButton label="Sign out" tone="quiet" onPress={confirmSignOut} />

        <Text style={styles.footnote}>
          Shaping the profile: gender is optional and self-declared; it is only used for the
          female-rider-only preference when you choose it.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function initials(value: string): string {
  const parts = value.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? '').join('') || 'CP';
}

function Badge({ label, ok }: { label: string; ok: boolean }) {
  return (
    <View style={[styles.badge, ok ? styles.badgeOk : styles.badgeWarn]}>
      <View style={[styles.badgeDot, ok ? styles.badgeDotOk : styles.badgeDotWarn]} />
      <Text style={[styles.badgeText, ok ? styles.badgeTextOk : styles.badgeTextWarn]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: theme.colors.bg,
  },
  content: {
    padding: theme.spacing.xl,
    paddingBottom: theme.spacing.xxxl,
    gap: theme.spacing.lg,
  },
  header: {
    gap: theme.spacing.sm,
  },
  eyebrow: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  title: {
    color: theme.colors.ink,
    fontSize: 26,
    fontWeight: theme.type.weightBlack,
    letterSpacing: -0.6,
  },
  subtitle: {
    color: theme.colors.inkSecondary,
    fontSize: theme.type.small,
    lineHeight: 20,
  },
  centered: {
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.xl,
  },
  muted: {
    color: theme.colors.muted,
    fontSize: theme.type.small,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.line,
    padding: theme.spacing.xl,
    gap: theme.spacing.md,
    shadowColor: '#0b172a',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: theme.colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.body,
    fontWeight: theme.type.weightBlack,
  },
  identityText: {
    gap: 2,
  },
  name: {
    color: theme.colors.ink,
    fontSize: theme.type.title,
    fontWeight: theme.type.weightBlack,
    letterSpacing: -0.3,
  },
  email: {
    color: theme.colors.muted,
    fontSize: theme.type.small,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: theme.radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  badgeOk: {
    backgroundColor: theme.colors.brandSoft,
  },
  badgeWarn: {
    backgroundColor: theme.colors.goldSoft,
  },
  badgeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  badgeDotOk: {
    backgroundColor: theme.colors.green,
  },
  badgeDotWarn: {
    backgroundColor: theme.colors.gold,
  },
  badgeText: {
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightBold,
  },
  badgeTextOk: {
    color: theme.colors.brandStrong,
  },
  badgeTextWarn: {
    color: '#92400e',
  },
  meta: {
    color: theme.colors.muted,
    fontSize: theme.type.small,
  },
  cardTitle: {
    color: theme.colors.ink,
    fontSize: theme.type.title,
    fontWeight: theme.type.weightBlack,
  },
  label: {
    color: theme.colors.inkSecondary,
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightBold,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  genderGroup: {
    gap: 6,
  },
  genderOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  genderChip: {
    minHeight: 40,
    justifyContent: 'center',
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surfaceMuted,
    paddingHorizontal: theme.spacing.md,
  },
  genderChipActive: {
    backgroundColor: theme.colors.brandSoft,
    borderColor: theme.colors.brand,
  },
  genderText: {
    color: theme.colors.inkSecondary,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightMedium,
  },
  genderTextActive: {
    color: theme.colors.brandStrong,
    fontWeight: theme.type.weightBold,
  },
  fieldError: {
    color: theme.colors.red,
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightMedium,
  },
  saved: {
    color: theme.colors.brandStrong,
    backgroundColor: theme.colors.brandSoft,
    borderRadius: theme.radius.sm,
    padding: theme.spacing.md,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightMedium,
  },
  errorBox: {
    backgroundColor: theme.colors.redSoft,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#fecaca',
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
  },
  errorTitle: {
    color: '#991b1b',
    fontSize: theme.type.body,
    fontWeight: theme.type.weightBold,
  },
  errorBody: {
    color: '#991b1b',
    fontSize: theme.type.small,
    lineHeight: 19,
  },
  footnote: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
    lineHeight: 16,
  },
});
