import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, UrlTile } from 'react-native-maps';
import { isApiConfigured } from '../api/client';
import { friendlyErrorMessage } from '../api/errors';
import { previewRoute } from '../api/places';
import { formatDistanceM, formatDurationS } from '../format';
import { ATTRIBUTION, TILE_CACHE_DIR, TILE_CACHE_MAX_AGE_S, TILE_URL } from '../map/tiles';
import { theme } from '../theme';

export interface RoutePreviewPoint {
  lat: number;
  lng: number;
  label: string;
}

interface RoutePreviewMapProps {
  origin: RoutePreviewPoint;
  destination: RoutePreviewPoint;
}

function regionFor(origin: RoutePreviewPoint, destination: RoutePreviewPoint) {
  const latitudeDelta = Math.max(Math.abs(origin.lat - destination.lat) * 2.4, 0.004);
  const longitudeDelta = Math.max(Math.abs(origin.lng - destination.lng) * 2.4, 0.004);
  return {
    latitude: (origin.lat + destination.lat) / 2,
    longitude: (origin.lng + destination.lng) / 2,
    latitudeDelta,
    longitudeDelta,
  };
}

/**
 * Reusable real road-route preview: OSRM geometry as a polyline plus distance
 * and duration (APP.md 10 Routes, 13.3). Later phases reuse this for offers.
 */
export function RoutePreviewMap({ origin, destination }: RoutePreviewMapProps) {
  const mapRef = useRef<MapView>(null);
  const [mapReady, setMapReady] = useState(false);

  const route = useQuery({
    queryKey: [
      'route-preview',
      origin.lat.toFixed(6),
      origin.lng.toFixed(6),
      destination.lat.toFixed(6),
      destination.lng.toFixed(6),
    ],
    queryFn: () => previewRoute([origin, destination]),
    enabled: isApiConfigured,
    staleTime: 60_000,
    retry: 1,
  });

  useEffect(() => {
    if (!mapReady || !route.data) return;
    mapRef.current?.fitToCoordinates(
      route.data.geometry.map((point) => ({ latitude: point.lat, longitude: point.lng })),
      {
        edgePadding: { top: 120, right: 56, bottom: 240, left: 56 },
        animated: true,
      },
    );
  }, [mapReady, route.data]);

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={regionFor(origin, destination)}
        mapType={Platform.OS === 'android' ? 'none' : 'standard'}
        onMapReady={() => setMapReady(true)}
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
          tileCacheMaxAge={TILE_CACHE_MAX_AGE_S}
        />

        {route.data ? (
          <Polyline
            coordinates={route.data.geometry.map((point) => ({
              latitude: point.lat,
              longitude: point.lng,
            }))}
            strokeColor={theme.colors.brandStrong}
            strokeWidth={5}
          />
        ) : null}

        <Marker
          coordinate={{ latitude: origin.lat, longitude: origin.lng }}
          title="Start"
          description={origin.label}
          pinColor={theme.colors.brandStrong}
        />
        <Marker
          coordinate={{ latitude: destination.lat, longitude: destination.lng }}
          title="Destination"
          description={destination.label}
          pinColor={theme.colors.red}
        />
      </MapView>

      <Text style={styles.attribution} pointerEvents="none">
        {ATTRIBUTION}
      </Text>

      <View style={styles.summary}>
        <View style={styles.pointRow}>
          <View style={[styles.pointDot, { backgroundColor: theme.colors.brandStrong }]} />
          <Text style={styles.pointText} numberOfLines={1}>
            {origin.label}
          </Text>
        </View>
        <View style={styles.pointRow}>
          <View style={[styles.pointDot, { backgroundColor: theme.colors.red }]} />
          <Text style={styles.pointText} numberOfLines={1}>
            {destination.label}
          </Text>
        </View>

        {!isApiConfigured ? (
          <Text style={styles.error}>
            EXPO_PUBLIC_API_URL is missing. Set it in .env and restart Expo.
          </Text>
        ) : route.isLoading ? (
          <View style={styles.statusRow}>
            <ActivityIndicator color={theme.colors.brandStrong} />
            <Text style={styles.muted}>Finding a road route…</Text>
          </View>
        ) : route.isError ? (
          <View style={styles.errorBlock}>
            <Text style={styles.error}>{friendlyErrorMessage(route.error)}</Text>
            <Pressable accessibilityRole="button" onPress={() => void route.refetch()}>
              <Text style={styles.retry}>Try again</Text>
            </Pressable>
          </View>
        ) : route.data ? (
          <View style={styles.metrics}>
            <View style={styles.metric}>
              <Text style={styles.metricValue}>{formatDistanceM(route.data.distanceM)}</Text>
              <Text style={styles.metricLabel}>Distance</Text>
            </View>
            <View style={styles.metric}>
              <Text style={styles.metricValue}>{formatDurationS(route.data.durationS)}</Text>
              <Text style={styles.metricLabel}>Estimated time</Text>
            </View>
            <View style={styles.metric}>
              <Text style={styles.metricValue}>{route.data.geometry.length}</Text>
              <Text style={styles.metricLabel}>Route points</Text>
            </View>
          </View>
        ) : null}

        <Text style={styles.footnote}>
          Real road route from the local OSRM engine. Map data © OpenStreetMap contributors.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.mapFallback,
  },
  attribution: {
    position: 'absolute',
    top: theme.spacing.sm,
    right: theme.spacing.md,
    color: theme.colors.inkSecondary,
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightMedium,
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.sm,
    overflow: 'hidden',
  },
  summary: {
    position: 'absolute',
    left: theme.spacing.lg,
    right: theme.spacing.lg,
    bottom: theme.spacing.xl,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.line,
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
    shadowColor: '#0b172a',
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  pointRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  pointDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  pointText: {
    color: theme.colors.ink,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
    flex: 1,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
  },
  muted: {
    color: theme.colors.muted,
    fontSize: theme.type.small,
  },
  errorBlock: {
    gap: 4,
  },
  error: {
    color: theme.colors.red,
    fontSize: theme.type.small,
    lineHeight: 18,
  },
  retry: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
  },
  metrics: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.line,
    paddingTop: theme.spacing.sm,
  },
  metric: {
    flex: 1,
    gap: 1,
  },
  metricValue: {
    color: theme.colors.ink,
    fontSize: theme.type.title,
    fontWeight: theme.type.weightBlack,
    letterSpacing: -0.4,
  },
  metricLabel: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
  },
  footnote: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
    lineHeight: 15,
  },
});
