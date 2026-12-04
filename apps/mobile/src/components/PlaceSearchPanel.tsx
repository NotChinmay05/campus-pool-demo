import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { LatLngPoint, Place } from '@campus-pool/shared';
import { isApiConfigured } from '../api/client';
import { friendlyErrorMessage } from '../api/errors';
import { searchPlaces } from '../api/places';
import { formatDistanceM } from '../format';
import { theme } from '../theme';

const MIN_SEARCH_CHARS = 3;
const DEBOUNCE_MS = 600;

interface PlaceSearchPanelProps {
  near: LatLngPoint | null;
  onSelect: (place: Place) => void;
  onClose: () => void;
}

/**
 * Debounced place search (APP.md 13.3): campus places first, then Nominatim.
 * The query only runs after 600 ms of no typing and at least 3 characters.
 */
export function PlaceSearchPanel({ near, onSelect, onClose }: PlaceSearchPanelProps) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const active = debounced.length >= MIN_SEARCH_CHARS;
  const search = useQuery({
    queryKey: ['place-search', debounced, near?.lat ?? null, near?.lng ?? null],
    queryFn: () =>
      searchPlaces({
        q: debounced,
        near,
      }),
    enabled: active && isApiConfigured,
    staleTime: 60_000,
    retry: 1,
  });

  const waitingForDebounce = query.trim().length >= MIN_SEARCH_CHARS && query.trim() !== debounced;

  return (
    <View style={styles.card}>
      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          placeholder="Search campus or a landmark"
          placeholderTextColor={theme.colors.muted}
          autoFocus
          autoCorrect={false}
          autoCapitalize="words"
          returnKeyType="search"
          accessibilityLabel="Search for a place"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close place search"
          onPress={onClose}
          style={styles.cancel}
          hitSlop={8}
        >
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </View>

      {!isApiConfigured ? (
        <Text style={styles.error}>EXPO_PUBLIC_API_URL is missing. Set it in .env and restart Expo.</Text>
      ) : query.trim().length > 0 && query.trim().length < MIN_SEARCH_CHARS ? (
        <Text style={styles.hint}>Type at least {MIN_SEARCH_CHARS} characters.</Text>
      ) : !active ? (
        <Text style={styles.hint}>Search a campus building, gate or nearby landmark.</Text>
      ) : search.isLoading || waitingForDebounce ? (
        <View style={styles.statusRow}>
          <ActivityIndicator color={theme.colors.brandStrong} />
          <Text style={styles.hint}>Searching…</Text>
        </View>
      ) : search.isError ? (
        <View style={styles.statusColumn}>
          <Text style={styles.error}>{friendlyErrorMessage(search.error)}</Text>
          <Pressable accessibilityRole="button" onPress={() => void search.refetch()}>
            <Text style={styles.retry}>Try again</Text>
          </Pressable>
        </View>
      ) : search.data && search.data.length === 0 ? (
        <Text style={styles.hint}>No place matched “{debounced}”. Try another name.</Text>
      ) : search.data ? (
        <ScrollView
          style={styles.results}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {search.data.map((place) => (
            <Pressable
              key={place.id}
              accessibilityRole="button"
              accessibilityLabel={`Use ${place.name}`}
              onPress={() => onSelect(place)}
              style={({ pressed }) => [styles.result, pressed && styles.resultPressed]}
            >
              <View style={styles.resultText}>
                <Text style={styles.resultName} numberOfLines={1}>
                  {place.name}
                </Text>
                <Text style={styles.resultMeta} numberOfLines={1}>
                  {place.source === 'SEED' ? 'Campus place' : 'Map result'}
                  {place.category ? ` · ${place.category}` : ''}
                  {place.distanceM !== null ? ` · ${formatDistanceM(place.distanceM)} away` : ''}
                </Text>
              </View>
              <Text style={styles.resultAction}>Use</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <Text style={styles.footnote}>
        Results © OpenStreetMap contributors. Searches are cached on the server for 7 days.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.line,
    padding: theme.spacing.md,
    marginTop: theme.spacing.sm,
    gap: theme.spacing.sm,
    shadowColor: '#0b172a',
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
    zIndex: 10,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  input: {
    flex: 1,
    minHeight: 44,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceMuted,
    borderWidth: 1,
    borderColor: theme.colors.line,
    paddingHorizontal: theme.spacing.md,
    color: theme.colors.ink,
    fontSize: theme.type.body,
  },
  cancel: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.xs,
  },
  cancelText: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
  },
  hint: {
    color: theme.colors.muted,
    fontSize: theme.type.small,
    lineHeight: 18,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
  },
  statusColumn: {
    gap: 6,
    paddingVertical: theme.spacing.xs,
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
  results: {
    maxHeight: 260,
  },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
    minHeight: 52,
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.line,
  },
  resultPressed: {
    backgroundColor: theme.colors.surfaceMuted,
  },
  resultText: {
    flex: 1,
    gap: 2,
  },
  resultName: {
    color: theme.colors.ink,
    fontSize: theme.type.body,
    fontWeight: theme.type.weightBold,
  },
  resultMeta: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
  },
  resultAction: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
  },
  footnote: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
    lineHeight: 15,
  },
});
