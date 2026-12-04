import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { haversineDistanceM, type SavedPlace } from '@campus-pool/shared';
import { friendlyErrorMessage } from '../api/errors';
import { fetchSavedPlaces, replaceSavedPlaces } from '../api/places';
import { theme } from '../theme';

const MAX_SAVED_PLACES = 10;
const SAME_PLACE_M = 15;

export interface SavedPlaceCandidate {
  label: string;
  lat: number;
  lng: number;
}

interface SavedPlacesProps {
  /** The current search result or snapped pin, offered for saving. */
  candidate: SavedPlaceCandidate | null;
  onSelect: (place: SavedPlaceCandidate) => void;
}

type EditorState =
  | { mode: 'add'; label: string }
  | { mode: 'edit'; id: string; label: string }
  | null;

/**
 * Saved-place chips with add, rename and delete (APP.md 13.3). PUT replaces the
 * complete list, so every action sends the full next list to the server.
 */
export function SavedPlaces({ candidate, onSelect }: SavedPlacesProps) {
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<EditorState>(null);
  const [editMode, setEditMode] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const saved = useQuery({
    queryKey: ['saved-places'],
    queryFn: fetchSavedPlaces,
    staleTime: 30_000,
  });

  const places = saved.data ?? [];

  const save = useMutation({
    mutationFn: replaceSavedPlaces,
    onSuccess: (next) => {
      queryClient.setQueryData(['saved-places'], next);
      setEditor(null);
      setMessage(null);
      if (next.length === 0) setEditMode(false);
    },
    onError: (error) => setMessage(friendlyErrorMessage(error)),
  });

  const commit = (next: Array<{ label: string; lat: number; lng: number }>): void => {
    if (save.isPending) return;
    save.mutate(next);
  };

  const alreadySaved = (point: SavedPlaceCandidate): boolean =>
    places.some(
      (place) =>
        haversineDistanceM(
          { lat: place.lat, lng: place.lng },
          { lat: point.lat, lng: point.lng },
        ) < SAME_PLACE_M,
    );

  const defaultCandidateLabel = candidate ? candidate.label : 'My place';
  const candidateIsSaved = candidate ? alreadySaved(candidate) : false;

  const openAdd = (): void => {
    if (!candidate || candidateIsSaved) return;
    setMessage(null);
    setEditor({ mode: 'add', label: defaultCandidateLabel.slice(0, 60) });
  };

  const openEdit = (place: SavedPlace): void => {
    setMessage(null);
    setEditor({ mode: 'edit', id: place.id, label: place.label });
  };

  const submitEditor = (): void => {
    if (!editor) return;
    const label = editor.label.trim();
    if (label.length === 0) {
      setMessage('Give this place a name.');
      return;
    }

    if (editor.mode === 'add') {
      if (!candidate) return;
      commit([...places.map(toInput), { label, lat: candidate.lat, lng: candidate.lng }]);
      return;
    }

    commit(places.map((place) => (place.id === editor.id ? { ...toInput(place), label } : toInput(place))));
  };

  const remove = (place: SavedPlace): void => {
    Alert.alert('Remove saved place?', `“${place.label}” will be removed from your saved places.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => commit(places.filter((item) => item.id !== place.id).map(toInput)),
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Saved places</Text>
        {places.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={editMode ? 'Finish editing saved places' : 'Edit saved places'}
            onPress={() => setEditMode((value) => !value)}
            hitSlop={8}
          >
            <Text style={styles.headerAction}>{editMode ? 'Done' : 'Edit'}</Text>
          </Pressable>
        ) : null}
      </View>

      {saved.isLoading ? (
        <View style={styles.statusRow}>
          <ActivityIndicator color={theme.colors.brandStrong} />
          <Text style={styles.muted}>Loading saved places…</Text>
        </View>
      ) : saved.isError ? (
        <View style={styles.statusColumn}>
          <Text style={styles.error}>{friendlyErrorMessage(saved.error)}</Text>
          <Pressable accessibilityRole="button" onPress={() => void saved.refetch()}>
            <Text style={styles.retry}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.chips}>
            {places.map((place) => (
              <View key={place.id} style={[styles.chip, editMode && styles.chipEditing]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    editMode ? `Rename ${place.label}` : `Use saved place ${place.label}`
                  }
                  onPress={() => (editMode ? openEdit(place) : onSelect(place))}
                  style={styles.chipLabelButton}
                >
                  <Text style={styles.chipText} numberOfLines={1}>
                    {place.label}
                  </Text>
                </Pressable>
                {editMode ? (
                  <View style={styles.chipActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Rename ${place.label}`}
                      onPress={() => openEdit(place)}
                      hitSlop={6}
                    >
                      <Text style={styles.chipAction}>✎</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${place.label}`}
                      onPress={() => remove(place)}
                      hitSlop={6}
                    >
                      <Text style={[styles.chipAction, styles.chipDelete]}>×</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))}

            {candidate && !candidateIsSaved && places.length < MAX_SAVED_PLACES ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Save ${defaultCandidateLabel}`}
                onPress={openAdd}
                style={styles.addChip}
              >
                <Text style={styles.addChipText} numberOfLines={1}>
                  + Save “{defaultCandidateLabel}”
                </Text>
              </Pressable>
            ) : null}
          </View>

          {places.length === 0 ? (
            <Text style={styles.muted}>
              {candidate
                ? 'Save this point for one-tap pickups later.'
                : 'Search or drop a pin, then save it here for one-tap pickups.'}
            </Text>
          ) : null}
          {candidateIsSaved ? <Text style={styles.muted}>This point is already saved.</Text> : null}
          {places.length >= MAX_SAVED_PLACES ? (
            <Text style={styles.muted}>You have reached the {MAX_SAVED_PLACES}-place limit.</Text>
          ) : null}
        </>
      )}

      {message ? <Text style={styles.error}>{message}</Text> : null}

      <Modal visible={editor !== null} transparent animationType="fade" onRequestClose={() => setEditor(null)}>
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {editor?.mode === 'edit' ? 'Rename saved place' : 'Save this place'}
            </Text>
            <TextInput
              style={styles.modalInput}
              value={editor?.label ?? ''}
              onChangeText={(label) => setEditor((current) => (current ? { ...current, label } : current))}
              placeholder="Place name"
              placeholderTextColor={theme.colors.muted}
              autoFocus
              maxLength={60}
              accessibilityLabel="Saved place name"
              onSubmitEditing={submitEditor}
              returnKeyType="done"
            />
            {message ? <Text style={styles.error}>{message}</Text> : null}
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setEditor(null)}
                style={[styles.modalButton, styles.modalButtonQuiet]}
                disabled={save.isPending}
              >
                <Text style={styles.modalButtonQuietText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={submitEditor}
                disabled={save.isPending}
                style={[styles.modalButton, styles.modalButtonPrimary, save.isPending && styles.busy]}
              >
                <Text style={styles.modalButtonPrimaryText}>
                  {save.isPending ? 'Saving…' : 'Save'}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function toInput(place: SavedPlace): { label: string; lat: number; lng: number } {
  return { label: place.label, lat: place.lat, lng: place.lng };
}

const styles = StyleSheet.create({
  container: {
    gap: theme.spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    color: theme.colors.ink,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBlack,
    letterSpacing: 0.2,
  },
  headerAction: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  statusColumn: {
    gap: 4,
  },
  muted: {
    color: theme.colors.muted,
    fontSize: theme.type.tiny,
    lineHeight: 16,
  },
  error: {
    color: theme.colors.red,
    fontSize: theme.type.tiny,
    lineHeight: 16,
  },
  retry: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightBold,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surfaceMuted,
    maxWidth: '100%',
  },
  chipEditing: {
    borderColor: theme.colors.brand,
    backgroundColor: theme.colors.brandSoft,
  },
  chipLabelButton: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md,
    maxWidth: 220,
  },
  chipText: {
    color: theme.colors.inkSecondary,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightMedium,
  },
  chipActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingRight: theme.spacing.sm,
  },
  chipAction: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.body,
    fontWeight: theme.type.weightBold,
  },
  chipDelete: {
    color: theme.colors.red,
  },
  addChip: {
    minHeight: 40,
    justifyContent: 'center',
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.brand,
    paddingHorizontal: theme.spacing.md,
  },
  addChipText: {
    color: theme.colors.brandStrong,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(11,23,42,0.45)',
    justifyContent: 'center',
    padding: theme.spacing.xl,
  },
  modalCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.xl,
    gap: theme.spacing.md,
  },
  modalTitle: {
    color: theme.colors.ink,
    fontSize: theme.type.title,
    fontWeight: theme.type.weightBlack,
  },
  modalInput: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceMuted,
    borderWidth: 1,
    borderColor: theme.colors.line,
    paddingHorizontal: theme.spacing.md,
    color: theme.colors.ink,
    fontSize: theme.type.body,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: theme.spacing.sm,
  },
  modalButton: {
    minHeight: 44,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalButtonQuiet: {
    backgroundColor: theme.colors.surfaceMuted,
  },
  modalButtonQuietText: {
    color: theme.colors.inkSecondary,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
  },
  modalButtonPrimary: {
    backgroundColor: theme.colors.brandStrong,
  },
  modalButtonPrimaryText: {
    color: theme.colors.white,
    fontSize: theme.type.small,
    fontWeight: theme.type.weightBold,
  },
  busy: {
    opacity: 0.66,
  },
});
