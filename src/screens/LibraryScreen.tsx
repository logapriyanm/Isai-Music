import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
  ChevronRight,
  Disc,
  Heart,
  ListMusic,
  Music2,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react-native';
import { ScreenContainer } from '../components/ScreenContainer';
import { SectionHeader } from '../components/SectionHeader';
import { getDatabase } from '../database/client';
import { runMigrations } from '../database/migrations';
import {
  DbActorRow,
  DbDecadeRow,
  DbMusicDirectorRow,
  getActorsSummaryInDb,
  getDecadesSummaryInDb,
  getMusicDirectorsSummaryInDb,
} from '../database/songRepository';
import { openAppPermissionSettings } from '../features/scanner/permissions';
import {
  loadCachedPersonImages,
  resolvePersonImageUrl,
} from '../features/metadata/personImageService';
import { useLibraryStore } from '../store/useLibraryStore';
import { colors, radius, spacing, typography } from '../theme';
import { RootStackParamList } from '../types/navigation';

type RootNav = NativeStackNavigationProp<RootStackParamList>;

export function LibraryScreen(): React.JSX.Element {
  const navigation = useNavigation<RootNav>();

  const albums = useLibraryStore(state => state.albums);
  const artists = useLibraryStore(state => state.artists);
  const playlists = useLibraryStore(state => state.playlists);
  const totalSongs = useLibraryStore(state => state.totalSongs);
  const totalFavorites = useLibraryStore(state => state.totalFavorites);
  const permissionStatus = useLibraryStore(state => state.permissionStatus);
  const isScanning = useLibraryStore(state => state.isScanning);
  const scanError = useLibraryStore(state => state.scanError);
  const initializeLibrary = useLibraryStore(state => state.initializeLibrary);
  const requestAndScan = useLibraryStore(state => state.requestAndScan);

  const [actors, setActors] = useState<DbActorRow[]>([]);
  const [musicDirectors, setMusicDirectors] = useState<DbMusicDirectorRow[]>(
    [],
  );
  const [decades, setDecades] = useState<DbDecadeRow[]>([]);
  const [personImages, setPersonImages] = useState<Record<string, string>>({});

  useEffect(() => {
    void initializeLibrary();
  }, [initializeLibrary]);

  useEffect(() => {
    let cancelled = false;
    const db = getDatabase();
    void runMigrations(db)
      .then(async () => {
        const [actorRows, directorRows, decadeRows] = await Promise.all([
          getActorsSummaryInDb(db, 20),
          getMusicDirectorsSummaryInDb(db, 20),
          getDecadesSummaryInDb(db),
        ]);
        if (!cancelled) {
          setActors(actorRows);
          setMusicDirectors(directorRows);
          setDecades(decadeRows);
          const allNames = [
            ...actorRows.map(a => a.actor),
            ...directorRows.map(d => d.musicDirector),
          ];
          const cached = await loadCachedPersonImages(db, allNames);
          if (!cancelled) {
            setPersonImages(cached);
          }
          for (const a of actorRows) {
            if (cancelled) break;
            const key = a.actor.trim().toLowerCase().replace(/\s+/g, ' ');
            if (!cached[key]) {
              const url = await resolvePersonImageUrl(db, a.actor, 'actor');
              if (url && !cancelled) {
                setPersonImages(prev => ({ ...prev, [key]: url }));
              }
            }
          }
          for (const d of directorRows) {
            if (cancelled) break;
            const key = d.musicDirector
              .trim()
              .toLowerCase()
              .replace(/\s+/g, ' ');
            if (!cached[key]) {
              const url = await resolvePersonImageUrl(
                db,
                d.musicDirector,
                'composer',
              );
              if (url && !cancelled) {
                setPersonImages(prev => ({ ...prev, [key]: url }));
              }
            }
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [totalSongs]);

  const categories = [
    {
      label: 'Songs',
      count: `${totalSongs} tracks`,
      icon: Music2,
      onPress: () => navigation.navigate('Songs'),
    },
    {
      label: 'Albums',
      count: `${albums.length} albums`,
      icon: Disc,
      onPress: () => navigation.navigate('Albums'),
    },
    {
      label: 'Artists',
      count: `${artists.length} artists`,
      icon: Users,
      onPress: () => navigation.navigate('Artists'),
    },
    {
      label: 'Playlists',
      count: `${playlists.length} playlists`,
      icon: ListMusic,
      onPress: () => navigation.navigate('Playlists'),
    },
    {
      label: 'Favourites',
      count: `${totalFavorites} liked songs`,
      icon: Heart,
      onPress: () => navigation.navigate('Songs', { filterFavorites: true }),
    },
  ];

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
            <Text style={styles.title}>Library</Text>
            <Text style={styles.subtitle}>Local audio on your device</Text>
          </View>
          <Pressable
            onPress={() => {
              void requestAndScan();
            }}
            disabled={isScanning}
            style={({ pressed }) => [
              styles.scanBtn,
              pressed && styles.pressed,
            ]}>
            {isScanning ? (
              <ActivityIndicator size="small" color={colors.primaryAccent} />
            ) : (
              <RefreshCw size={16} color={colors.primaryAccent} />
            )}
            <Text style={styles.scanBtnText}>
              {isScanning ? 'Scanning' : 'Scan'}
            </Text>
          </Pressable>
        </View>

        {scanError ? (
          <View style={styles.errorBanner}>
            <ShieldAlert size={18} color={colors.error} />
            <Text style={styles.errorText}>{scanError}</Text>
            {permissionStatus === 'blocked' ? (
              <Pressable
                onPress={() => {
                  void openAppPermissionSettings();
                }}>
                <Text style={styles.settingsLink}>Settings</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <View style={styles.categoryList}>
          {categories.map(item => {
            const Icon = item.icon;
            return (
              <Pressable
                key={item.label}
                onPress={item.onPress}
                style={({ pressed }) => [
                  styles.categoryRow,
                  pressed && styles.pressed,
                ]}>
                <View style={styles.iconWrap}>
                  <Icon size={20} color={colors.primaryAccent} />
                </View>
                <View style={styles.categoryMeta}>
                  <Text style={styles.categoryTitle}>{item.label}</Text>
                  <Text style={styles.categoryCount}>{item.count}</Text>
                </View>
                <ChevronRight size={18} color={colors.secondaryText} />
              </Pressable>
            );
          })}
        </View>

        {actors.length > 0 ? (
          <>
            <SectionHeader title="Heroes & Actors" />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalRow}>
              {actors.map(item => {
                const key = item.actor.trim().toLowerCase().replace(/\s+/g, ' ');
                const imageUri = personImages[key] || item.artworkUri;
                return (
                  <Pressable
                    key={item.actor}
                    onPress={() =>
                      navigation.navigate('Songs', { filterActor: item.actor })
                    }
                    style={({ pressed }) => [
                      styles.personCard,
                      pressed && styles.pressed,
                    ]}>
                    {imageUri ? (
                      <Image
                        source={{ uri: imageUri }}
                        style={styles.personAvatar}
                      />
                    ) : (
                      <View style={styles.personAvatarFallback}>
                        <Text style={styles.personInitials}>
                          {item.actor.slice(0, 2).toUpperCase()}
                        </Text>
                      </View>
                    )}
                    <Text style={styles.browseChipTitle} numberOfLines={1}>
                      {item.actor}
                    </Text>
                    <Text style={styles.browseChipSub}>
                      {item.songCount} tracks
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        ) : null}

        {decades.length > 0 ? (
          <>
            <SectionHeader title="Decades" />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalRow}>
              {decades.map(item => (
                <Pressable
                  key={item.label}
                  onPress={() =>
                    navigation.navigate('Songs', {
                      filterDecade: {
                        label: item.label,
                        startYear: item.startYear,
                        endYear: item.endYear,
                      },
                    })
                  }
                  style={({ pressed }) => [
                    styles.browseChip,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={styles.browseChipTitle}>{item.label}</Text>
                  <Text style={styles.browseChipSub}>
                    {item.songCount} tracks
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </>
        ) : null}

        {musicDirectors.length > 0 ? (
          <>
            <SectionHeader title="Music Directors" />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalRow}>
              {musicDirectors.map(item => {
                const key = item.musicDirector
                  .trim()
                  .toLowerCase()
                  .replace(/\s+/g, ' ');
                const imageUri = personImages[key] || item.artworkUri;
                return (
                  <Pressable
                    key={item.musicDirector}
                    onPress={() =>
                      navigation.navigate('Songs', {
                        filterMusicDirector: item.musicDirector,
                      })
                    }
                    style={({ pressed }) => [
                      styles.personCard,
                      pressed && styles.pressed,
                    ]}>
                    {imageUri ? (
                      <Image
                        source={{ uri: imageUri }}
                        style={styles.personAvatar}
                      />
                    ) : (
                      <View style={styles.personAvatarFallback}>
                        <Text style={styles.personInitials}>
                          {item.musicDirector.slice(0, 2).toUpperCase()}
                        </Text>
                      </View>
                    )}
                    <Text style={styles.browseChipTitle} numberOfLines={1}>
                      {item.musicDirector}
                    </Text>
                    <Text style={styles.browseChipSub}>
                      {item.songCount} tracks
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        ) : null}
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
  title: {
    ...typography.hero,
    color: colors.primaryText,
  },
  subtitle: {
    ...typography.body,
    color: colors.secondaryText,
    marginTop: 2,
  },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primaryAccentMuted,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  scanBtnText: {
    ...typography.caption,
    color: colors.primaryText,
    fontWeight: '600',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.errorMuted,
    borderColor: colors.error,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.base,
    gap: spacing.sm,
  },
  errorText: {
    ...typography.caption,
    color: colors.primaryText,
    flex: 1,
  },
  settingsLink: {
    ...typography.caption,
    color: colors.primaryAccent,
    fontWeight: '700',
  },
  categoryList: {
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.primaryAccentMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryMeta: {
    flex: 1,
  },
  categoryTitle: {
    ...typography.headline,
    color: colors.primaryText,
  },
  categoryCount: {
    ...typography.caption,
    color: colors.secondaryText,
    marginTop: 2,
  },
  emptyBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.base,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyText: {
    ...typography.body,
    color: colors.secondaryText,
  },
  pressed: {
    backgroundColor: colors.elevatedSurface,
  },
  horizontalRow: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  browseChip: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minWidth: 112,
  },
  personCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    width: 116,
    alignItems: 'center',
  },
  personAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.elevatedSurface,
    marginBottom: spacing.xs,
  },
  personAvatarFallback: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primaryAccentMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  personInitials: {
    ...typography.headline,
    color: colors.primaryAccent,
    fontSize: 16,
  },
  browseChipTitle: {
    ...typography.bodyMedium,
    color: colors.primaryText,
  },
  browseChipSub: {
    ...typography.caption,
    color: colors.secondaryText,
    marginTop: 2,
  },
});
