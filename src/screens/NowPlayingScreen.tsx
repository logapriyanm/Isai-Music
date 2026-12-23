import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  ChevronDown,
  FileText,
  Heart,
  ListOrdered,
  ListPlus,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AddToPlaylistModal } from '../components/AddToPlaylistModal';
import { ArtworkTile } from '../components/ArtworkTile';
import { BeatVisualizer } from '../components/BeatVisualizer';
import { ScreenContainer } from '../components/ScreenContainer';
import {
  formatCountdown,
  SleepTimerModal,
} from '../components/SleepTimerModal';
import { getDatabase } from '../database/client';
import { runMigrations } from '../database/migrations';
import {
  DbSongMetadataInput,
  getPlaylistsForSong,
  getSongMetadataByIdInDb,
} from '../database/songRepository';
import {
  fetchLyricsWithGemini,
  getLyricsForSong,
  LyricsResult,
} from '../features/lyrics/lyricsService';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useVoiceStore } from '../store/useVoiceStore';
import { colors, radius, spacing, typography } from '../theme';
import { useAccentTheme } from '../theme/useAccentTheme';
import { RootStackParamList } from '../types/navigation';
import { formatDuration } from '../utils/formatters';

type Props = NativeStackScreenProps<RootStackParamList, 'NowPlaying'>;

export function NowPlayingScreen({ navigation }: Props): React.JSX.Element {
  const { width } = useWindowDimensions();
  const artworkSize = Math.min(310, Math.max(210, width - 64));

  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [sleepModalOpen, setSleepModalOpen] = useState(false);
  const accent = useAccentTheme();
  const [scrubSeconds, setScrubSeconds] = useState<number | null>(null);
  const [songPlaylists, setSongPlaylists] = useState<
    Array<{ id: number; name: string }>
  >([]);
  const [songMeta, setSongMeta] = useState<DbSongMetadataInput | null>(null);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsData, setLyricsData] = useState<LyricsResult | null>(null);
  const lyricsListRef = useRef<{
    scrollTo: (opts: { y: number; animated?: boolean }) => void;
  } | null>(null);
  const lyricOffsetsRef = useRef<Record<number, number>>({});
  const geminiApiKey = useVoiceStore(state => state.geminiApiKey);
  const trackWidthRef = useRef(1);

  const playlists = useLibraryStore(state => state.playlists);
  const currentTrack = usePlayerStore(state => state.currentTrack);

  useEffect(() => {
    const id = Number(currentTrack?.id);
    if (!Number.isFinite(id) || id <= 0) {
      setSongPlaylists([]);
      return;
    }
    let cancelled = false;
    void Promise.all([
      getPlaylistsForSong(getDatabase(), id),
      getSongMetadataByIdInDb(getDatabase(), id),
    ])
      .then(([list, meta]) => {
        if (!cancelled) {
          setSongPlaylists(list);
          setSongMeta(meta);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSongPlaylists([]);
          setSongMeta(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, playlists]);

  useEffect(() => {
    if (!lyricsOpen) {
      return;
    }
    const id = Number(currentTrack?.id);
    if (!Number.isFinite(id) || id <= 0 || !currentTrack) {
      setLyricsData(null);
      return;
    }
    let cancelled = false;
    setLyricsLoading(true);
    const db = getDatabase();
    void runMigrations(db)
      .then(() =>
        getLyricsForSong(db, {
          id,
          title: currentTrack.title ?? '',
          artist: currentTrack.artist ?? '',
          album: currentTrack.album ?? '',
          uri: typeof currentTrack.url === 'string' ? currentTrack.url : '',
          durationSec: currentTrack.duration,
        }),
      )
      .then(res => {
        if (!cancelled) {
          setLyricsData(res);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLyricsData(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLyricsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [lyricsOpen, currentTrack]);
  const isPlaying = usePlayerStore(state => state.isPlaying);
  const position = usePlayerStore(state => state.position);
  const duration = usePlayerStore(state => state.duration);

  const activeLyricIndex = useMemo(() => {
    if (!lyricsOpen || !lyricsData?.isSynced || !lyricsData.lines.length) {
      return -1;
    }
    const pos = scrubSeconds ?? position;
    for (let i = 0; i < lyricsData.lines.length; i++) {
      const line = lyricsData.lines[i];
      const next = lyricsData.lines[i + 1];
      if (
        line &&
        line.timeSec !== null &&
        pos >= line.timeSec &&
        (next?.timeSec == null || pos < next.timeSec)
      ) {
        return i;
      }
    }
    return -1;
  }, [lyricsOpen, lyricsData, scrubSeconds, position]);

  useEffect(() => {
    if (activeLyricIndex < 0) {
      return;
    }
    const y = lyricOffsetsRef.current[activeLyricIndex];
    if (typeof y === 'number') {
      lyricsListRef.current?.scrollTo({
        y: Math.max(0, y - artworkSize * 0.32),
        animated: true,
      });
    }
  }, [activeLyricIndex, artworkSize]);
  const shuffleEnabled = usePlayerStore(state => state.shuffleEnabled);
  const repeatMode = usePlayerStore(state => state.repeatMode);
  const sleepTimerEndsAt = usePlayerStore(state => state.sleepTimerEndsAt);
  const sleepAfterCurrentTrack = usePlayerStore(
    state => state.sleepAfterCurrentTrack,
  );
  const togglePlayPause = usePlayerStore(state => state.togglePlayPause);
  const skipNext = usePlayerStore(state => state.skipNext);
  const skipPrevious = usePlayerStore(state => state.skipPrevious);
  const seekTo = usePlayerStore(state => state.seekTo);
  const setShuffleEnabled = usePlayerStore(state => state.setShuffleEnabled);
  const setRepeatMode = usePlayerStore(state => state.setRepeatMode);
  const [sleepNowMs, setSleepNowMs] = useState(Date.now());

  useEffect(() => {
    if (!sleepTimerEndsAt) {
      return;
    }
    setSleepNowMs(Date.now());
    const id = setInterval(() => {
      setSleepNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [sleepTimerEndsAt]);

  const sleepActive = Boolean(sleepTimerEndsAt || sleepAfterCurrentTrack);
  const sleepCountdown = formatCountdown(sleepTimerEndsAt, sleepNowMs);

  const dbSongs = useLibraryStore(state => state.songs);
  const toggleFavorite = useLibraryStore(state => state.toggleFavorite);

  const durationSec = Math.max(1, duration);

  const artworkSwipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 18 || gesture.dy > 24,
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy > 90 && Math.abs(gesture.dy) > Math.abs(gesture.dx)) {
            navigation.goBack();
            return;
          }
          if (gesture.dx < -55) {
            void skipNext();
          } else if (gesture.dx > 55) {
            void skipPrevious();
          }
        },
      }),
    [navigation, skipNext, skipPrevious],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: evt => {
          const ratio = Math.min(
            1,
            Math.max(0, evt.nativeEvent.locationX / trackWidthRef.current),
          );
          setScrubSeconds(ratio * durationSec);
        },
        onPanResponderMove: evt => {
          const ratio = Math.min(
            1,
            Math.max(0, evt.nativeEvent.locationX / trackWidthRef.current),
          );
          setScrubSeconds(ratio * durationSec);
        },
        onPanResponderRelease: evt => {
          const ratio = Math.min(
            1,
            Math.max(0, evt.nativeEvent.locationX / trackWidthRef.current),
          );
          const target = ratio * durationSec;
          setScrubSeconds(null);
          void seekTo(target);
        },
        onPanResponderTerminate: () => {
          setScrubSeconds(null);
        },
      }),
    [durationSec, seekTo],
  );

  if (!currentTrack) {
    return (
      <ScreenContainer includeBottomInset>
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>No track is currently playing</Text>
          <Pressable
            onPress={() => navigation.goBack()}
            style={styles.backPill}>
            <Text style={styles.backPillText}>Go Back</Text>
          </Pressable>
        </View>
      </ScreenContainer>
    );
  }

  const dbSong = dbSongs.find(item => item.id === String(currentTrack.id));
  const title = currentTrack.title ?? 'Unknown Title';
  const artist = currentTrack.artist ?? 'Unknown Artist';
  const album = currentTrack.album ?? 'Local Library';
  const initials = title.slice(0, 2).toUpperCase() || 'IS';
  const artworkUri =
    typeof currentTrack.artwork === 'string' ? currentTrack.artwork : undefined;
  const isFavorite = Boolean(dbSong?.isFavorite);
  const displayedPos = scrubSeconds ?? position;
  const progressRatio = Math.min(1, Math.max(0, displayedPos / durationSec));

  return (
    <ScreenContainer includeBottomInset style={styles.container}>
      {artworkUri ? (
        <>
          <Image
            source={{ uri: artworkUri }}
            blurRadius={42}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
          <View style={styles.dynamicScrim} />
        </>
      ) : null}
      <View style={styles.topBar}>
        <Pressable
          onPress={() => navigation.goBack()}
          hitSlop={10}
          style={styles.iconBtn}>
          <ChevronDown size={24} color={colors.primaryText} />
        </Pressable>
        <View style={styles.topCenter}>
          <Text style={styles.overline}>NOW PLAYING</Text>
          <Text numberOfLines={1} style={styles.albumLabel}>
            {album}
          </Text>
        </View>
        <View style={styles.iconBtn} />
      </View>

      <View
        style={styles.artworkWrap}
        {...(lyricsOpen ? {} : artworkSwipeResponder.panHandlers)}>
        {lyricsOpen ? (
          <View
            style={[
              styles.lyricsCard,
              { width: artworkSize, height: artworkSize },
            ]}>
            <View style={styles.lyricsBoxHeader}>
              <Text style={styles.lyricsSubtitle}>
                {lyricsData
                  ? `${lyricsData.source}${lyricsData.isSynced ? ' • Tap line to seek' : ''}`
                  : 'Lyrics'}
              </Text>
              <Pressable onPress={() => setLyricsOpen(false)} hitSlop={8}>
                <Text style={[styles.lyricsSubtitle, { color: accent.primaryAccent }]}>
                  Cover Art
                </Text>
              </Pressable>
            </View>
            {lyricsLoading ? (
              <View style={styles.lyricsEmpty}>
                <ActivityIndicator size="small" color={accent.primaryAccent} />
                <Text style={[styles.lyricsEmptyText, { marginTop: spacing.sm }]}>
                  Searching local .lrc &amp; LRCLIB...
                </Text>
              </View>
            ) : lyricsData && lyricsData.lines.length > 0 ? (
              <ScrollView
                ref={node => {
                  lyricsListRef.current = node;
                }}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: spacing.xl }}>
                {lyricsData.lines.map((line, index) => {
                  const isActiveLine = index === activeLyricIndex;
                  return (
                    <Pressable
                      key={`${index}-${line.timeSec ?? 'p'}`}
                      onLayout={e => {
                        lyricOffsetsRef.current[index] = e.nativeEvent.layout.y;
                      }}
                      onPress={() => {
                        if (line.timeSec !== null) {
                          void seekTo(line.timeSec);
                        }
                      }}
                      style={styles.lyricLineBtn}>
                      <Text
                        style={[
                          styles.lyricLineText,
                          isActiveLine && [
                            styles.lyricLineActive,
                            { color: accent.primaryAccent },
                          ],
                        ]}>
                        {line.text}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={styles.lyricsEmpty}>
                <Text style={styles.lyricsEmptyText}>
                  No .lrc file or LRCLIB lyrics found for this track.
                </Text>
                {geminiApiKey.trim() ? (
                  <Pressable
                    onPress={() => {
                      const id = Number(currentTrack.id);
                      if (!Number.isFinite(id) || id <= 0) {
                        return;
                      }
                      setLyricsLoading(true);
                      void fetchLyricsWithGemini(getDatabase(), geminiApiKey, {
                        id,
                        title,
                        artist,
                        album: currentTrack.album ?? '',
                      })
                        .then(res => setLyricsData(res))
                        .finally(() => setLyricsLoading(false));
                    }}
                    style={[
                      styles.geminiLyricsBtn,
                      { backgroundColor: accent.primaryAccent },
                    ]}>
                    <Text style={styles.geminiLyricsBtnText}>
                      Fetch Lyrics with Gemini
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>
        ) : (
          <ArtworkTile
            initials={initials}
            backgroundColor={colors.SURFACE_SECONDARY}
            artworkUri={artworkUri}
            size={artworkSize}
            borderRadius={radius.xl}
          />
        )}
      </View>

      <BeatVisualizer isPlaying={isPlaying} color={accent.primaryAccent} />

      <View style={styles.trackMetaRow}>
        <View style={styles.trackMeta}>
          <Text numberOfLines={1} style={styles.songTitle}>
            {title}
          </Text>
          <Text numberOfLines={1} style={styles.artistName}>
            {artist}
          </Text>
          {songPlaylists.length > 0 ? (
            <Text numberOfLines={1} style={styles.playlistBadges}>
              In: {songPlaylists.map(p => p.name).join(' • ')}
            </Text>
          ) : null}
          {songMeta &&
          (songMeta.actor ||
            songMeta.movie ||
            songMeta.musicDirector ||
            songMeta.releaseYear > 0) ? (
            <Text
              numberOfLines={1}
              style={[styles.playlistBadges, { color: accent.primaryAccent }]}>
              {[
                songMeta.actor,
                songMeta.movie,
                songMeta.musicDirector,
                songMeta.releaseYear > 0 ? String(songMeta.releaseYear) : '',
              ]
                .filter(Boolean)
                .join(' • ')}
            </Text>
          ) : null}
        </View>
        <View style={styles.metaActions}>
          <Pressable
            onPress={() => setLyricsOpen(prev => !prev)}
            hitSlop={10}
            style={styles.iconBtn}>
            <FileText
              size={20}
              color={lyricsOpen ? accent.primaryAccent : colors.secondaryText}
            />
          </Pressable>
          <Pressable
            onPress={() => setSleepModalOpen(true)}
            hitSlop={10}
            style={styles.iconBtn}>
            <Moon
              size={21}
              color={
                sleepActive ? accent.primaryAccent : colors.secondaryText
              }
            />
          </Pressable>
          <Pressable
            onPress={() => setPlaylistModalOpen(true)}
            hitSlop={10}
            style={styles.iconBtn}>
            <ListPlus size={22} color={colors.secondaryText} />
          </Pressable>
          <Pressable
            onPress={() => {
              if (currentTrack.id) {
                void toggleFavorite(String(currentTrack.id));
              }
            }}
            hitSlop={10}
            style={styles.iconBtn}>
            <Heart
              size={22}
              color={isFavorite ? accent.primaryAccent : colors.secondaryText}
              fill={isFavorite ? accent.primaryAccent : 'transparent'}
            />
          </Pressable>
        </View>
      </View>

      <View style={styles.progressSection}>
        <View
          onLayout={e => {
            trackWidthRef.current = Math.max(1, e.nativeEvent.layout.width);
          }}
          {...panResponder.panHandlers}
          style={styles.seekTouchArea}>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${progressRatio * 100}%`,
                  backgroundColor: accent.primaryAccent,
                },
              ]}
            />
          </View>
        </View>
        <View style={styles.timeRow}>
          <Text style={styles.timeText}>{formatDuration(displayedPos)}</Text>
          {sleepActive ? (
            <Pressable onPress={() => setSleepModalOpen(true)}>
              <Text style={[styles.sleepBadge, { color: accent.primaryAccent }]}>
                {sleepTimerEndsAt
                  ? `Sleep ${sleepCountdown}`
                  : 'Sleep: End of song'}
              </Text>
            </Pressable>
          ) : null}
          <Text style={styles.timeText}>{formatDuration(durationSec)}</Text>
        </View>
      </View>

      <View style={styles.controlsRow}>
        <Pressable
          onPress={() => {
            void (async () => {
              if (!shuffleEnabled && repeatMode === 'off') {
                await setShuffleEnabled(true);
              } else if (shuffleEnabled) {
                await setShuffleEnabled(false);
                await setRepeatMode('all');
              } else if (repeatMode === 'all') {
                await setRepeatMode('one');
              } else {
                await setRepeatMode('off');
              }
            })();
          }}
          hitSlop={10}
          style={styles.iconBtn}>
          {shuffleEnabled ? (
            <Shuffle size={20} color={accent.primaryAccent} />
          ) : repeatMode === 'one' ? (
            <Repeat1 size={20} color={accent.primaryAccent} />
          ) : (
            <Repeat
              size={20}
              color={
                repeatMode === 'all'
                  ? accent.primaryAccent
                  : colors.secondaryText
              }
            />
          )}
        </Pressable>

        <Pressable
          onPress={() => {
            void skipPrevious();
          }}
          hitSlop={10}
          style={styles.skipBtn}>
          <SkipBack
            size={28}
            color={colors.primaryText}
            fill={colors.primaryText}
          />
        </Pressable>

        <Pressable
          onPress={() => {
            void togglePlayPause();
          }}
          style={[styles.playBtn, { backgroundColor: accent.primaryAccent }]}>
          {isPlaying ? (
            <Pause
              size={30}
              color={colors.background}
              fill={colors.background}
            />
          ) : (
            <Play
              size={30}
              color={colors.background}
              fill={colors.background}
            />
          )}
        </Pressable>

        <Pressable
          onPress={() => {
            void skipNext();
          }}
          hitSlop={10}
          style={styles.skipBtn}>
          <SkipForward
            size={28}
            color={colors.primaryText}
            fill={colors.primaryText}
          />
        </Pressable>

        <Pressable
          onPress={() => navigation.navigate('Queue')}
          hitSlop={10}
          style={styles.iconBtn}>
          <ListOrdered size={22} color={colors.primaryText} />
        </Pressable>
      </View>

      <AddToPlaylistModal
        visible={playlistModalOpen}
        songIds={currentTrack.id ? [String(currentTrack.id)] : []}
        songTitle={title}
        onClose={() => setPlaylistModalOpen(false)}
      />

      <SleepTimerModal
        visible={sleepModalOpen}
        onClose={() => setSleepModalOpen(false)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: spacing.xl,
    justifyContent: 'space-between',
    paddingBottom: spacing.xl,
  },
  dynamicScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(8, 8, 8, 0.82)',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.sm,
  },
  topCenter: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  overline: {
    ...typography.overline,
    color: colors.secondaryText,
  },
  albumLabel: {
    ...typography.caption,
    color: colors.primaryText,
    marginTop: 2,
  },
  iconBtn: {
    padding: spacing.xs,
  },
  artworkWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: spacing.lg,
  },
  trackMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  trackMeta: {
    flex: 1,
  },
  metaActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  songTitle: {
    ...typography.title1,
    color: colors.primaryText,
  },
  artistName: {
    ...typography.body,
    color: colors.secondaryText,
    marginTop: 4,
  },
  playlistBadges: {
    ...typography.caption,
    color: colors.PRIMARY_GOLD,
    fontSize: 11,
    marginTop: 4,
  },
  progressSection: {
    marginTop: spacing.md,
  },
  seekTouchArea: {
    paddingVertical: spacing.sm,
  },
  progressTrack: {
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.elevatedSurface,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryAccent,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  timeText: {
    ...typography.caption,
    color: colors.secondaryText,
  },
  sleepBadge: {
    ...typography.caption,
    color: colors.primaryAccent,
    fontWeight: '600',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
  },
  skipBtn: {
    padding: spacing.sm,
  },
  playBtn: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: colors.primaryAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  emptyText: {
    ...typography.body,
    color: colors.secondaryText,
  },
  backPill: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  backPillText: {
    ...typography.caption,
    color: colors.primaryText,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  sleepSheet: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  sleepTitle: {
    ...typography.title2,
    color: colors.primaryText,
    marginBottom: spacing.md,
  },
  sleepOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  sleepOptionBtn: {
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.elevatedSurface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sleepOptionActive: {
    backgroundColor: colors.primaryAccent,
    borderColor: colors.primaryAccent,
  },
  sleepOptionText: {
    ...typography.caption,
    color: colors.primaryText,
    fontWeight: '600',
  },
  sleepOptionTextActive: {
    color: colors.background,
  },
  lyricsBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    justifyContent: 'flex-end',
  },
  lyricsSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
    maxHeight: '78%',
  },
  lyricsCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  lyricsTitleWrap: {
    flex: 1,
    marginRight: spacing.md,
  },
  lyricsTitle: {
    ...typography.title2,
    color: colors.primaryText,
  },
  lyricsSubtitle: {
    ...typography.caption,
    color: colors.secondaryText,
  },
  lyricsCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.elevatedSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lyricsEmpty: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
  },
  lyricsEmptyText: {
    ...typography.body,
    color: colors.secondaryText,
    textAlign: 'center',
  },
  lyricLineBtn: {
    paddingVertical: spacing.sm,
  },
  lyricLineText: {
    ...typography.title3,
    color: colors.secondaryText,
    lineHeight: 26,
  },
  lyricLineActive: {
    color: colors.primaryAccent,
    fontWeight: '700',
  },
  lyricsCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  lyricsBoxHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  geminiLyricsBtn: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  geminiLyricsBtnText: {
    ...typography.captionMedium,
    color: colors.background,
    fontWeight: '700',
  },
});
