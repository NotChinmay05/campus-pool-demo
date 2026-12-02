import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Place, PlaceSearchResult } from '@campus-pool/shared';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../lib/endpoints';
import { colors, radius } from './ui';

export function PlacePicker({
  label,
  value,
  placeholder,
  onChange,
  near,
  showCurrentLocation = true,
}: {
  label: string;
  value: Place | null;
  placeholder: string;
  onChange: (place: Place) => void;
  near?: { lat: number; lng: number } | null;
  showCurrentLocation?: boolean;
}) {
  const [open, setOpen] = useState(!value);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const found = await mobileApi.placeSearch(trimmed, near ?? undefined);
        if (!cancelled) setResults(found);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Search failed');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, near, open]);

  const hint = useMemo(() => {
    if (!near) return 'Search campus places or type an address';
    return `Near ${near.lat.toFixed(3)}, ${near.lng.toFixed(3)}`;
  }, [near]);

  const useCurrent = async () => {
    const source = near;
    if (!source) return;
    setLocating(true);
    setError(null);
    try {
      const reversed = await mobileApi.reverse(source.lat, source.lng);
      onChange({ lat: source.lat, lng: source.lng, label: reversed.label || 'Current location' });
      setOpen(false);
      setQuery('');
    } catch {
      onChange({ lat: source.lat, lng: source.lng, label: 'Current location' });
      setOpen(false);
    } finally {
      setLocating(false);
    }
  };

  const selected = (place: Place) => {
    onChange(place);
    setOpen(false);
    setQuery('');
    setResults([]);
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <Pressable onPress={() => setOpen((v) => !v)} style={styles.selected}>
        <Ionicons
          name={label.toLowerCase().includes('drop') || label.toLowerCase().includes('destination') ? 'flag-outline' : 'location-outline'}
          size={18}
          color={value ? colors.primary : colors.faint}
        />
        <View style={{ flex: 1 }}>
          <Text style={[styles.selectedLabel, !value && styles.placeholder]} numberOfLines={1}>
            {value?.label ?? placeholder}
          </Text>
          {value ? (
            <Text style={styles.coords}>
              {value.lat.toFixed(5)}, {value.lng.toFixed(5)}
            </Text>
          ) : null}
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.faint} />
      </Pressable>

      {open ? (
        <View style={styles.panel}>
          <View style={styles.searchRow}>
            <Ionicons name="search" size={17} color={colors.faint} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={placeholder}
              placeholderTextColor={colors.faint}
              style={styles.searchInput}
              autoFocus
            />
            {loading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
          </View>
          <Text style={styles.hint}>{hint}</Text>

          {showCurrentLocation && near ? (
            <Pressable onPress={useCurrent} style={styles.resultRow} disabled={locating}>
              <View style={styles.resultIcon}>
                <Ionicons name="navigate" size={15} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.resultLabel}>{locating ? 'Locating…' : 'Use my current location'}</Text>
                <Text style={styles.resultSub}>Snap to the nearest campus pickup point</Text>
              </View>
            </Pressable>
          ) : null}

          {error ? <Text style={styles.error}>{error}</Text> : null}

          {results.map((result) => (
            <Pressable key={result.place_id} onPress={() => selected(result)} style={styles.resultRow}>
              <View style={styles.resultIcon}>
                <Ionicons name="pin" size={15} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.resultLabel} numberOfLines={1}>
                  {result.label}
                </Text>
                <Text style={styles.resultSub}>
                  {result.source === 'campus' ? 'Campus place' : 'OpenStreetMap'} · {result.lat.toFixed(4)},{' '}
                  {result.lng.toFixed(4)}
                </Text>
              </View>
            </Pressable>
          ))}

          {!loading && query.trim().length >= 2 && results.length === 0 ? (
            <Text style={styles.hint}>No places found. Try a landmark or campus block.</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontSize: 12.5, fontWeight: '600', color: colors.muted },
  selected: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  selectedLabel: { fontSize: 14.5, fontWeight: '600', color: colors.text },
  placeholder: { color: colors.faint, fontWeight: '400' },
  coords: { fontSize: 10.5, color: colors.faint, marginTop: 1 },
  panel: {
    backgroundColor: '#fff',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 6,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f5f8fc',
    borderRadius: radius.sm,
    paddingHorizontal: 10,
  },
  searchInput: { flex: 1, minHeight: 42, fontSize: 14, color: colors.text },
  hint: { fontSize: 10.5, color: colors.faint, paddingHorizontal: 2 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  resultIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultLabel: { fontSize: 13.5, fontWeight: '600', color: colors.text },
  resultSub: { fontSize: 10.5, color: colors.muted, marginTop: 1 },
  error: { fontSize: 11.5, color: colors.danger },
});
