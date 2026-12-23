
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  CheckSquare,
  ListEnd,
  ListPlus,
  Play,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AddToPlaylistModal } from '../components/AddToPlaylistModal';
import { ScreenContainer } from '../components/ScreenContainer';
import { ScreenHeader } from '../components/ScreenHeader';
import { SongOptionsModal } from '../components/SongOptionsModal';
import { SongRow } from '../components/SongRow';
import { usePlayTrack } from '../hooks/usePlayTrack';
import { SongSortOrder, useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { colors, radius, spacing, typography } from '../theme';
import { Song } from '../types/music';
import { RootStackParamList } from '../types/navigation';

type Props = NativeStackScreenProps<RootStackParamList, 'Songs'>;

export function SongsScreen({ route, navigation }: Props): React.JSX.Element {
  const isIsaiTab = (route as { name?: string } | undefined)?.name === 'Isai';
  const filterAlbum = route?.params?.filterAlbum;
  const filterArtist = route?.params?.filterArtist;
  const filterActor = route?.params?.filterActor;
  const filterMusicDirector = route?.params?.filterMusicDirector;
  const filterDecade = route?.params?.filterDecade;
  const filterFavorites = route?.params?.filterFavorites;
  const filterMode = route?.params?.filterMode;

  const defaultSort = useLibraryStore(state => state.defaultSort);
  const setDefaultSort = useLibraryStore(state => state.setDefaultSort);
  const [sortBy, setSortBy] = useState<SongSortOrder>(defaultSort);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [optionsSong, setOptionsSong] = useState<Song | null>(null);
  const [playlistModalIds, setPlaylistModalIds] = useState<string[]>([]);
  const [playlistModalTitle, setPlaylistModalTitle] = useState<
    string | undefined
  >(undefined);

  useEffect(() => {
    setSortBy(defaultSort);
  }, [defaultSort]);

  const realTrackId = usePlayerStore(state => state.currentTrack?.id);
  const playSong = usePlayerStore(state => state.playSong);
  const addToQueue = usePlayerStore(state => state.addToQueue);
  const setShuffleEnabled = usePlayerStore(state => state.setShuffleEnabled);
  const shuffleEnabled = usePlayerStore(state => state.shuffleEnabled);
  const currentSongId = realTrackId ? String(realTrackId) : '';
  const playTrack = usePlayTrack();

  const songs = useLibraryStore(state => state.songs);
  const dbSongsById = useLibraryStore(state => state.dbSongsById);
  const totalSongs = useLibraryStore(state => state.totalSongs);
  const isScanning = useLibraryStore(state => state.isScanning);
  const requestAndScan = useLibraryStore(state => state.requestAndScan);
  const loadMoreSongs = useLibraryStore(state => state.loadMoreSongs);
  const fetchFilteredSongs = useLibraryStore(state => state.fetchFilteredSongs);
  const toggleFavorite = useLibraryStore(state => state.toggleFavorite);
  const deleteSongFromDevice = useLibraryStore(
    state => state.deleteSongFromDevice,
  );

  const [filteredSongs, setFilteredSongs] = useState<Song[] | null>(null);

  useEffect(() => {
    if (
      !filterAlbum &&
      !filterArtist &&
      !filterActor &&
      !filterMusicDirector &&
      !filterDecade &&
      !filterFavorites &&
      !filterMode
    ) {
      setFilteredSongs(null);
      return;
    }
    let cancelled = false;
    void fetchFilteredSongs({
      album: filterAlbum,
      artist: filterArtist,
      actor: filterActor,
      musicDirector: filterMusicDirector,
      decadeStart: filterDecade?.startYear,
      decadeEnd: filterDecade?.endYear,
      favoritesOnly: filterFavorites,
      mode: filterMode,
    }).then(rows => {
      if (!cancelled) {
        setFilteredSongs(rows);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    filterAlbum,
    filterArtist,
    filterActor,
    filterMusicDirector,
    filterDecade,
    filterFavorites,
    filterMode,
    fetchFilteredSongs,
    songs,
  ]);

  const displayedSongs = useMemo(() => {
    const list =
      filterAlbum ||
      filterArtist ||
      filterActor ||
      filterMusicDirector ||
      filterDecade ||
      filterFavorites ||
      filterMode
        ? (filteredSongs ?? [])
        : songs;

    if (sortBy === 'title') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sortBy === 'artist') {
      return [...list].sort((a, b) => a.artist.localeCompare(b.artist));
    }
    return list;
  }, [
    filterAlbum,
    filterArtist,
    filterActor,
    filterMusicDirector,
    filterDecade,
    filterFavorites,
    filterMode,
    filteredSongs,
    songs,
    sortBy,
  ]);

  const modeTitle =
    filterMode === 'mostPlayed'
      ? 'Most Played Songs'
      : filterMode === 'recentPlayed'
        ? 'Recently Played'
        : filterMode === 'neverPlayed'
          ? 'Never Played'
          : filterMode === 'recentAdded'
            ? 'Recently Added'
            : undefined;
  const headerTitle =
    filterAlbum ??
    filterArtist ??
    filterActor ??
    filterMusicDirector ??
    filterDecade?.label ??
    modeTitle ??
    (filterFavorites ? 'Favourites' : isIsaiTab ? 'Isai' : 'Songs');
  const subtitle = selectionMode
    ? `${selectedIds.length} selected`
    : filterAlbum ||
        filterArtist ||
        filterActor ||
        filterMusicDirector ||
        filterDecade ||
        filterFavorites ||
        filterMode
      ? `${displayedSongs.length} tracks`
      : `${totalSongs} local tracks`;

  const toggleSelect = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id],
    );
  };

  const exitSelection = () => {
    setSelectionMode(false);
    setSelectedIds([]);
  };

  const handlePlayAll = async (shuffle: boolean) => {
    const queue = displayedSongs
      .map(s => dbSongsById[s.id])
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
    if (queue.length === 0 || !queue[0]) {
      return;
    }
    if (shuffle !== shuffleEnabled) {
      await setShuffleEnabled(shuffle);
    }
    await playSong(queue[0], queue);
    navigation.navigate('NowPlaying');
  };

  return (
    <ScreenContainer includeBottomInset>
      <ScreenHeader
        title={headerTitle}
        subtitle={subtitle}
        onBack={isIsaiTab ? undefined : () => navigation.goBack()}
        rightSlot={
          displayedSongs.length > 0 ? (
            <Pressable
              onPress={() => {
                if (selectionMode) {
                  exitSelection();
                } else {
                  setSelectionMode(true);
                }
              }}
              style={styles.selectToggleBtn}>
              {selectionMode ? (
                <X size={16} color={colors.PRIMARY_GOLD} />
              ) : (
                <CheckSquare size={16} color={colors.PRIMARY_GOLD} />
              )}
              <Text style={styles.selectToggleText}>
                {selectionMode ? 'Cancel' : 'Select'}
              </Text>
            </Pressable>
          ) : undefined
        }
      />

      <View style={styles.toolbar}>
        <View style={styles.sortRow}>
          {(['recent', 'title', 'artist'] as SongSortOrder[]).map(key => {
            const active = sortBy === key;
            return (
              <Pressable
                key={key}
                onPress={() => {
                  setSortBy(key);
                  void setDefaultSort(key);
                }}
                style={[styles.sortPill, active && styles.sortPillActive]}>
                <Text
                  style={[styles.sortText, active && styles.sortTextActive]}>
                  {key === 'recent'
                    ? 'Recent'
                    : key === 'title'
                      ? 'Title'
                      : 'Artist'}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {!selectionMode && displayedSongs.length > 0 ? (
          <View style={styles.actionRow}>
            <Pressable
              onPress={() => {
                void handlePlayAll(false);
              }}
              style={styles.playAllBtn}>
              <Play
                size={14}
                color={colors.AMOLED_BACKGROUND}
                fill={colors.AMOLED_BACKGROUND}
              />
              <Text style={styles.playAllText}>Play</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                void handlePlayAll(true);
              }}
              style={styles.shuffleBtn}>
              <Shuffle size={14} color={colors.PRIMARY_GOLD} />
            </Pressable>
          </View>
        ) : null}
      </View>

      <FlatList
        data={displayedSongs}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.list}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        updateCellsBatchingPeriod={40}
        windowSize={9}
        removeClippedSubviews
        onEndReached={() => {
          if (
            !filterAlbum &&
            !filterArtist &&
            !filterActor &&
            !filterDecade &&
            !filterFavorites &&
            !filterMode
          ) {
            void loadMoreSongs();
          }
        }}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={isScanning}
            onRefresh={() => {
              void requestAndScan();
            }}
            tintColor={colors.PRIMARY_GOLD}
          />
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              {filterFavorites
                ? 'No favourite songs yet. Tap the heart icon on any track.'
                : filterAlbum || filterArtist
                  ? 'No matching songs found.'
                  : 'No local songs found. Pull down to scan your device.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <SongRow
            song={item}
            isActive={item.id === currentSongId}
            selectionMode={selectionMode}
            selected={selectedIds.includes(item.id)}
            onLongPress={() => {
              if (!selectionMode) {
                setSelectionMode(true);
                setSelectedIds([item.id]);
              }
            }}
            onPress={() => {
              if (selectionMode) {
                toggleSelect(item.id);
              } else {
                playTrack(
                  item.id,
                  displayedSongs.map(s => s.id),
                );
                navigation.navigate('NowPlaying');
              }
            }}
            onToggleFavorite={() => {
              void toggleFavorite(item.id);
            }}
            onMore={() => setOptionsSong(item)}
          />
        )}
      />

      {selectionMode ? (
        <View style={styles.selectionBar}>
          <View style={styles.selectionTopRow}>
            <Text style={styles.selectionCount}>
              {selectedIds.length} selected
            </Text>
            <Pressable
              onPress={() => {
                if (selectedIds.length === displayedSongs.length) {
                  setSelectedIds([]);
                } else {
                  setSelectedIds(displayedSongs.map(s => s.id));
                }
              }}
              style={styles.selectAllPill}>
              <Text style={styles.selectAllText}>
                {selectedIds.length === displayedSongs.length
                  ? 'Clear'
                  : 'Select All'}
              </Text>
            </Pressable>
          </View>
          {selectedIds.length > 0 ? (
            <View style={styles.selectionActionsRow}>
              <Pressable
                onPress={() => {
                  setPlaylistModalIds(selectedIds);
                  setPlaylistModalTitle(undefined);
                }}
                style={styles.batchAddBtn}>
                <ListPlus size={15} color={colors.AMOLED_BACKGROUND} />
                <Text style={styles.batchAddText}>Playlist</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  void (async () => {
                    for (const id of selectedIds) {
                      const row = dbSongsById[id];
                      if (row) {
                        await addToQueue(row);
                      }
                    }
                    const count = selectedIds.length;
                    exitSelection();
                    Alert.alert('Added to Queue', `${count} songs added to queue.`);
                  })();
                }}
                style={styles.batchSecondaryBtn}>
                <ListEnd size={15} color={colors.PRIMARY_GOLD} />
                <Text style={styles.batchSecondaryText}>Queue</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const targets = selectedIds
                    .map(id => songs.find(s => s.id === id) ?? displayedSongs.find(s => s.id === id))
                    .filter((s): s is Song => Boolean(s));
                  Alert.alert(
                    'Delete Selected Songs',
                    `Delete ${targets.length} selected audio file(s) from your device?`,
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Delete',
                        style: 'destructive',
                        onPress: () => {
                          void (async () => {
                            for (const item of targets) {
                              await deleteSongFromDevice(item.id, item.uri);
                            }
                            exitSelection();
                          })();
                        },
                      },
                    ],
                  );
                }}
                style={styles.batchDeleteBtn}>
                <Trash2 size={15} color={colors.ERROR} />
                <Text style={styles.batchDeleteText}>Delete</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      <SongOptionsModal
        visible={Boolean(optionsSong)}
        song={optionsSong}
        onClose={() => setOptionsSong(null)}
        onAddToPlaylist={target => {
          setPlaylistModalIds([target.id]);
          setPlaylistModalTitle(target.title);
        }}
      />

      <AddToPlaylistModal
        visible={playlistModalIds.length > 0}
        songIds={playlistModalIds}
        songTitle={playlistModalTitle}
        onClose={() => {
          setPlaylistModalIds([]);
          setPlaylistModalTitle(undefined);
          if (selectionMode) {
            exitSelection();
          }
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  selectToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.SURFACE_PRIMARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  selectToggleText: {
    ...typography.caption,
    color: colors.PRIMARY_GOLD,
    fontWeight: '600',
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.base,
    paddingBottom: spacing.md,
  },
  sortRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  sortPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.SURFACE_PRIMARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
  },
  sortPillActive: {
    backgroundColor: colors.PRIMARY_GOLD,
    borderColor: colors.PRIMARY_GOLD,
  },
  sortText: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
  },
  sortTextActive: {
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  playAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.PRIMARY_GOLD,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  playAllText: {
    ...typography.caption,
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
  shuffleBtn: {
    width: 32,
    height: 30,
    borderRadius: radius.pill,
    backgroundColor: colors.SURFACE_PRIMARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    paddingHorizontal: spacing.sm,
    paddingBottom: 96,
  },
  empty: {
    paddingTop: spacing.xxxl,
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
  },
  emptyText: {
    ...typography.body,
    color: colors.TEXT_SECONDARY,
    textAlign: 'center',
  },
  selectionBar: {
    position: 'absolute',
    left: spacing.base,
    right: spacing.base,
    bottom: spacing.lg,
    backgroundColor: colors.SURFACE_ELEVATED,
    borderWidth: 1,
    borderColor: colors.PRIMARY_GOLD,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  selectionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectAllPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
  },
  selectAllText: {
    ...typography.caption,
    color: colors.PRIMARY_GOLD,
    fontWeight: '700',
  },
  selectionActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  selectionCount: {
    ...typography.headline,
    fontSize: 14,
    color: colors.TEXT_PRIMARY,
  },
  batchAddBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.PRIMARY_GOLD,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  batchAddText: {
    ...typography.caption,
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
  batchSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderWidth: 1,
    borderColor: colors.PRIMARY_GOLD,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  batchSecondaryText: {
    ...typography.caption,
    color: colors.PRIMARY_GOLD,
    fontWeight: '700',
  },
  batchDeleteBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderWidth: 1,
    borderColor: colors.ERROR,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  batchDeleteText: {
    ...typography.caption,
    color: colors.ERROR,
    fontWeight: '700',
  },
});
