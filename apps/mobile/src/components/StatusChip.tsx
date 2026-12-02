import { StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';

export type ChipTone = 'ok' | 'warn' | 'error' | 'neutral';

const toneColor: Record<ChipTone, string> = {
  ok: theme.colors.green,
  warn: theme.colors.gold,
  error: theme.colors.red,
  neutral: theme.colors.muted,
};

interface StatusChipProps {
  label: string;
  detail?: string;
  tone: ChipTone;
}

/** Compact live status pill used over the map. */
export function StatusChip({ label, detail, tone }: StatusChipProps) {
  return (
    <View style={styles.chip} accessibilityRole="text" accessibilityLabel={`${label}${detail ? `, ${detail}` : ''}`}>
      <View style={[styles.dot, { backgroundColor: toneColor[tone] }]} />
      <View style={styles.textBlock}>
        <Text style={styles.label}>{label}</Text>
        {detail ? <Text style={[styles.detail, tone === 'error' && styles.detailError]}>{detail}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.line,
    paddingVertical: 8,
    paddingHorizontal: 12,
    shadowColor: '#0b172a',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  textBlock: {
    flexShrink: 1,
  },
  label: {
    color: theme.colors.ink,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
  },
  detail: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightMedium,
    marginTop: 1,
  },
  detailError: {
    color: theme.colors.red,
  },
});
