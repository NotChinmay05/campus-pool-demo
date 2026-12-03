import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { theme } from '../theme';

interface AuthShellProps {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: ReactNode;
}

/** Shared layout for the four sign-in screens. */
export function AuthShell({ eyebrow, title, subtitle, children }: AuthShellProps) {
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.brandRow}>
            <View style={styles.brandMark}>
              <Text style={styles.brandMarkText}>CP</Text>
            </View>
            <View>
              <Text style={styles.brandName}>Campus Pool</Text>
              <Text style={styles.brandTag}>Share the ride. Split the cost.</Text>
            </View>
          </View>

          <View style={styles.heading}>
            <Text style={styles.eyebrow}>{eyebrow}</Text>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>
          </View>

          <View style={styles.card}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: theme.colors.bg,
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.xxl,
    gap: theme.spacing.xxl,
    justifyContent: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.brandStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMarkText: {
    color: theme.colors.white,
    fontSize: theme.type.body,
    fontWeight: theme.type.weightBlack,
    letterSpacing: 0.5,
  },
  brandName: {
    color: theme.colors.ink,
    fontSize: theme.type.body,
    fontWeight: theme.type.weightBlack,
    letterSpacing: -0.3,
  },
  brandTag: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightMedium,
  },
  heading: {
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
    fontSize: 28,
    fontWeight: theme.type.weightBlack,
    letterSpacing: -0.7,
    lineHeight: 34,
  },
  subtitle: {
    color: theme.colors.inkSecondary,
    fontSize: theme.type.small,
    lineHeight: 20,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.line,
    padding: theme.spacing.xl,
    gap: theme.spacing.md,
    shadowColor: '#0b172a',
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 4,
  },
});
