import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { theme } from '../theme';

interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  tone?: 'brand' | 'quiet';
}

export function PrimaryButton({
  label,
  onPress,
  busy = false,
  disabled = false,
  tone = 'brand',
}: PrimaryButtonProps) {
  const inactive = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        tone === 'quiet' ? styles.quiet : styles.brand,
        pressed && !inactive ? styles.pressed : null,
        inactive ? styles.inactive : null,
      ]}
    >
      {busy ? <ActivityIndicator color={tone === 'quiet' ? theme.colors.ink : theme.colors.white} /> : null}
      <Text style={[styles.label, tone === 'quiet' ? styles.quietLabel : null]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 50,
    borderRadius: theme.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.xl,
  },
  brand: {
    backgroundColor: theme.colors.brandStrong,
  },
  quiet: {
    backgroundColor: theme.colors.surfaceMuted,
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  pressed: {
    opacity: 0.86,
  },
  inactive: {
    opacity: 0.55,
  },
  label: {
    color: theme.colors.white,
    fontSize: theme.type.body,
    fontWeight: theme.type.weightBold,
  },
  quietLabel: {
    color: theme.colors.ink,
  },
});
