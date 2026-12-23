import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ImagePlus, Pencil, Play } from 'lucide-react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ArtworkTile } from '../components/ArtworkTile';
import { DraggableReorderRow } from '../components/DraggableReorderRow';
import { ScreenContainer } from '../components/ScreenContainer';
import { ScreenHeader } from '../components/ScreenHeader';
import { SongRow } from '../components/SongRow';
import { pickImageFromGallery } from '../features/scanner/mediaScannerService';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { colors, radius, spacing, typography } from '../theme';
import { Song } from '../types/music';
import { RootStackParamList } from '../types/navigation';

type Props = NativeStackScreenProps<RootStackParamList, 'PlaylistDetail'>;

export function PlaylistDetailScreen({
  route,
  navigation,
}: Props): React.JSX.Element {
  const { playlistId, playlistName, coverUri: initialCover } = route.params;
  const [title, setTitle] = useState(playlistName);
  const [coverUri, setCoverUri] = useState<string | undefined>(initialCover);
  const [songs, setSongs] = useState<Song[]>([]);
  const [renameOpen, setRenameOpen] = useState(false);
  const [draftName, setDraftName] = useState(playlistName);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);

  const fetchPlaylistSongs = useLibraryStore(state => state.fetchPlaylistSongs);
  const removeSongFromPlaylist = useLibraryStore(
    state => state.removeSongFromPlaylist,
  );
  const renamePlaylist = useLibraryStore(state => state.renamePlaylist);
  const updatePlaylistCover = useLibraryStore(
    state => state.updatePlaylistCover,
  );
  const reorderPlaylistSongs = useLibraryStore(
    state => state.reorderPlaylistSongs,
  );
  const dbSongsById = useLibraryStore(state => state.dbSongsById);
  const playSong = usePlayerStore(state => state.playSong);
  const currentTrackId = usePlayerStore(state => state.currentTrack?.id);

  const load = useCallback(async () => {
    const list = await fetchPlaylistSongs(playlistId);
    setSongs(list);
  }, [fetchPlaylistSongs, playlistId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePlaySong = async (songId: string) => {
    const target = dbSongsById[songId];
    if (!target) {
      return;
    }
    const queue = songs
      .map(item => dbSongsById[item.id])
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
    await playSong(target, queue);
    navigation.navigate('NowPlaying');
  };

  const handleRemove = async (songId: string) => {
    await removeSongFromPlaylist(playlistId, songId);
    await load();
  };

  const handleMove = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (toIndex < 0 || toIndex >= songs.length || fromIndex === toIndex) {
        return;
      }
      const next = [...songs];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) {
        return;
      }
      next.splice(toIndex, 0, moved);
      setSongs(next);
      await reorderPlaylistSongs(
        playlistId,
        next.map(s => s.id),
      );
    },
    [playlistId, reorderPlaylistSongs, songs],
  );

  const handleDragStart = useCallback((idx: number) => {
    setDraggingIndex(idx);
    setDragOffsetY(0);
  }, []);

  const handleDragMove = useCallback((offset: number) => {
    setDragOffsetY(offset);
  }, []);

  const handleDragEnd = useCallback(
    (fromIndex: number, toIndex: number) => {
      setDraggingIndex(null);
      setDragOffsetY(0);
      if (fromIndex !== toIndex) {
        void handleMove(fromIndex, toIndex);
      }
    },
    [handleMove],
  );

  const handlePickCover = async () => {
    const uri = await pickImageFromGallery();
    if (uri) {
      setCoverUri(uri);
      await updatePlaylistCover(playlistId, uri);
    }
  };

  const handleSaveRename = async () => {
    const clean = draftName.trim();
    if (!clean) {
      return;
    }
    await renamePlaylist(playlistId, clean);
    setTitle(clean);
    setRenameOpen(false);
  };

  return (
    <ScreenContainer includeBottomInset>
      <ScreenHeader
        title={title}
        subtitle={`${songs.length} songs`}
        onBack={() => navigation.goBack()}
        rightSlot={
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => {
                setDraftName(title);
                setRenameOpen(true);
              }}
              hitSlop={8}
              style={styles.renameBtn}>
              <Pencil size={16} color={colors.PRIMARY_GOLD} />
            </Pressable>
            {songs[0] ? (
              <Pressable
                onPress={() => {
                  if (songs[0]) {
                    void handlePlaySong(songs[0].id);
                  }
                }}
                style={styles.playAllBtn}>
                <Play
                  size={15}
                  color={colors.AMOLED_BACKGROUND}
                  fill={colors.AMOLED_BACKGROUND}
                />
                <Text style={styles.playAllText}>Play</Text>
              </Pressable>
            ) : null}
          </View>
        }
      />
      <FlatList
        data={songs}
        scrollEnabled={draggingIndex === null}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.coverBanner}>
            <ArtworkTile
              initials={title.slice(0, 2).toUpperCase() || 'PL'}
              backgroundColor={colors.SURFACE_SECONDARY}
              artworkUri={coverUri}
              size={84}
              borderRadius={radius.lg}
            />
            <View style={styles.coverMeta}>
              <Text style={styles.coverTitle} numberOfLines={1}>
                {title}
              </Text>
              <Pressable
                onPress={() => {
                  void handlePickCover();
                }}
                style={styles.coverBtn}>
                <ImagePlus size={14} color={colors.PRIMARY_GOLD} />
                <Text style={styles.coverBtnText}>Change Cover Image</Text>
              </Pressable>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              No songs in this playlist yet. Tap + next to any song to add it.
            </Text>
          </View>
        }
        renderItem={({ item, index }) => (
          <DraggableReorderRow
            index={index}
            totalCount={songs.length}
            isDragging={draggingIndex === index}
            dragOffsetY={dragOffsetY}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}>
            <SongRow
              song={item}
              isActive={item.id === String(currentTrackId ?? '')}
              onPress={() => {
                void handlePlaySong(item.id);
              }}
              onRemove={() => {
                void handleRemove(item.id);
              }}
            />
          </DraggableReorderRow>
        )}
      />

      <Modal
        visible={renameOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameOpen(false)}>
        <Pressable
          onPress={() => setRenameOpen(false)}
          style={styles.modalBackdrop}>
          <View style={styles.renameSheet}>
            <Text style={styles.renameTitle}>Rename Playlist</Text>
            <TextInput
              value={draftName}
              onChangeText={setDraftName}
              style={styles.renameInput}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => {
                void handleSaveRename();
              }}
            />
            <Pressable
              onPress={() => {
                void handleSaveRename();
              }}
              style={styles.saveBtn}>
              <Text style={styles.saveBtnText}>Save</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  coverBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.SURFACE_PRIMARY,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.BORDER,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  coverMeta: {
    flex: 1,
    gap: spacing.xs,
  },
  coverTitle: {
    ...typography.sectionHeading,
    color: colors.TEXT_PRIMARY,
  },
  coverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.BORDER,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  coverBtnText: {
    ...typography.caption,
    color: colors.PRIMARY_GOLD,
    fontWeight: '600',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  renameBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.SURFACE_PRIMARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.PRIMARY_GOLD,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  playAllText: {
    ...typography.caption,
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
  list: {
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.xl,
  },
  songRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  songFlex: {
    flex: 1,
  },
  reorderCol: {
    paddingRight: spacing.xs,
    gap: spacing.sm,
    alignItems: 'center',
  },
  empty: {
    paddingTop: spacing.xxxl,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
  },
  emptyText: {
    ...typography.body,
    color: colors.TEXT_SECONDARY,
    textAlign: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  renameSheet: {
    backgroundColor: colors.SURFACE_PRIMARY,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.BORDER,
    gap: spacing.md,
  },
  renameTitle: {
    ...typography.title2,
    color: colors.TEXT_PRIMARY,
  },
  renameInput: {
    backgroundColor: colors.SURFACE_SECONDARY,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.TEXT_PRIMARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
  },
  saveBtn: {
    backgroundColor: colors.PRIMARY_GOLD,
    borderRadius: radius.pill,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  saveBtnText: {
    ...typography.headline,
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
});
