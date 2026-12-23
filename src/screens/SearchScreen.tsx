import React, { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Search as SearchIcon, X } from 'lucide-react-native';
import { ScreenContainer } from '../components/ScreenContainer';
import { SongRow } from '../components/SongRow';
import { usePlayTrack } from '../hooks/usePlayTrack';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { colors, radius, spacing, typography } from '../theme';
import { RootStackParamList } from '../types/navigation';

type RootNav = NativeStackNavigationProp<RootStackParamList>;

export function SearchScreen(): React.JSX.Element {
  const navigation = useNavigation<RootNav>();
  const [query, setQuery] = useState('');

  const realTrackId = usePlayerStore(state => state.currentTrack?.id);
  const currentSongId = realTrackId ? String(realTrackId) : '';
  const playTrack = usePlayTrack();

  const songs = useLibraryStore(state => state.songs);
  const albums = useLibraryStore(state => state.albums);
  const artists = useLibraryStore(state => state.artists);
  const playlists = useLibraryStore(state => state.playlists);
  const recentSearches = useLibraryStore(state => state.recentSearches);
  const totalSongs = useLibraryStore(state => state.totalSongs);
  const searchResults = useLibraryStore(state => state.searchResults);
  const searchLibrary = useLibraryStore(state => state.searchLibrary);
  const toggleFavorite = useLibraryStore(state => state.toggleFavorite);
  const addRecentSearch = useLibraryStore(state => state.addRecentSearch);
  const clearRecentSearches = useLibraryStore(
    state => state.clearRecentSearches,
  );

  useEffect(() => {
    if (totalSongs > 0) {
      void searchLibrary(query);
    }
  }, [totalSongs, query, searchLibrary]);

  const trimmed = query.trim().toLowerCase();

  const matchingAlbums = useMemo(
    () =>
      trimmed
        ? albums.filter(
            a =>
              a.title.toLowerCase().includes(trimmed) ||
              a.artist.toLowerCase().includes(trimmed),
          )
        : [],
    [albums, trimmed],
  );

  const matchingArtists = useMemo(
    () =>
      trimmed
        ? artists.filter(a => a.name.toLowerCase().includes(trimmed))
        : [],
    [artists, trimmed],
  );

  const matchingPlaylists = useMemo(
    () =>
      trimmed
        ? playlists.filter(p => p.name.toLowerCase().includes(trimmed))
        : [],
    [playlists, trimmed],
  );

  const saveRecentSearch = (term: string) => {
    void addRecentSearch(term);
  };

  const displayedSongs = trimmed ? searchResults : songs;

  return (
    <ScreenContainer>
      <View style={styles.header}>
        <Text style={styles.title}>Search</Text>
        <View style={styles.searchBox}>
          <SearchIcon size={18} color={colors.TEXT_SECONDARY} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Songs, albums, artists, or playlists"
            placeholderTextColor={colors.TEXT_SECONDARY}
            style={styles.input}
            returnKeyType="search"
            onSubmitEditing={() => saveRecentSearch(query)}
          />
          {query.length > 0 ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <X size={18} color={colors.TEXT_SECONDARY} />
            </Pressable>
          ) : null}
        </View>

        {!trimmed && recentSearches.length > 0 ? (
          <View style={styles.recentRow}>
            {recentSearches.map(term => (
              <Pressable
                key={term}
                onPress={() => setQuery(term)}
                style={styles.recentChip}>
                <Text style={styles.recentText}>{term}</Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => {
                void clearRecentSearches();
              }}
              style={styles.recentChip}>
              <Text style={styles.clearRecentText}>Clear</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <FlatList
        data={displayedSongs}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          trimmed &&
          (matchingAlbums.length > 0 ||
            matchingArtists.length > 0 ||
            matchingPlaylists.length > 0) ? (
            <View style={styles.categoryResults}>
              {matchingArtists.slice(0, 3).map(artist => (
                <Pressable
                  key={artist.id}
                  onPress={() => {
                    saveRecentSearch(query);
                    navigation.navigate('Songs', { filterArtist: artist.name });
                  }}
                  style={styles.quickChip}>
                  <Text style={styles.quickLabel}>ARTIST</Text>
                  <Text numberOfLines={1} style={styles.quickValue}>
                    {artist.name}
                  </Text>
                </Pressable>
              ))}
              {matchingAlbums.slice(0, 3).map(album => (
                <Pressable
                  key={album.id}
                  onPress={() => {
                    saveRecentSearch(query);
                    navigation.navigate('Songs', { filterAlbum: album.title });
                  }}
                  style={styles.quickChip}>
                  <Text style={styles.quickLabel}>ALBUM</Text>
                  <Text numberOfLines={1} style={styles.quickValue}>
                    {album.title}
                  </Text>
                </Pressable>
              ))}
              {matchingPlaylists.slice(0, 3).map(pl => (
                <Pressable
                  key={String(pl.id)}
                  onPress={() => {
                    saveRecentSearch(query);
                    navigation.navigate('PlaylistDetail', {
                      playlistId: pl.id,
                      playlistName: pl.name,
                    });
                  }}
                  style={styles.quickChip}>
                  <Text style={styles.quickLabel}>PLAYLIST</Text>
                  <Text numberOfLines={1} style={styles.quickValue}>
                    {pl.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              {totalSongs === 0
                ? 'Scan your local music library to search songs.'
                : 'No matching tracks found'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <SongRow
            song={item}
            isActive={item.id === currentSongId}
            onPress={() => {
              saveRecentSearch(query);
              playTrack(item.id, undefined, {
                insertIntoCurrentQueue: Boolean(trimmed),
              });
              navigation.navigate('NowPlaying');
            }}
            onToggleFavorite={() => {
              void toggleFavorite(item.id);
            }}
          />
        )}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  title: {
    ...typography.hero,
    color: colors.TEXT_PRIMARY,
    marginBottom: spacing.md,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.SURFACE_PRIMARY,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.BORDER,
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    color: colors.TEXT_PRIMARY,
    paddingVertical: spacing.md,
    fontSize: 15,
  },
  recentRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.md,
  },
  recentChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
  },
  recentText: {
    ...typography.caption,
    color: colors.TEXT_PRIMARY,
  },
  clearRecentText: {
    ...typography.caption,
    color: colors.PRIMARY_GOLD,
    fontWeight: '600',
  },
  categoryResults: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.md,
  },
  quickChip: {
    backgroundColor: colors.SURFACE_PRIMARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    maxWidth: '48%',
  },
  quickLabel: {
    ...typography.overline,
    color: colors.PRIMARY_GOLD,
  },
  quickValue: {
    ...typography.caption,
    color: colors.TEXT_PRIMARY,
    marginTop: 2,
  },
  list: {
    paddingHorizontal: spacing.sm,
    paddingBottom: 96,
  },
  empty: {
    paddingTop: spacing.xxxl,
    alignItems: 'center',
  },
  emptyText: {
    ...typography.body,
    color: colors.TEXT_SECONDARY,
  },
});
