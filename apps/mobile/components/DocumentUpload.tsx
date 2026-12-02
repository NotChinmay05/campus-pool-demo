import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../lib/endpoints';
import { fileUrl } from '../lib/api';
import { colors, radius } from './ui';

export function DocumentUpload({
  label,
  kind,
  value,
  onChange,
  hint,
  allowCamera = false,
}: {
  label: string;
  kind: 'id_front' | 'id_back' | 'selfie' | 'licence_front' | 'licence_back' | 'rc' | 'insurance' | 'vehicle_photo';
  value: string | null;
  onChange: (ref: string | null) => void;
  hint?: string;
  allowCamera?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const upload = async (fromCamera: boolean) => {
    setError(null);
    try {
      const permission = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission needed', 'Allow camera and photo access to upload verification documents.');
        return;
      }
      const result = fromCamera
        ? await ImagePicker.launchCameraAsync({ quality: 0.7, allowsEditing: false })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.7,
            allowsMultipleSelection: false,
          });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      setBusy(true);
      const uploaded = await mobileApi.upload(kind, {
        uri: asset.uri,
        name: asset.fileName ?? `${kind}.jpg`,
        type: asset.mimeType ?? 'image/jpeg',
      });
      setPreview(asset.uri);
      onChange(uploaded.ref);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const image = preview ?? fileUrl(value);

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={[styles.thumb, value ? styles.thumbDone : null]}>
          {image ? (
            <Image source={{ uri: image }} style={styles.image} />
          ) : (
            <Ionicons name="document-outline" size={24} color={value ? colors.success : colors.faint} />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.hint}>{value ? 'Uploaded and ready' : hint ?? 'JPG, PNG or PDF · max 8 MB'}</Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <Pressable
              style={[styles.action, busy && styles.actionDisabled]}
              disabled={busy}
              onPress={() => void upload(false)}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="images-outline" size={15} color={colors.primary} />
              )}
              <Text style={styles.actionText}>{value ? 'Replace' : 'Choose photo'}</Text>
            </Pressable>
            {allowCamera ? (
              <Pressable
                style={[styles.action, busy && styles.actionDisabled]}
                disabled={busy}
                onPress={() => void upload(true)}
              >
                <Ionicons name="camera-outline" size={15} color={colors.primary} />
                <Text style={styles.actionText}>Camera</Text>
              </Pressable>
            ) : null}
            {value ? (
              <Pressable
                style={styles.remove}
                onPress={() => {
                  setPreview(null);
                  onChange(null);
                }}
              >
                <Ionicons name="close" size={15} color={colors.danger} />
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#fff',
    borderRadius: radius.md,
    padding: 12,
  },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: radius.sm,
    backgroundColor: '#f5f8fc',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbDone: { backgroundColor: colors.successSoft },
  image: { width: '100%', height: '100%' },
  label: { fontSize: 13.5, fontWeight: '700', color: colors.text },
  hint: { fontSize: 10.5, color: colors.muted, marginTop: 2 },
  error: { fontSize: 10.5, color: colors.danger, marginTop: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  actionDisabled: { opacity: 0.5 },
  actionText: { fontSize: 11.5, fontWeight: '700', color: colors.primary },
  remove: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
