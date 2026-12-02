/**
 * Design tokens adapted from the Campus Pool HTML prototype (APP.md 13.1).
 * Plain StyleSheet only: no UI kit.
 */
export const theme = {
  colors: {
    bg: '#edf3f8',
    surface: '#ffffff',
    surfaceMuted: '#f7fafc',
    ink: '#0b172a',
    inkSecondary: '#2f4a63',
    muted: '#64748b',
    line: '#dbe5ee',
    brand: '#0f9f7a',
    brandStrong: '#0b7f62',
    brandSoft: '#e3f7f0',
    green: '#22c55e',
    greenDark: '#15803d',
    gold: '#f59e0b',
    goldSoft: '#fff6df',
    red: '#ef4444',
    redSoft: '#fef2f2',
    white: '#ffffff',
    mapFallback: '#dbeafe',
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
    xxxl: 32,
  },
  radius: {
    sm: 10,
    md: 14,
    lg: 20,
    pill: 999,
  },
  type: {
    display: 24,
    title: 18,
    body: 15,
    small: 13,
    tiny: 11,
    weightRegular: '400' as const,
    weightMedium: '600' as const,
    weightBold: '700' as const,
    weightBlack: '800' as const,
  },
} as const;
