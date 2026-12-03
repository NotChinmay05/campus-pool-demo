import React, { useEffect, useRef } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, UrlTile, type Region } from 'react-native-maps';
import { campus } from '../lib/dev';
import { Directory, Paths } from 'expo-file-system';

export interface MapPoint {
  lat: number;
  lng: number;
  title?: string;
  description?: string;
  color?: string;
}
const tileCacheDir = new Directory(Paths.cache, 'map-tiles');

if (!tileCacheDir.exists) {
  tileCacheDir.create({ intermediates: true });
}

// Strip 'file://' for native react-native-maps compatibility
const TILE_CACHE_DIR = tileCacheDir.uri.replace('file://', '');

const DEFAULT_DELTA = 0.035;

export function AppMap({
  points = [],
  route = [],
  height = 240,
  showsUserLocation = true,
  interactive = true,
  initialRegion,
  style,
}: {
  points?: MapPoint[];
  route?: Array<{ lat: number; lng: number }>;
  height?: number;
  showsUserLocation?: boolean;
  interactive?: boolean;
  initialRegion?: Region;
  style?: object;
}) {
  const ref = useRef<MapView | null>(null);

  const coords = [
    ...points.map((p) => ({ latitude: p.lat, longitude: p.lng })),
    ...route.map((p) => ({ latitude: p.lat, longitude: p.lng })),
  ];

  useEffect(() => {
    if (!ref.current || coords.length < 2) return;
    const timer = setTimeout(() => {
      ref.current?.fitToCoordinates(coords, {
        edgePadding: { top: 48, right: 40, bottom: 48, left: 40 },
        animated: true,
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [coords.length, points.map((p) => `${p.lat},${p.lng}`).join('|'), route.length]);

  const center = coords[0] ?? { latitude: campus.lat, longitude: campus.lng };

  return (
    <View style={[styles.wrap, { height }, style]}>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        initialRegion={
          initialRegion ?? {
            latitude: center.latitude,
            longitude: center.longitude,
            latitudeDelta: DEFAULT_DELTA,
            longitudeDelta: DEFAULT_DELTA,
          }
        }
        mapType={Platform.OS === 'android' ? 'none' : 'mutedStandard'}
        showsUserLocation={showsUserLocation}
        showsMyLocationButton={false}
        scrollEnabled={interactive}
        zoomEnabled={interactive}
        pitchEnabled={interactive}
        rotateEnabled={interactive}
        toolbarEnabled={false}
      >
        <UrlTile
          urlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maximumZ={19}
          flipY={false}
          tileSize={256}
          shouldReplaceMapContent
          tileCachePath={TILE_CACHE_DIR}
          tileCacheMaxAge={60 * 60 * 24 * 7}
        />
        {route.length >= 2 ? (
          <Polyline coordinates={coords.slice(points.length)} strokeColor="#156bb8" strokeWidth={4} lineCap="round" lineJoin="round" />
        ) : null}
        {points.map((point, index) => (
          <Marker
            key={`${point.lat}-${point.lng}-${index}`}
            coordinate={{ latitude: point.lat, longitude: point.lng }}
            title={point.title ?? `Point ${index + 1}`}
            description={point.description}
            pinColor={point.color ?? '#156bb8'}
          />
        ))}
      </MapView>
      <View pointerEvents="none" style={styles.attribution}>
        <Text style={styles.attributionText}>© OpenStreetMap contributors</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#dbe7f3',
  },
  attribution: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    backgroundColor: 'rgba(255,255,255,0.88)',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  attributionText: { fontSize: 9, color: '#475569' },
});
