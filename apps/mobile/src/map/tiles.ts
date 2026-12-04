import { Directory, Paths } from 'expo-file-system';

/**
 * OSM raster tiles with the temporary 7-day cache documented in TASKS.md D1.
 * Shared by every map screen so the tile source is configured in one place.
 */
export const TILE_URL =
  process.env.EXPO_PUBLIC_TILE_URL?.trim() ||
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export const ATTRIBUTION = '© OpenStreetMap contributors';

const tileCacheDir = new Directory(Paths.cache, 'map-tiles');

// Ensure the directory exists before react-native-maps writes to it.
if (!tileCacheDir.exists) {
  tileCacheDir.create({ intermediates: true });
}

// Strip 'file://' for native react-native-maps compatibility.
export const TILE_CACHE_DIR = tileCacheDir.uri.replace('file://', '');

export const TILE_CACHE_MAX_AGE_S = 60 * 60 * 24 * 7;
