import React, { useEffect, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Check, ListMusic, Plus, X } from 'lucide-react-native';
import { getDatabase } from '../database/client';
import { getPlaylistsForSong } from '../database/songRepository';
import { useLibraryStore } from '../store/useLibraryStore';
import { colors, radius, spacing, typography } from '../theme';

interface AddToPlaylistModalProps {
  visible: boolean;
  songIds: string[];
  songTitle?: string;
  onClose: () => void;
}

export function AddToPlaylistModal({
  visible,
  songIds,
  songTitle,
  onClose,
}: AddToPlaylistModalProps): React.JSX.Element {
  const [newName, setNewName] = useState('');
  const [existingIds, setExistingIds] = useState<Set<number>>(new Set());
  const playlists = useLibraryStore(state => state.playlists);
  const addSongsToPlaylist = useLibraryStore(state => state.addSongsToPlaylist);
  const createPlaylist = useLibraryStore(state => state.createPlaylist);

  useEffect(() => {
    if (!visible || songIds.length !== 1 || !songIds[0]) {
      setExistingIds(new Set());
      return;
    }
    let cancelled = false;
    void getPlaylistsForSong(getDatabase(), Number(songIds[0]))
      .then(list => {
        if (!cancelled) {
          setExistingIds(new Set(list.map(p => p.id)));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setExistingIds(new Set());
        }
      });
    return () => {
      cancelled = true;
    };
  }, [visible, songIds]);

  const handleSelect = async (playlistId: number) => {
    if (songIds.length === 0) {
      return;
    }
    await addSongsToPlaylist(playlistId, songIds);
    onClose();
  };

  const handleCreate = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      return;
    }
    setNewName('');
    await createPlaylist(trimmed);
  };

  const headerSubtitle =
    songIds.length > 1 ? `${songIds.length} selected songs` : songTitle;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerMeta}>
              <Text style={styles.title}>Add to Playlist</Text>
              {headerSubtitle ? (
                <Text numberOfLines={1} style={styles.subtitle}>
                  {headerSubtitle}
                </Text>
              ) : null}
            </View>
            <Pressable onPress={onClose} hitSlop={8} style={styles.closeBtn}>
              <X size={20} color={colors.primaryText} />
            </Pressable>
          </View>

          <View style={styles.createRow}>
            <TextInput
              value={newName}
              onChangeText={setNewName}
              placeholder="Create new playlist..."
              placeholderTextColor={colors.secondaryText}
              style={styles.input}
              returnKeyType="done"
              onSubmitEditing={() => {
                void handleCreate();
              }}
            />
            <Pressable
              onPress={() => {
                void handleCreate();
              }}
              style={styles.createBtn}>
              <Plus size={18} color={colors.AMOLED_BACKGROUND} />
            </Pressable>
          </View>

          <FlatList
            data={playlists}
            keyExtractor={item => String(item.id)}
            style={styles.list}
            ListEmptyComponent={
              <Text style={styles.emptyText}>
                No playlists yet. Create one above.
              </Text>
            }
            renderItem={({ item }) => {
              const alreadyAdded = existingIds.has(item.id);
              return (
                <Pressable
                  onPress={() => {
                    void handleSelect(item.id);
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    pressed && styles.pressed,
                  ]}>
                  <ListMusic size={18} color={colors.PRIMARY_GOLD} />
                  <Text numberOfLines={1} style={styles.rowTitle}>
                    {item.name}
                  </Text>
                  {alreadyAdded ? (
                    <View style={styles.addedBadge}>
                      <Check size={12} color={colors.PRIMARY_GOLD} />
                      <Text style={styles.addedBadgeText}>Added</Text>
                    </View>
                  ) : null}
                  <Text style={styles.rowCount}>{item.songCount} songs</Text>
                </Pressable>
              );
            }}
          />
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
    backgroundColor: colors.SURFACE_PRIMARY,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.base,
    paddingTop: spacing.base,
    paddingBottom: spacing.xxl,
    maxHeight: '70%',
    borderTopWidth: 1,
    borderColor: colors.BORDER,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  headerMeta: {
    flex: 1,
    marginRight: spacing.md,
  },
  title: {
    ...typography.title2,
    color: colors.TEXT_PRIMARY,
  },
  subtitle: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
    marginTop: 2,
  },
  closeBtn: {
    padding: spacing.xs,
  },
  createRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  input: {
    flex: 1,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.TEXT_PRIMARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
  },
  createBtn: {
    width: 42,
    borderRadius: radius.md,
    backgroundColor: colors.PRIMARY_GOLD,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    maxHeight: 280,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    gap: spacing.md,
  },
  rowTitle: {
    ...typography.headline,
    fontSize: 15,
    color: colors.TEXT_PRIMARY,
    flex: 1,
  },
  rowCount: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
  },
  addedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(216,181,106,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(216,181,106,0.45)',
  },
  addedBadgeText: {
    color: colors.PRIMARY_GOLD,
    fontSize: 11,
    fontWeight: '600',
  },
  emptyText: {
    ...typography.body,
    color: colors.TEXT_SECONDARY,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  pressed: {
    backgroundColor: colors.SURFACE_ELEVATED,
  },
});
