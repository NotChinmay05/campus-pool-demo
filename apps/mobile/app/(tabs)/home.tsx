import { useQuery } from '@tanstack/react-query';
import { Directory, Paths } from 'expo-file-system';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MapView, { Marker, UrlTile } from 'react-native-maps';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fetchHealth, isApiConfigured } from '../../src/api/client';
import { LiveDot } from '../../src/components/LiveDot';
import { StatusChip, type ChipTone } from '../../src/components/StatusChip';
import { theme } from '../../src/theme';

const TILE_URL =
  process.env.EXPO_PUBLIC_TILE_URL?.trim() ||
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const tileCacheDir = new Directory(Paths.cache, 'map-tiles');

// Ensure the directory exists before react-native-maps writes to it
if (!tileCacheDir.exists) {
  tileCacheDir.create({ intermediates: true });
}

// Strip 'file://' for native react-native-maps compatibility
const TILE_CACHE_DIR = tileCacheDir.uri.replace('file://', '');

// Initial camera only. The marker never renders without a real GPS fix; the
// camera animates to the phone's position as soon as one arrives.
const FALLBACK_REGION = {
  latitude: 12.901,
  longitude: 77.501,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};

const POOR_ACCURACY_M = 50;

interface ChipState {
  label: string;
  detail?: string;
  tone: ChipTone;
}

export default function MapHomeScreen() {
  const mapRef = useRef<MapView>(null);
  const centeredOnce = useRef(false);

  const [permission, requestPermission] = Location.useForegroundPermissions();
  const [coords, setCoords] = useState<Location.LocationObjectCoords | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const granted = permission?.granted === true;

  const health = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    enabled: isApiConfigured,
    refetchInterval: 10_000,
    retry: 1,
  });

  useEffect(() => {
    if (!granted) return;
    let cancelled = false;
    let subscription: Location.LocationSubscription | undefined;
    setGpsError(null);

    void Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.High,
        distanceInterval: 3,
        timeInterval: 3000,
      },
      (location) => {
        if (cancelled) return;
        setCoords(location.coords);
        setGpsError(null);
      },
    )
      .then((sub) => {
        if (cancelled) {
          sub.remove();
        } else {
          subscription = sub;
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setGpsError(error instanceof Error ? error.message : 'Could not start GPS updates.');
        }
      });

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [granted, retryKey]);

  useEffect(() => {
    if (!coords || centeredOnce.current) return;
    centeredOnce.current = true;
    mapRef.current?.animateToRegion(
      {
        latitude: coords.latitude,
        longitude: coords.longitude,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      },
      700,
    );
  }, [coords]);

  const chip = computeChip(health.data, health.isError);

  const askForLocation = async (): Promise<void> => {
    setRequesting(true);
    try {
      const result = await requestPermission();
      if (result.granted) setRetryKey((value) => value + 1);
    } finally {
      setRequesting(false);
    }
  };

  const renderLocationBody = () => {
    if (!permission) {
      return <Text style={styles.bodyText}>Checking location permission…</Text>;
    }

    if (!permission.granted) {
      return (
        <>
          <Text style={styles.bodyText}>
            Campus Pool uses your phone&apos;s GPS to show your live position on the map. Nothing is
            simulated.
          </Text>
          <Text style={styles.rationale}>
            {permission.canAskAgain
              ? 'Allow foreground location to continue.'
              : 'Location is blocked for this app. Open Settings to allow it.'}
          </Text>
          <ActionButton
            label={permission.canAskAgain ? 'Allow location' : 'Open settings'}
            busy={requesting}
            onPress={() => {
              if (permission.canAskAgain) {
                void askForLocation();
              } else {
                void Linking.openSettings();
              }
            }}
          />
        </>
      );
    }

    if (gpsError) {
      return (
        <>
          <Text style={styles.errorText}>GPS stopped: {gpsError}</Text>
          <ActionButton
            label="Try again"
            onPress={() => {
              setGpsError(null);
              setRetryKey((value) => value + 1);
            }}
          />
        </>
      );
    }

    if (!coords) {
      return (
        <View style={styles.waitingRow}>
          <ActivityIndicator color={theme.colors.brandStrong} />
          <Text style={styles.bodyText}>Waiting for a GPS fix… step outside if you are indoors.</Text>
        </View>
      );
    }

    const accuracy = coords.accuracy;
    return (
      <>
        <Text style={styles.coords}>
          {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}
        </Text>
        <Text style={styles.bodyText}>
          {accuracy === null
            ? 'Accuracy unknown'
            : `Accuracy ±${Math.round(accuracy)} m`} · updated from this phone
        </Text>
        {accuracy !== null && accuracy > POOR_ACCURACY_M ? (
          <Text style={styles.warning}>
            GPS accuracy is low ({Math.round(accuracy)} m). Move outdoors for a better fix.
          </Text>
        ) : null}
      </>
    );
  };

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={FALLBACK_REGION}
        mapType={Platform.OS === 'android' ? 'none' : 'standard'}
        showsCompass={false}
        showsScale={false}
        toolbarEnabled={false}
        rotateEnabled={false}
      >
        <UrlTile
          urlTemplate={TILE_URL}
          maximumZ={19}
          shouldReplaceMapContent
          tileCachePath={TILE_CACHE_DIR}
          tileCacheMaxAge={60 * 60 * 24 * 7}
        />
        {coords ? (
          <Marker
            coordinate={{ latitude: coords.latitude, longitude: coords.longitude }}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <LiveDot />
          </Marker>
        ) : null}
      </MapView>

      <SafeAreaView style={styles.overlay} pointerEvents="box-none" edges={['top', 'bottom']}>
        <View style={styles.topRow} pointerEvents="box-none">
          <View style={styles.brandCard}>
            <Text style={styles.brandName}>Campus Pool</Text>
            <Text style={styles.brandTag}>Share the ride. Split the cost.</Text>
          </View>
          <StatusChip label={chip.label} detail={chip.detail} tone={chip.tone} />
        </View>

        <View style={styles.spacer} pointerEvents="none" />

        <Text style={styles.attribution} pointerEvents="none">
          © OpenStreetMap contributors
        </Text>

        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Your live location</Text>
            <View style={[styles.liveBadge, coords ? styles.liveBadgeOn : styles.liveBadgeOff]}>
              <View style={[styles.liveDot, coords ? styles.liveDotOn : styles.liveDotOff]} />
              <Text style={styles.liveText}>{coords ? 'Live GPS' : 'GPS'}</Text>
            </View>
          </View>
          {renderLocationBody()}
          <Text style={styles.footnote}>
            Positions come only from device GPS reports. Map data © OpenStreetMap contributors.
          </Text>
        </View>
      </SafeAreaView>
    </View>
  );
}

function computeChip(
  health: { checks: { database: 'ok' | 'down'; routing: 'ok' | 'down' } } | undefined,
  isError: boolean,
): ChipState {
  if (!isApiConfigured) {
    return {
      label: 'Server: not configured',
      detail: 'Set EXPO_PUBLIC_API_URL in .env',
      tone: 'warn',
    };
  }
  if (isError) {
    return { label: 'Server: unreachable', detail: 'Start npm run dev:api', tone: 'error' };
  }
  if (health) {
    if (health.checks.routing === 'down') {
      return { label: 'Server: connected', detail: 'Routing: down', tone: 'warn' };
    }
    if (health.checks.database === 'down') {
      return { label: 'Server: connected', detail: 'Database: down', tone: 'warn' };
    }
    return { label: 'Server: connected', detail: 'Routing: OK', tone: 'ok' };
  }
  return { label: 'Server: checking…', tone: 'neutral' };
}

function ActionButton({
  label,
  onPress,
  busy = false,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [styles.button, pressed && styles.buttonPressed, busy && styles.buttonBusy]}
    >
      <Text style={styles.buttonText}>{busy ? 'Waiting…' : label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.mapFallback,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.sm,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  brandCard: {
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    paddingVertical: 8,
    paddingHorizontal: 12,
    flexShrink: 1,
    shadowColor: '#0b172a',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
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
    marginTop: 1,
  },
  spacer: {
    flex: 1,
  },
  attribution: {
    alignSelf: 'flex-end',
    color: theme.colors.inkSecondary,
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightMedium,
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.sm,
    overflow: 'hidden',
    marginBottom: theme.spacing.sm,
  },
  sheet: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    paddingBottom: theme.spacing.xl,
    borderWidth: 1,
    borderColor: theme.colors.line,
    shadowColor: '#0b172a',
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
    gap: theme.spacing.sm,
  },
  handle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.colors.line,
    marginBottom: theme.spacing.xs,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  sheetTitle: {
    color: theme.colors.ink,
    fontSize: theme.type.title,
    fontWeight: theme.type.weightBlack,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: theme.radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  liveBadgeOn: {
    backgroundColor: theme.colors.brandSoft,
  },
  liveBadgeOff: {
    backgroundColor: theme.colors.surfaceMuted,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  liveDotOn: {
    backgroundColor: theme.colors.green,
  },
  liveDotOff: {
    backgroundColor: theme.colors.muted,
  },
  liveText: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightBold,
  },
  bodyText: {
    color: theme.colors.inkSecondary,
    fontSize: theme.type.small,
    lineHeight: 19,
    flexShrink: 1,
  },
  rationale: {
    color: theme.colors.muted,
    fontSize: theme.type.small,
  },
  coords: {
    color: theme.colors.ink,
    fontSize: theme.type.display,
    fontWeight: theme.type.weightBlack,
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  warning: {
    color: '#92400e',
    backgroundColor: theme.colors.goldSoft,
    borderRadius: theme.radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightMedium,
  },
  errorText: {
    color: theme.colors.red,
    backgroundColor: theme.colors.redSoft,
    borderRadius: theme.radius.sm,
    padding: 10,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightMedium,
  },
  waitingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  button: {
    minHeight: 44,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.brandStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.xl,
    marginTop: theme.spacing.xs,
  },
  buttonPressed: {
    backgroundColor: theme.colors.brand,
  },
  buttonBusy: {
    opacity: 0.66,
  },
  buttonText: {
    color: theme.colors.white,
    fontSize: theme.type.body,
    fontWeight: theme.type.weightBold,
  },
  footnote: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
    lineHeight: 15,
    marginTop: theme.spacing.xs,
  },
});
