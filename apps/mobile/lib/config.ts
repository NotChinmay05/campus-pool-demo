import Constants from 'expo-constants';

function env(name: string, fallback: string): string {
  const value = process.env[name];
  if (typeof value === 'string' && value.trim()) return value.trim();
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  const v = extra[name];
  return typeof v === 'string' && v.trim() ? v.trim() : fallback;
}

export const config = {
  apiUrl: env('EXPO_PUBLIC_API_URL', 'http://localhost:4000').replace(/\/$/, ''),
  collegeName: env('EXPO_PUBLIC_COLLEGE_NAME', 'Demo Institute of Technology'),
  campusLat: Number(env('EXPO_PUBLIC_CAMPUS_LAT', '12.9141')),
  campusLng: Number(env('EXPO_PUBLIC_CAMPUS_LNG', '77.6101')),
};

export const socketUrl = config.apiUrl;
