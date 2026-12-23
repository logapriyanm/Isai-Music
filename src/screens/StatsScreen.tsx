import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  Calendar,
  Clock,
  Compass,
  Disc,
  History,
  Music2,
  TrendingUp,
  User,
} from 'lucide-react-native';
import { ArtworkTile } from '../components/ArtworkTile';
import { ScreenContainer } from '../components/ScreenContainer';
import { ScreenHeader } from '../components/ScreenHeader';
import { getDatabase } from '../database/client';
import { runMigrations } from '../database/migrations';
import { getListeningStats, ListeningStats } from '../database/statsRepository';
import { usePlayTrack } from '../hooks/usePlayTrack';
import { colors, radius, spacing, typography } from '../theme';
import { RootStackParamList } from '../types/navigation';

type Props = NativeStackScreenProps<RootStackParamList, 'Stats'>;

function formatHoursMinutes(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  if (mins < 60) {
    return `${mins}m`;
  }
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hrs}h ${rem}m`;
}

export function StatsScreen({ navigation }: Props): React.JSX.Element {
  const [stats, setStats] = useState<ListeningStats | null>(null);
  const [loading, setLoading] = useState(true);
  const playTrack = usePlayTrack();

  const loadStats = useCallback(async () => {
    setLoading(true);
    try {
      const db = getDatabase();
      await runMigrations(db);
      const data = await getListeningStats(db);
      setStats(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const maxDailySec = Math.max(
    60,
    ...(stats?.dailyDurations.map(d => d.durationSec) ?? [60]),
  );

  return (
    <ScreenContainer includeBottomInset>
      <ScreenHeader
        title="Listening Stats"
        subtitle="Your offline music insights"
        onBack={() => navigation.goBack()}
      />
      {loading || !stats ? (
        <View style={styles.loader}>
          <ActivityIndicator color={colors.PRIMARY_GOLD} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}>
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <Clock size={18} color={colors.PRIMARY_GOLD} />
              <Text style={styles.kpiValue}>
                {formatHoursMinutes(stats.totalListeningSec)}
              </Text>
              <Text style={styles.kpiLabel}>Total Listening</Text>
            </View>
            <View style={styles.kpiCard}>
              <Music2 size={18} color={colors.PRIMARY_GOLD} />
              <Text style={styles.kpiValue}>{stats.totalSongsPlayed}</Text>
              <Text style={styles.kpiLabel}>Songs Played</Text>
            </View>
            <View style={styles.kpiCard}>
              <Calendar size={18} color={colors.PRIMARY_GOLD} />
              <Text style={styles.kpiValue}>
                {formatHoursMinutes(stats.todayListeningSec)}
              </Text>
              <Text style={styles.kpiLabel}>Today</Text>
            </View>
            <View style={styles.kpiCard}>
              <Compass size={18} color={colors.PRIMARY_GOLD} />
              <Text style={styles.kpiValue}>{stats.discovery.discoveryPct}%</Text>
              <Text style={styles.kpiLabel}>Library Explored</Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <TrendingUp size={16} color={colors.PRIMARY_GOLD} />
              <Text style={styles.cardTitle}>Daily Listening (Last 7 Days)</Text>
            </View>
            <View style={styles.chartRow}>
              {stats.dailyDurations.map((pt, idx) => {
                const heightPct = Math.max(
                  8,
                  Math.round((pt.durationSec / maxDailySec) * 100),
                );
                return (
                  <View key={`${pt.dateLabel}-${idx}`} style={styles.barCol}>
                    <Text style={styles.barMin}>
                      {Math.round(pt.durationSec / 60)}m
                    </Text>
                    <View style={styles.barTrack}>
                      <View
                        style={[styles.barFill, { height: `${heightPct}%` }]}
                      />
                    </View>
                    <Text style={styles.barDay}>{pt.dateLabel}</Text>
                  </View>
                );
              })}
            </View>
          </View>

          <View style={styles.reportRow}>
            <View style={styles.reportCard}>
              <Text style={styles.reportOverline}>WEEKLY REPORT</Text>
              <Text style={styles.reportValue}>
                {formatHoursMinutes(stats.weeklyListeningSec)}
              </Text>
              <Text style={styles.reportSub}>
                {stats.weeklyPlays} sessions (7d)
              </Text>
            </View>
            <View style={styles.reportCard}>
              <Text style={styles.reportOverline}>MONTHLY REPORT</Text>
              <Text style={styles.reportValue}>
                {formatHoursMinutes(stats.monthlyListeningSec)}
              </Text>
              <Text style={styles.reportSub}>
                {stats.monthlyPlays} sessions (30d)
              </Text>
            </View>
          </View>

          {stats.wrapped.topActor ||
          stats.wrapped.topDirector ||
          stats.wrapped.topDecade ? (
            <View style={styles.wrappedCard}>
              <Text style={styles.reportOverline}>ISAI WRAPPED</Text>
              <View style={styles.wrappedGrid}>
                <View style={styles.wrappedItem}>
                  <Text style={styles.wrappedLabel}>Top Hero</Text>
                  <Text style={styles.wrappedValue} numberOfLines={1}>
                    {stats.wrapped.topActor ?? '—'}
                  </Text>
                </View>
                <View style={styles.wrappedItem}>
                  <Text style={styles.wrappedLabel}>Music Director</Text>
                  <Text style={styles.wrappedValue} numberOfLines={1}>
                    {stats.wrapped.topDirector ?? '—'}
                  </Text>
                </View>
                <View style={styles.wrappedItem}>
                  <Text style={styles.wrappedLabel}>Top Era</Text>
                  <Text style={styles.wrappedValue}>
                    {stats.wrapped.topDecade ?? '—'}
                  </Text>
                </View>
              </View>
            </View>
          ) : null}

          {stats.mostPlayedAlbum ? (
            <Pressable
              onPress={() =>
                navigation.navigate('Songs', {
                  filterAlbum: stats.mostPlayedAlbum?.album,
                })
              }
              style={styles.albumCard}>
              <ArtworkTile
                initials={stats.mostPlayedAlbum.album.slice(0, 2).toUpperCase()}
                backgroundColor={colors.SURFACE_ELEVATED}
                artworkUri={stats.mostPlayedAlbum.artworkUri || undefined}
                size={60}
                borderRadius={radius.md}
              />
              <View style={styles.albumMeta}>
                <View style={styles.albumBadge}>
                  <Disc size={12} color={colors.PRIMARY_GOLD} />
                  <Text style={styles.albumBadgeText}>MOST PLAYED ALBUM</Text>
                </View>
                <Text numberOfLines={1} style={styles.albumTitle}>
                  {stats.mostPlayedAlbum.album}
                </Text>
                <Text numberOfLines={1} style={styles.albumSub}>
                  {stats.mostPlayedAlbum.artist} •{' '}
                  {stats.mostPlayedAlbum.playCount} plays
                </Text>
              </View>
            </Pressable>
          ) : null}

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Compass size={16} color={colors.PRIMARY_GOLD} />
              <Text style={styles.cardTitle}>Music Discovery</Text>
            </View>
            <Text style={styles.discoveryLine}>
              • {stats.discovery.uniqueSongsPlayed} of{' '}
              {stats.discovery.totalSongs} songs played (
              {stats.discovery.discoveryPct}%)
            </Text>
            <Text style={styles.discoveryLine}>
              • {stats.discovery.neverPlayedCount} tracks never played yet
            </Text>
            <Text style={styles.discoveryLine}>
              • {stats.discovery.uniqueArtistsPlayed} artists &{' '}
              {stats.discovery.uniqueAlbumsPlayed} albums explored
            </Text>
          </View>

          {stats.topArtists.length > 0 ? (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <User size={16} color={colors.PRIMARY_GOLD} />
                <Text style={styles.cardTitle}>Top 10 Artists</Text>
              </View>
              {stats.topArtists.map((art, idx) => (
                <Pressable
                  key={art.artist}
                  onPress={() =>
                    navigation.navigate('Songs', { filterArtist: art.artist })
                  }
                  style={styles.rankRow}>
                  <Text style={styles.rankNum}>{idx + 1}</Text>
                  <Text numberOfLines={1} style={styles.rankName}>
                    {art.artist}
                  </Text>
                  <Text style={styles.rankCount}>{art.playCount} plays</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {stats.topSongs.length > 0 ? (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Music2 size={16} color={colors.PRIMARY_GOLD} />
                <Text style={styles.cardTitle}>Top 10 Songs</Text>
              </View>
              {stats.topSongs.map((song, idx) => (
                <Pressable
                  key={song.id}
                  onPress={() => {
                    playTrack(String(song.id));
                    navigation.navigate('NowPlaying');
                  }}
                  style={styles.rankRow}>
                  <Text style={styles.rankNum}>{idx + 1}</Text>
                  <View style={styles.rankSongMeta}>
                    <Text numberOfLines={1} style={styles.rankName}>
                      {song.title}
                    </Text>
                    <Text numberOfLines={1} style={styles.rankSub}>
                      {song.artist}
                    </Text>
                  </View>
                  <Text style={styles.rankCount}>{song.playCount} plays</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {stats.history.length > 0 ? (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <History size={16} color={colors.PRIMARY_GOLD} />
                <Text style={styles.cardTitle}>Listening History</Text>
              </View>
              {stats.history.map(item => (
                <Pressable
                  key={`${item.songId}-${item.playedAt}`}
                  onPress={() => {
                    playTrack(String(item.songId));
                    navigation.navigate('NowPlaying');
                  }}
                  style={styles.rankRow}>
                  <ArtworkTile
                    initials={item.title.slice(0, 2).toUpperCase()}
                    backgroundColor={colors.SURFACE_ELEVATED}
                    artworkUri={item.artworkUri || undefined}
                    size={36}
                    borderRadius={radius.sm}
                  />
                  <View style={styles.rankSongMeta}>
                    <Text numberOfLines={1} style={styles.rankName}>
                      {item.title}
                    </Text>
                    <Text numberOfLines={1} style={styles.rankSub}>
                      {item.artist}
                    </Text>
                  </View>
                  <Text style={styles.rankCount}>
                    {new Date(item.playedAt).toLocaleDateString()}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: spacing.base,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  kpiCard: {
    width: '48.5%',
    backgroundColor: colors.SURFACE_PRIMARY,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.BORDER,
    padding: spacing.md,
    gap: 4,
  },
  kpiValue: {
    ...typography.title1,
    color: colors.TEXT_PRIMARY,
  },
  kpiLabel: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
  },
  card: {
    backgroundColor: colors.SURFACE_PRIMARY,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.BORDER,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  cardTitle: {
    ...typography.sectionHeading,
    fontSize: 15,
    color: colors.TEXT_PRIMARY,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 120,
    paddingTop: spacing.sm,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  barMin: {
    ...typography.metadata,
    color: colors.TEXT_MUTED,
    fontSize: 10,
  },
  barTrack: {
    width: 12,
    height: 70,
    borderRadius: 6,
    backgroundColor: colors.SURFACE_SECONDARY,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    backgroundColor: colors.PRIMARY_GOLD,
    borderRadius: 6,
  },
  barDay: {
    ...typography.metadata,
    color: colors.TEXT_SECONDARY,
  },
  reportRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  reportCard: {
    flex: 1,
    backgroundColor: colors.SURFACE_PRIMARY,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.BORDER,
    padding: spacing.md,
    gap: 2,
  },
  reportOverline: {
    ...typography.overline,
    color: colors.PRIMARY_GOLD,
  },
  reportValue: {
    ...typography.title2,
    color: colors.TEXT_PRIMARY,
  },
  reportSub: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
  },
  albumCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.SURFACE_PRIMARY,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.BORDER,
    padding: spacing.md,
  },
  albumMeta: {
    flex: 1,
    gap: 2,
  },
  albumBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  albumBadgeText: {
    ...typography.overline,
    color: colors.PRIMARY_GOLD,
  },
  albumTitle: {
    ...typography.headline,
    color: colors.TEXT_PRIMARY,
  },
  albumSub: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
  },
  discoveryLine: {
    ...typography.body,
    color: colors.TEXT_SECONDARY,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 6,
  },
  rankNum: {
    width: 22,
    ...typography.headline,
    color: colors.PRIMARY_GOLD,
    textAlign: 'center',
  },
  rankSongMeta: {
    flex: 1,
  },
  rankName: {
    flex: 1,
    ...typography.body,
    color: colors.TEXT_PRIMARY,
    fontWeight: '500',
  },
  rankSub: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
  },
  rankCount: {
    ...typography.caption,
    color: colors.TEXT_MUTED,
  },
  wrappedCard: {
    backgroundColor: colors.SURFACE_PRIMARY,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.base,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  wrappedGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  wrappedItem: {
    flex: 1,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  wrappedLabel: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
  },
  wrappedValue: {
    ...typography.bodyMedium,
    color: colors.PRIMARY_GOLD,
    marginTop: 2,
  },
});

