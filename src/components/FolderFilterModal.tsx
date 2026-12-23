import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Check, Folder, X } from 'lucide-react-native';
import { AudioFolder } from '../features/scanner/mediaScannerService';
import { useLibraryStore } from '../store/useLibraryStore';
import { colors, radius, spacing, typography } from '../theme';

interface FolderFilterModalProps {
  visible: boolean;
  onClose: () => void;
}

export function FolderFilterModal({
  visible,
  onClose,
}: FolderFilterModalProps): React.JSX.Element {
  const availableFolders = useLibraryStore(state => state.availableFolders);
  const selectedFolders = useLibraryStore(state => state.selectedFolders);
  const minDurationSec = useLibraryStore(state => state.minDurationSec);
  const loadAudioFolders = useLibraryStore(state => state.loadAudioFolders);
  const setFolderFilter = useLibraryStore(state => state.setFolderFilter);

  const [loading, setLoading] = useState(false);
  const [draftFolders, setDraftFolders] = useState<string[]>(selectedFolders);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) {
      return;
    }
    setDraftFolders(selectedFolders);
    setLoading(true);
    void loadAudioFolders().finally(() => {
      setLoading(false);
    });
  }, [visible, selectedFolders, loadAudioFolders]);

  const toggleFolder = (folder: AudioFolder): void => {
    setDraftFolders(prev =>
      prev.includes(folder.path)
        ? prev.filter(item => item !== folder.path)
        : [...prev, folder.path],
    );
  };

  const handleApply = async (): Promise<void> => {
    setSaving(true);
    try {
      await setFolderFilter(draftFolders, minDurationSec);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Folder size={18} color={colors.PRIMARY_GOLD} />
              <Text style={styles.title}>Select Music Folders</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <X size={20} color={colors.TEXT_SECONDARY} />
            </Pressable>
          </View>

          <Text style={styles.hint}>
            Leave all unchecked to scan every folder on your device, or pick
            specific folders to include.
          </Text>

          {loading ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator color={colors.PRIMARY_GOLD} />
              <Text style={styles.loadingText}>Reading audio folders...</Text>
            </View>
          ) : (
            <ScrollView
              style={styles.list}
              showsVerticalScrollIndicator={false}>
              <Pressable
                onPress={() => setDraftFolders([])}
                style={[
                  styles.folderRow,
                  draftFolders.length === 0 && styles.folderRowActive,
                ]}>
                <View style={styles.folderMeta}>
                  <Text style={styles.folderName}>All Device Folders</Text>
                  <Text style={styles.folderPath}>
                    Scan every folder with audio
                  </Text>
                </View>
                <View
                  style={[
                    styles.checkbox,
                    draftFolders.length === 0 && styles.checkboxActive,
                  ]}>
                  {draftFolders.length === 0 ? (
                    <Check size={14} color={colors.AMOLED_BACKGROUND} />
                  ) : null}
                </View>
              </Pressable>

              {availableFolders.map(folder => {
                const checked = draftFolders.includes(folder.path);
                return (
                  <Pressable
                    key={folder.path}
                    onPress={() => toggleFolder(folder)}
                    style={[
                      styles.folderRow,
                      checked && styles.folderRowActive,
                    ]}>
                    <View style={styles.folderMeta}>
                      <Text style={styles.folderName} numberOfLines={1}>
                        {folder.displayName} ({folder.trackCount})
                      </Text>
                      <Text style={styles.folderPath} numberOfLines={1}>
                        {folder.path}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.checkbox,
                        checked && styles.checkboxActive,
                      ]}>
                      {checked ? (
                        <Check size={14} color={colors.AMOLED_BACKGROUND} />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          <Pressable
            onPress={() => {
              void handleApply();
            }}
            disabled={saving}
            style={styles.applyBtn}>
            <Text style={styles.applyText}>
              {saving ? 'Scanning...' : 'Apply & Rescan Library'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.SURFACE_PRIMARY,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    borderColor: colors.BORDER,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
    maxHeight: '80%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    ...typography.sectionHeading,
    color: colors.TEXT_PRIMARY,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.SURFACE_SECONDARY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    ...typography.secondary,
    color: colors.TEXT_SECONDARY,
    marginBottom: spacing.md,
  },
  loadingWrap: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  loadingText: {
    ...typography.secondary,
    color: colors.TEXT_SECONDARY,
  },
  list: {
    maxHeight: 320,
    marginBottom: spacing.md,
  },
  folderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  folderRowActive: {
    borderColor: colors.PRIMARY_GOLD,
  },
  folderMeta: {
    flex: 1,
  },
  folderName: {
    ...typography.songTitle,
    color: colors.TEXT_PRIMARY,
  },
  folderPath: {
    ...typography.metadata,
    color: colors.TEXT_MUTED,
    marginTop: 2,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.TEXT_MUTED,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxActive: {
    backgroundColor: colors.PRIMARY_GOLD,
    borderColor: colors.PRIMARY_GOLD,
  },
  applyBtn: {
    backgroundColor: colors.PRIMARY_GOLD,
    borderRadius: radius.pill,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  applyText: {
    ...typography.songTitle,
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
});
