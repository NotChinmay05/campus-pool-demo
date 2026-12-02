import { useCallback, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { campus } from '../lib/dev';

export interface Coords {
  lat: number;
  lng: number;
  accuracy?: number;
  speed?: number;
  heading?: number;
}

export function useCurrentLocation() {
  const [coords, setCoords] = useState<Coords | null>(null);
  const [permission, setPermission] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      setPermission(status === 'granted' ? 'granted' : 'denied');
      if (status !== 'granted') {
        setError('Location permission denied');
        return null;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const next = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy ?? undefined,
        speed: position.coords.speed ?? undefined,
        heading: position.coords.heading ?? undefined,
      };
      setCoords(next);
      return next;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read your location');
      return null;
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { coords, permission, error, refresh };
}

/**
 * Watches location at an adaptive interval. Use 3-5s during pickup/ride and
 * 15-30s while only accepting rides.
 */
export function useLocationWatcher(
  enabled: boolean,
  intervalMs: number,
  onPoint?: (coords: Coords) => void,
) {
  const callbackRef = useRef(onPoint);
  callbackRef.current = onPoint;
  const [last, setLast] = useState<Coords | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let subscription: Location.LocationSubscription | null = null;
    let cancelled = false;

    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          setError('Location permission needed for live tracking');
          return;
        }
        subscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: intervalMs,
            distanceInterval: 5,
          },
          (position) => {
            if (cancelled) return;
            const next: Coords = {
              lat: position.coords.latitude,
              lng: position.coords.longitude,
              accuracy: position.coords.accuracy ?? undefined,
              speed: position.coords.speed ?? undefined,
              heading: position.coords.heading ?? undefined,
            };
            setLast(next);
            callbackRef.current?.(next);
          },
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Location watcher failed');
      }
    })();

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [enabled, intervalMs]);

  return { last, error, fallback: campus };
}
