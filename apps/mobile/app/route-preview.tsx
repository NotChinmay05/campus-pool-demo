import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RoutePreviewMap, type RoutePreviewPoint } from '../src/components/RoutePreviewMap';
import { theme } from '../src/theme';

function single(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function parsePoint(lat: string, lng: string, label: string): RoutePreviewPoint | null {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { lat: latitude, lng: longitude, label: label.trim() || 'Selected point' };
}

/** Full-screen road-route preview opened from Home. */
export default function RoutePreviewScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();

  const origin = parsePoint(
    single(params.originLat),
    single(params.originLng),
    single(params.originLabel),
  );
  const destination = parsePoint(
    single(params.destLat),
    single(params.destLng),
    single(params.destLabel),
  );

  const goBack = (): void => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/home');
    }
  };

  if (!origin || !destination) {
    return (
      <SafeAreaView style={styles.invalid}>
        <Text style={styles.invalidTitle}>Route unavailable</Text>
        <Text style={styles.invalidBody}>
          The start or destination point is missing. Go back and choose the place again.
        </Text>
        <Pressable accessibilityRole="button" onPress={goBack} style={styles.backButton}>
          <Text style={styles.backText}>Back to Home</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.container}>
      <RoutePreviewMap origin={origin} destination={destination} />
      <SafeAreaView style={styles.overlay} edges={['top']} pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to Home"
          onPress={goBack}
          style={styles.backButton}
          hitSlop={8}
        >
          <Text style={styles.backText}>‹ Home</Text>
        </Pressable>
        <Text style={styles.attribution} pointerEvents="none">
          Route preview
        </Text>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.bg,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderWidth: 1,
    borderColor: theme.colors.line,
    paddingHorizontal: theme.spacing.lg,
    shadowColor: '#0b172a',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  backText: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
  },
  attribution: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightMedium,
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.sm,
    overflow: 'hidden',
  },
  invalid: {
    flex: 1,
    backgroundColor: theme.colors.bg,
    padding: theme.spacing.xl,
    gap: theme.spacing.md,
    justifyContent: 'center',
  },
  invalidTitle: {
    color: theme.colors.ink,
    fontSize: theme.type.display,
    fontWeight: theme.type.weightBlack,
  },
  invalidBody: {
    color: theme.colors.inkSecondary,
    fontSize: theme.type.small,
    lineHeight: 20,
  },
});
