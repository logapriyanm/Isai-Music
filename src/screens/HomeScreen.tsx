import React, { useEffect } from 'react';
import {
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  BarChart3,
  Mic,
  Play,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
} from 'lucide-react-native';
import { ArtworkTile } from '../components/ArtworkTile';
import { ScreenContainer } from '../components/ScreenContainer';
import { SectionHeader } from '../components/SectionHeader';
import { SongRow } from '../components/SongRow';
import { usePlayTrack } from '../hooks/usePlayTrack';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { colors, radius, spacing, typography } from '../theme';
import { RootStackParamList } from '../types/navigation';
import { getGreeting } from '../utils/formatters';

type RootNav = NativeStackNavigationProp<RootStackParamList>;

export function HomeScreen(): React.JSX.Element {
  const navigation = useNavigation<RootNav>();
  const songs = useLibraryStore(state => state.songs);
  const topPlayedAlbums = useLibraryStore(state => state.topPlayedAlbums);
  const isScanning = useLibraryStore(state => state.isScanning);
  const recentlyPlayedDb = useLibraryStore(state => state.recentlyPlayed);
  const mostPlayedDb = useLibraryStore(state => state.mostPlayed);
  const neverPlayedDb = useLibraryStore(state => state.neverPlayed);
  const playlists = useLibraryStore(state => state.playlists);
  const initializeLibrary = useLibraryStore(state => state.initializeLibrary);
  const requestAndScan = useLibraryStore(state => state.requestAndScan);
  const toggleFavorite = useLibraryStore(state => state.toggleFavorite);
  const realTrackId = usePlayerStore(state => state.currentTrack?.id);
  const azBookmark = usePlayerStore(state => state.azBookmark);
  const resumeAzBookmark = usePlayerStore(state => state.resumeAzBookmark);
  const playTrack = usePlayTrack();

  useEffect(() => {
    void initializeLibrary();
  }, [initializeLibrary]);

  const currentSongId = realTrackId ? String(realTrackId) : '';
  const recentlyPlayed = recentlyPlayedDb.slice(0, 4);
  const recentlyAdded = songs.slice(0, 5);
  const favoriteSongs = songs.filter(song => song.isFavorite).slice(0, 4);

  return (
    <ScreenContainer>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isScanning}
            onRefresh={() => {
              void requestAndScan();
            }}
            tintColor={colors.PRIMARY_GOLD}
            colors={[colors.PRIMARY_GOLD]}
          />
        }>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.overline}>ISAI</Text>
            <Text style={styles.greeting}>{getGreeting()}</Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              onPress={() =>
                navigation.navigate('MainTabs', { screen: 'Search' })
              }
              hitSlop={8}
              style={styles.iconCircle}>
              <Search size={18} color={colors.TEXT_PRIMARY} />
            </Pressable>
            <Pressable
              onPress={() =>
                navigation.navigate('MainTabs', { screen: 'VoiceAssistant' })
              }
              hitSlop={8}
              style={styles.iconCircle}>
              <Mic size={18} color={colors.PRIMARY_GOLD} />
            </Pressable>
            <Pressable
              onPress={() => navigation.navigate('Stats')}
              hitSlop={8}
              style={styles.iconCircle}>
              <BarChart3 size={18} color={colors.PRIMARY_GOLD} />
            </Pressable>
            <Pressable
              onPress={() => navigation.navigate('Settings')}
              hitSlop={8}
              style={styles.iconCircle}>
              <Settings size={18} color={colors.TEXT_PRIMARY} />
            </Pressable>
          </View>
        </View>

        {songs.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No local music scanned yet</Text>
            <Text style={styles.emptyDesc}>
              Scan your device audio files to populate your offline library.
            </Text>
            <Pressable
              onPress={() => {
                void requestAndScan();
              }}
              style={styles.scanCta}>
              <RefreshCw size={16} color={colors.background} />
              <Text style={styles.scanCtaText}>Scan Local Music</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {azBookmark ? (
              <Pressable
                onPress={() => {
                  void resumeAzBookmark();
                  navigation.navigate('NowPlaying');
                }}
                style={({ pressed }) => [
                  styles.resumeAzCard,
                  pressed && styles.pressed,
                ]}>
                <ArtworkTile
                  initials="A-Z"
                  backgroundColor={colors.MUTED_GOLD}
                  artworkUri={azBookmark.artworkUri}
                  size={48}
                  borderRadius={radius.sm}
                />
                <View style={styles.resumeAzMeta}>
                  <Text style={styles.resumeAzOverline}>RESUME A-Z SERIES</Text>
                  <Text numberOfLines={1} style={styles.resumeAzTitle}>
                    {azBookmark.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.resumeAzArtist}>
                    {azBookmark.artist}
                  </Text>
                </View>
                <View style={styles.resumeAzPlayBtn}>
                  <Play
                    size={16}
                    color={colors.background}
                    fill={colors.background}
                  />
                </View>
              </Pressable>
            ) : null}

            <View style={styles.section}>
              <View style={styles.quickGrid}>
                <Pressable
                  onPress={() =>
                    navigation.navigate('Songs', { filterFavorites: true })
                  }
                  style={({ pressed }) => [
                    styles.quickCard,
                    pressed && styles.pressed,
                  ]}>
                  <ArtworkTile
                    initials="♥"
                    backgroundColor={colors.MUTED_GOLD}
                    size={44}
                    borderRadius={radius.sm}
                  />
                  <Text numberOfLines={1} style={styles.quickTitle}>
                    Liked Songs
                  </Text>
                </Pressable>
                {topPlayedAlbums.slice(0, 5).map(alb => (
                  <Pressable
                    key={`alb-${alb.id}`}
                    onPress={() =>
                      navigation.navigate('Songs', { filterAlbum: alb.title })
                    }
                    style={({ pressed }) => [
                      styles.quickCard,
                      pressed && styles.pressed,
                    ]}>
                    <ArtworkTile
                      initials={alb.artworkInitials}
                      backgroundColor={alb.artworkColor}
                      artworkUri={alb.artworkUri}
                      size={44}
                      borderRadius={radius.sm}
                    />
                    <Text numberOfLines={1} style={styles.quickTitle}>
                      {alb.title}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {recentlyPlayed.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader
                  title="Recently Played"
                  actionLabel="See all"
                  onPressAction={() =>
                    navigation.navigate('Songs', { filterMode: 'recentPlayed' })
                  }
                />
                <View style={styles.quickGrid}>
                  {recentlyPlayed.map(song => (
                    <Pressable
                      key={song.id}
                      onPress={() => {
                        playTrack(song.id);
                        navigation.navigate('NowPlaying');
                      }}
                      style={({ pressed }) => [
                        styles.quickCard,
                        pressed && styles.pressed,
                      ]}>
                      <ArtworkTile
                        initials={song.artworkInitials}
                        backgroundColor={song.artworkColor}
                        artworkUri={song.artworkUri}
                        size={44}
                        borderRadius={radius.sm}
                      />
                      <Text numberOfLines={1} style={styles.quickTitle}>
                        {song.title}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            <View style={styles.section}>
              <SectionHeader
                title="Recently Added"
                actionLabel="See all"
                onPressAction={() => navigation.navigate('Songs')}
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalList}>
                {recentlyAdded.map(song => (
                  <Pressable
                    key={song.id}
                    onPress={() => {
                      playTrack(song.id);
                      navigation.navigate('NowPlaying');
                    }}
                    style={({ pressed }) => [
                      styles.squareCard,
                      pressed && styles.pressed,
                    ]}>
                    <ArtworkTile
                      initials={song.artworkInitials}
                      backgroundColor={song.artworkColor}
                      artworkUri={song.artworkUri}
                      size={132}
                      borderRadius={radius.md}
                    />
                    <Text numberOfLines={1} style={styles.squareTitle}>
                      {song.title}
                    </Text>
                    <Text numberOfLines={1} style={styles.squareSubtitle}>
                      {song.artist}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>

            {favoriteSongs.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader
                  title="Favourite Songs"
                  actionLabel="Songs"
                  onPressAction={() =>
                    navigation.navigate('Songs', { filterFavorites: true })
                  }
                />
                {favoriteSongs.map(song => (
                  <SongRow
                    key={song.id}
                    song={song}
                    isActive={song.id === currentSongId}
                    onPress={() => {
                      playTrack(song.id);
                      navigation.navigate('NowPlaying');
                    }}
                    onToggleFavorite={() => {
                      void toggleFavorite(song.id);
                    }}
                  />
                ))}
              </View>
            ) : null}

            {mostPlayedDb.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader
                  title="Most Played Songs"
                  actionLabel="See all"
                  onPressAction={() =>
                    navigation.navigate('Songs', { filterMode: 'mostPlayed' })
                  }
                />
                {mostPlayedDb.slice(0, 4).map(song => (
                  <SongRow
                    key={`top-${song.id}`}
                    song={song}
                    isActive={song.id === currentSongId}
                    onPress={() => {
                      playTrack(song.id);
                      navigation.navigate('NowPlaying');
                    }}
                    onToggleFavorite={() => {
                      void toggleFavorite(song.id);
                    }}
                  />
                ))}
              </View>
            ) : null}

            {neverPlayedDb.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader
                  title="Never Played"
                  actionLabel="See all"
                  onPressAction={() =>
                    navigation.navigate('Songs', { filterMode: 'neverPlayed' })
                  }
                />
                {neverPlayedDb.slice(0, 4).map(song => (
                  <SongRow
                    key={`never-${song.id}`}
                    song={song}
                    isActive={song.id === currentSongId}
                    onPress={() => {
                      playTrack(song.id);
                      navigation.navigate('NowPlaying');
                    }}
                    onToggleFavorite={() => {
                      void toggleFavorite(song.id);
                    }}
                  />
                ))}
              </View>
            ) : null}
          </>
        )}

        <View style={styles.section}>
          <SectionHeader
            title="Playlists"
            actionLabel="Manage"
            onPressAction={() => navigation.navigate('Playlists')}
          />
          {playlists.length === 0 ? (
            <Pressable
              onPress={() => navigation.navigate('Playlists')}
              style={styles.emptyPlaylistRow}>
              <Text style={styles.emptyDesc}>
                No playlists yet. Tap here to create one.
              </Text>
            </Pressable>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalList}>
              {playlists.map(playlist => (
                <Pressable
                  key={String(playlist.id)}
                  onPress={() =>
                    navigation.navigate('PlaylistDetail', {
                      playlistId: playlist.id,
                      playlistName: playlist.name,
                      coverUri: playlist.coverUri,
                    })
                  }
                  style={({ pressed }) => [
                    styles.playlistCard,
                    pressed && styles.pressed,
                  ]}>
                  {!playlist.coverUri &&
                  playlist.collageArtworks &&
                  playlist.collageArtworks.length >= 2 ? (
                    <View style={styles.collageBox}>
                      {[0, 1, 2, 3].map(idx => {
                        const uri =
                          playlist.collageArtworks?.[
                            idx % playlist.collageArtworks.length
                          ];
                        return uri ? (
                          <Image
                            key={idx}
                            source={{ uri }}
                            style={styles.collageCell}
                          />
                        ) : (
                          <View key={idx} style={styles.collageCell} />
                        );
                      })}
                    </View>
                  ) : (
                    <ArtworkTile
                      initials={playlist.name.slice(0, 2).toUpperCase() || 'PL'}
                      backgroundColor={colors.SURFACE_SECONDARY}
                      artworkUri={
                        playlist.coverUri ?? playlist.collageArtworks?.[0]
                      }
                      size={132}
                      borderRadius={radius.md}
                    />
                  )}
                  <Text numberOfLines={1} style={styles.squareTitle}>
                    {playlist.name}
                  </Text>
                  <Text numberOfLines={2} style={styles.squareSubtitle}>
                    {playlist.songCount} local songs
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
    paddingBottom: 96,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xl,
  },
  overline: {
    ...typography.overline,
    color: colors.primaryAccent,
  },
  greeting: {
    ...typography.hero,
    color: colors.primaryText,
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.SURFACE_PRIMARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    marginBottom: spacing.xl,
    gap: spacing.sm,
  },
  emptyTitle: {
    ...typography.title2,
    color: colors.primaryText,
  },
  emptyDesc: {
    ...typography.body,
    color: colors.secondaryText,
    textAlign: 'center',
  },
  scanCta: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primaryAccent,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
  },
  scanCtaText: {
    ...typography.headline,
    fontSize: 14,
    color: colors.background,
    fontWeight: '700',
  },
  emptyPlaylistRow: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.base,
    borderWidth: 1,
    borderColor: colors.border,
  },
  section: {
    marginBottom: spacing.xl,
  },
  resumeAzCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.PRIMARY_GOLD,
    marginBottom: spacing.lg,
  },
  resumeAzMeta: {
    flex: 1,
  },
  resumeAzOverline: {
    ...typography.overline,
    fontSize: 10,
    color: colors.PRIMARY_GOLD,
    marginBottom: 2,
  },
  resumeAzTitle: {
    ...typography.headline,
    fontSize: 15,
    color: colors.primaryText,
  },
  resumeAzArtist: {
    ...typography.caption,
    color: colors.secondaryText,
    marginTop: 1,
  },
  resumeAzPlayBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.PRIMARY_GOLD,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  quickCard: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.xs,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  quickTitle: {
    ...typography.caption,
    color: colors.primaryText,
    fontWeight: '600',
    flex: 1,
  },
  horizontalList: {
    gap: spacing.md,
  },
  squareCard: {
    width: 132,
  },
  squareTitle: {
    ...typography.headline,
    fontSize: 14,
    color: colors.primaryText,
    marginTop: spacing.sm,
  },
  squareSubtitle: {
    ...typography.caption,
    color: colors.secondaryText,
    marginTop: 2,
  },
  playlistCard: {
    width: 156,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  collageBox: {
    width: 132,
    height: 132,
    borderRadius: radius.md,
    overflow: 'hidden',
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: colors.elevatedSurface,
  },
  collageCell: {
    width: 66,
    height: 66,
  },
  pressed: {
    opacity: 0.78,
  },
});
