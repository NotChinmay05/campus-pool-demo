import { useQuery } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MapView, { Marker, UrlTile } from 'react-native-maps';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Place, SnapResponse } from '@campus-pool/shared';
import { fetchHealth, isApiConfigured } from '../../src/api/client';
import { friendlyErrorMessage } from '../../src/api/errors';
import { snapPlace } from '../../src/api/places';
import { LiveDot } from '../../src/components/LiveDot';
import { PlaceSearchPanel } from '../../src/components/PlaceSearchPanel';
import { SavedPlaces, type SavedPlaceCandidate } from '../../src/components/SavedPlaces';
import { StatusChip, type ChipTone } from '../../src/components/StatusChip';
import { formatDistanceM } from '../../src/format';
import { ATTRIBUTION, TILE_CACHE_DIR, TILE_CACHE_MAX_AGE_S, TILE_URL } from '../../src/map/tiles';
import { theme } from '../../src/theme';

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
  const pinRequestId = useRef(0);
  const lastDropAt = useRef(0);
  const router = useRouter();

  const [permission, requestPermission] = Location.useForegroundPermissions();
  const [coords, setCoords] = useState<Location.LocationObjectCoords | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const [searchOpen, setSearchOpen] = useState(false);
  const [selected, setSelected] = useState<SavedPlaceCandidate | null>(null);
  const [pin, setPin] = useState<SnapResponse | null>(null);
  const [pinPending, setPinPending] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const focusMap = (lat: number, lng: number): void => {
    mapRef.current?.animateToRegion(
      { latitude: lat, longitude: lng, latitudeDelta: 0.008, longitudeDelta: 0.008 },
      500,
    );
  };

  /** Tap or long-press: snap the dropped point to the nearest road. */
  const dropPin = async (lat: number, lng: number): Promise<void> => {
    // A long-press can also emit a press on some platforms; keep one snap.
    const now = Date.now();
    if (now - lastDropAt.current < 500) return;
    lastDropAt.current = now;

    setSearchOpen(false);
    setNotice(null);
    setPinError(null);
    const requestId = pinRequestId.current + 1;
    pinRequestId.current = requestId;
    setPinPending(true);

    try {
      const result = await snapPlace({ lat, lng });
      if (pinRequestId.current !== requestId) return;
      setPin(result);
      setSelected({
        label: result.name ?? result.label,
        lat: result.snapped.lat,
        lng: result.snapped.lng,
      });
      focusMap(result.snapped.lat, result.snapped.lng);
    } catch (error) {
      if (pinRequestId.current !== requestId) return;
      setPin(null);
      setSelected(null);
      setPinError(friendlyErrorMessage(error));
    } finally {
      if (pinRequestId.current === requestId) setPinPending(false);
    }
  };

  const choosePlace = (place: Place): void => {
    pinRequestId.current += 1;
    setPin(null);
    setPinError(null);
    setPinPending(false);
    setNotice(null);
    setSearchOpen(false);
    setSelected({ label: place.name, lat: place.lat, lng: place.lng });
    focusMap(place.lat, place.lng);
  };

  const chooseSavedPlace = (place: SavedPlaceCandidate): void => {
    pinRequestId.current += 1;
    setPin(null);
    setPinError(null);
    setPinPending(false);
    setNotice(null);
    setSelected(place);
    focusMap(place.lat, place.lng);
  };

  const clearDestination = (): void => {
    pinRequestId.current += 1;
    setSelected(null);
    setPin(null);
    setPinError(null);
    setPinPending(false);
    setNotice(null);
  };

  const openRoutePreview = (): void => {
    if (!selected) return;
    if (!coords) {
      setNotice('Wait for a GPS fix so the route can start from your position.');
      return;
    }
    setNotice(null);
    router.push({
      pathname: '/route-preview',
      params: {
        originLat: String(coords.latitude),
        originLng: String(coords.longitude),
        originLabel: 'Your location',
        destLat: String(selected.lat),
        destLng: String(selected.lng),
        destLabel: selected.label,
      },
    });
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
        onPress={(event) => void dropPin(event.nativeEvent.coordinate.latitude, event.nativeEvent.coordinate.longitude)}
        onLongPress={(event) =>
          void dropPin(event.nativeEvent.coordinate.latitude, event.nativeEvent.coordinate.longitude)
        }
      >
        <UrlTile
          urlTemplate={TILE_URL}
          maximumZ={19}
          shouldReplaceMapContent
          tileCachePath={TILE_CACHE_DIR}
          tileCacheMaxAge={TILE_CACHE_MAX_AGE_S}
        />
        {coords ? (
          <Marker
            coordinate={{ latitude: coords.latitude, longitude: coords.longitude }}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <LiveDot />
          </Marker>
        ) : null}
        {selected ? (
          <Marker
            coordinate={{ latitude: selected.lat, longitude: selected.lng }}
            title="Destination"
            description={selected.label}
            pinColor={theme.colors.red}
          />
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

        {searchOpen ? (
          <PlaceSearchPanel
            near={coords ? { lat: coords.latitude, lng: coords.longitude } : null}
            onSelect={choosePlace}
            onClose={() => setSearchOpen(false)}
          />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Where to? Search for a place"
            onPress={() => setSearchOpen(true)}
            style={({ pressed }) => [styles.searchBar, pressed && styles.searchBarPressed]}
          >
            <View style={styles.searchIcon}>
              <Text style={styles.searchIconText}>⌕</Text>
            </View>
            <View style={styles.searchText}>
              <Text style={styles.searchTitle}>Where to?</Text>
              <Text style={styles.searchSubtitle}>Search campus or a landmark</Text>
            </View>
            <Text style={styles.searchAction}>Search</Text>
          </Pressable>
        )}

        <View style={styles.spacer} pointerEvents="none" />

        <Text style={styles.attribution} pointerEvents="none">
          {ATTRIBUTION}
        </Text>

        {!searchOpen ? (
          <View style={styles.sheet}>
            <View style={styles.handle} />
            <ScrollView
              style={styles.sheetScroll}
              contentContainerStyle={styles.sheetContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>
                  {selected ? 'Trip preview' : 'Your live location'}
                </Text>
                <View style={[styles.liveBadge, coords ? styles.liveBadgeOn : styles.liveBadgeOff]}>
                  <View style={[styles.liveDot, coords ? styles.liveDotOn : styles.liveDotOff]} />
                  <Text style={styles.liveText}>{coords ? 'Live GPS' : 'GPS'}</Text>
                </View>
              </View>

              {selected ? (
                <View style={styles.destinationCard}>
                  <View style={styles.destinationHeader}>
                    <View style={styles.destinationDot} />
                    <View style={styles.destinationText}>
                      <Text style={styles.destinationLabel}>{selected.label}</Text>
                      <Text style={styles.destinationMeta}>
                        {pin
                          ? `Pin snapped ${formatDistanceM(pin.distanceM)} to ${
                              pin.name ?? 'the nearest road'
                            }`
                          : `${selected.lat.toFixed(5)}, ${selected.lng.toFixed(5)}`}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.destinationActions}>
                    <ActionButton label="Preview route" onPress={openRoutePreview} />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Clear destination"
                      onPress={clearDestination}
                      style={styles.clearButton}
                    >
                      <Text style={styles.clearText}>Clear</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                renderLocationBody()
              )}

              {pinPending ? (
                <View style={styles.waitingRow}>
                  <ActivityIndicator color={theme.colors.brandStrong} />
                  <Text style={styles.bodyText}>Snapping the pin to the nearest road…</Text>
                </View>
              ) : null}
              {pinError ? <Text style={styles.errorText}>{pinError}</Text> : null}
              {notice ? <Text style={styles.noticeText}>{notice}</Text> : null}

              <View style={styles.divider} />

              <SavedPlaces candidate={selected} onSelect={chooseSavedPlace} />

              <Text style={styles.footnote}>
                Positions come only from device GPS reports. Tap or long-press the map to drop a pin;
                map data © OpenStreetMap contributors.
              </Text>
            </ScrollView>
          </View>
        ) : null}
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
  searchBar: {
    marginTop: theme.spacing.sm,
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.line,
    paddingHorizontal: theme.spacing.md,
    shadowColor: '#0b172a',
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  searchBarPressed: {
    backgroundColor: theme.colors.surfaceMuted,
  },
  searchIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: theme.colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchIconText: {
    color: theme.colors.brandStrong,
    fontSize: 20,
    fontWeight: theme.type.weightBlack,
    marginTop: -2,
  },
  searchText: {
    flex: 1,
    gap: 1,
  },
  searchTitle: {
    color: theme.colors.ink,
    fontSize: theme.type.body,
    fontWeight: theme.type.weightBold,
  },
  searchSubtitle: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
  },
  searchAction: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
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
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    shadowColor: '#0b172a',
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
    maxHeight: '58%',
  },
  sheetScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  sheetContent: {
    gap: theme.spacing.sm,
    paddingBottom: theme.spacing.xs,
  },
  handle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.colors.line,
    marginBottom: theme.spacing.sm,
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
  noticeText: {
    color: '#92400e',
    backgroundColor: theme.colors.goldSoft,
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
  destinationCard: {
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.surfaceMuted,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    padding: theme.spacing.md,
  },
  destinationHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
  },
  destinationDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.colors.red,
    marginTop: 5,
  },
  destinationText: {
    flex: 1,
    gap: 2,
  },
  destinationLabel: {
    color: theme.colors.ink,
    fontSize: theme.type.body,
    fontWeight: theme.type.weightBold,
    lineHeight: 20,
  },
  destinationMeta: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
    lineHeight: 16,
  },
  destinationActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  clearButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md,
  },
  clearText: {
    color: theme.colors.muted,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: theme.colors.line,
    marginVertical: theme.spacing.xs,
  },
  button: {
    minHeight: 44,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.brandStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.xl,
    marginTop: theme.spacing.xs,
    flexShrink: 0,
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
