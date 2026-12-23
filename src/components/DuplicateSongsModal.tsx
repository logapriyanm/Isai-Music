import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Trash2, X } from 'lucide-react-native';
import { getDatabase } from '../database/client';
import {
  DuplicateSongGroup,
  DuplicateSongItem,
  findDuplicateSongGroups,
} from '../database/libraryCleanupService';
import { useLibraryStore } from '../store/useLibraryStore';
import { colors, radius, spacing, typography } from '../theme';
import { formatDuration } from '../utils/formatters';

interface DuplicateSongsModalProps {
  visible: boolean;
  onClose: () => void;
}

function formatSizeMb(bytes: number): string {
  if (!bytes || bytes <= 0) {
    return '0 MB';
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DuplicateSongsModal({
  visible,
  onClose,
}: DuplicateSongsModalProps): React.JSX.Element {
  const deleteSongFromDevice = useLibraryStore(
    state => state.deleteSongFromDevice,
  );
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [groups, setGroups] = useState<DuplicateSongGroup[]>([]);

  const scanDuplicates = useCallback(async () => {
    setLoading(true);
    try {
      const db = getDatabase();
      const found = await findDuplicateSongGroups(db);
      setGroups(found);
    } catch {
      setGroups([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      void scanDuplicates();
    }
  }, [visible, scanDuplicates]);

  const handleDeleteDuplicate = (item: DuplicateSongItem) => {
    Alert.alert(
      'Delete Duplicate Song',
      `Delete "${item.title}" (${formatSizeMb(item.size)}) from your device?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeletingId(item.id);
            try {
              const ok = await deleteSongFromDevice(
                String(item.id),
                item.uri,
              );
              if (ok) {
                setGroups(prev =>
                  prev
                    .map(g => ({
                      ...g,
                      songs: g.songs.filter(s => s.id !== item.id),
                    }))
                    .filter(g => g.songs.length >= 2),
                );
              } else {
                Alert.alert(
                  'Delete Failed',
                  'Permission denied or file could not be deleted.',
                );
              }
            } finally {
              setDeletingId(null);
            }
          },
        },
      ],
    );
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
            <View>
              <Text style={styles.title}>Duplicate Song Finder</Text>
              <Text style={styles.subtitle}>
                {loading
                  ? 'Scanning your library...'
                  : `${groups.length} duplicate group${groups.length === 1 ? '' : 's'} found`}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <X size={20} color={colors.TEXT_PRIMARY} />
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={colors.PRIMARY_GOLD} size="large" />
            </View>
          ) : groups.length === 0 ? (
            <View style={styles.centerBox}>
              <Text style={styles.emptyTitle}>No Duplicates Found</Text>
              <Text style={styles.emptyDesc}>
                Your music library has no duplicate copies.
              </Text>
            </View>
          ) : (
            <ScrollView
              style={styles.list}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}>
              {groups.map(group => (
                <View key={group.key} style={styles.groupCard}>
                  <Text style={styles.groupTitle} numberOfLines={1}>
                    {group.displayTitle} ({group.songs.length})
                  </Text>
                  {group.songs.map((song, idx) => (
                    <View
                      key={song.id}
                      style={[
                        styles.itemRow,
                        idx < group.songs.length - 1 && styles.itemDivider,
                      ]}>
                      <View style={styles.itemMeta}>
                        <Text style={styles.itemTitle} numberOfLines={1}>
                          {song.title}
                        </Text>
                        <Text style={styles.itemSub} numberOfLines={1}>
                          {song.artist} •{' '}
                          {formatDuration(Math.round(song.duration / 1000))} •{' '}
                          {formatSizeMb(song.size)}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => handleDeleteDuplicate(song)}
                        disabled={deletingId === song.id}
                        style={styles.deleteBtn}>
                        {deletingId === song.id ? (
                          <ActivityIndicator size="small" color="#EF4444" />
                        ) : (
                          <Trash2 size={16} color="#EF4444" />
                        )}
                      </Pressable>
                    </View>
                  ))}
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '82%',
    backgroundColor: colors.SURFACE_PRIMARY,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    borderColor: colors.BORDER,
    paddingHorizontal: spacing.base,
    paddingTop: spacing.base,
    paddingBottom: spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  title: {
    ...typography.headline,
    color: colors.TEXT_PRIMARY,
    fontSize: 18,
  },
  subtitle: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.SURFACE_SECONDARY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerBox: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    ...typography.headline,
    color: colors.TEXT_PRIMARY,
    fontSize: 16,
  },
  emptyDesc: {
    ...typography.body,
    color: colors.TEXT_SECONDARY,
    marginTop: spacing.xs,
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    gap: spacing.md,
    paddingBottom: spacing.base,
  },
  groupCard: {
    backgroundColor: colors.SURFACE_SECONDARY,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.BORDER,
    padding: spacing.md,
  },
  groupTitle: {
    ...typography.headline,
    color: colors.PRIMARY_GOLD,
    fontSize: 14,
    marginBottom: spacing.sm,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  itemDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.BORDER,
  },
  itemMeta: {
    flex: 1,
  },
  itemTitle: {
    ...typography.body,
    color: colors.TEXT_PRIMARY,
    fontSize: 14,
    fontWeight: '500',
  },
  itemSub: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
    marginTop: 2,
  },
  deleteBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(239,68,68,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
