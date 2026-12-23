import React, { useState } from 'react';
import {
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Plus, Trash2 } from 'lucide-react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ArtworkTile } from '../components/ArtworkTile';
import { ScreenContainer } from '../components/ScreenContainer';
import { ScreenHeader } from '../components/ScreenHeader';
import { useLibraryStore } from '../store/useLibraryStore';
import { colors, radius, spacing, typography } from '../theme';
import { RootStackParamList } from '../types/navigation';

type Props = NativeStackScreenProps<RootStackParamList, 'Playlists'>;

export function PlaylistsScreen({ navigation }: Props): React.JSX.Element {
  const [newName, setNewName] = useState('');
  const dbPlaylists = useLibraryStore(state => state.playlists);
  const createPlaylist = useLibraryStore(state => state.createPlaylist);
  const deletePlaylist = useLibraryStore(state => state.deletePlaylist);

  const handleCreate = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      return;
    }
    setNewName('');
    await createPlaylist(trimmed);
  };

  return (
    <ScreenContainer includeBottomInset>
      <ScreenHeader
        title="Playlists"
        subtitle={`${dbPlaylists.length} local playlists`}
        onBack={() => navigation.goBack()}
      />
      <View style={styles.createRow}>
        <TextInput
          value={newName}
          onChangeText={setNewName}
          placeholder="New playlist name..."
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
          <Plus size={18} color={colors.background} />
          <Text style={styles.createBtnText}>Create</Text>
        </Pressable>
      </View>
      <FlatList
        data={dbPlaylists}
        keyExtractor={item => String(item.id)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.smartSection}>
            <Text style={styles.smartLabel}>SMART PLAYLISTS</Text>
            <View style={styles.smartGrid}>
              {[
                {
                  label: 'Most Played',
                  params: { filterMode: 'mostPlayed' as const },
                },
                {
                  label: 'Recently Added',
                  params: { filterMode: 'recentAdded' as const },
                },
                {
                  label: 'Favourites',
                  params: { filterFavorites: true },
                },
                {
                  label: 'Forgotten Gems',
                  params: { filterMode: 'neverPlayed' as const },
                },
              ].map(smart => (
                <Pressable
                  key={smart.label}
                  onPress={() => navigation.navigate('Songs', smart.params)}
                  style={({ pressed }) => [
                    styles.smartChip,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={styles.smartChipText}>{smart.label}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={[styles.smartLabel, styles.myPlaylistsLabel]}>
              YOUR PLAYLISTS
            </Text>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              No playlists created yet. Create one above.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              navigation.navigate('PlaylistDetail', {
                playlistId: item.id,
                playlistName: item.name,
                coverUri: item.coverUri,
              })
            }
            style={({ pressed }) => [
              styles.card,
              pressed && styles.pressed,
            ]}>
            {!item.coverUri &&
            item.collageArtworks &&
            item.collageArtworks.length >= 2 ? (
              <View style={styles.collageBox}>
                {[0, 1, 2, 3].map(idx => {
                  const uri =
                    item.collageArtworks?.[idx % item.collageArtworks.length];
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
                initials={item.name.slice(0, 2).toUpperCase() || 'PL'}
                backgroundColor={colors.elevatedSurface}
                artworkUri={item.coverUri ?? item.collageArtworks?.[0]}
                size={48}
                borderRadius={radius.md}
              />
            )}
            <View style={styles.meta}>
              <Text style={styles.name}>{item.name}</Text>
              <Text numberOfLines={1} style={styles.desc}>
                Local SQLite playlist
              </Text>
              <Text style={styles.count}>{item.songCount} songs</Text>
            </View>
            <Pressable
              onPress={() => {
                void deletePlaylist(item.id);
              }}
              hitSlop={10}
              style={styles.deleteBtn}>
              <Trash2 size={18} color={colors.error} />
            </Pressable>
          </Pressable>
        )}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  createRow: {
    flexDirection: 'row',
    paddingHorizontal: spacing.base,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.primaryText,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primaryAccent,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  createBtnText: {
    ...typography.caption,
    color: colors.background,
    fontWeight: '700',
  },
  list: {
    paddingHorizontal: spacing.base,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  iconTile: {
    width: 58,
    height: 58,
    borderRadius: radius.md,
    backgroundColor: '#4C1D95',
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: {
    flex: 1,
  },
  name: {
    ...typography.headline,
    color: colors.primaryText,
  },
  desc: {
    ...typography.caption,
    color: colors.secondaryText,
    marginTop: 2,
  },
  count: {
    ...typography.caption,
    color: colors.primaryAccent,
    marginTop: 4,
    fontWeight: '600',
  },
  deleteBtn: {
    padding: spacing.xs,
  },
  empty: {
    paddingTop: spacing.xxxl,
    alignItems: 'center',
  },
  emptyText: {
    ...typography.body,
    color: colors.secondaryText,
    textAlign: 'center',
  },
  pressed: {
    backgroundColor: colors.elevatedSurface,
  },
  smartSection: {
    marginBottom: spacing.md,
  },
  smartLabel: {
    ...typography.overline,
    color: colors.secondaryText,
    marginBottom: spacing.xs,
  },
  myPlaylistsLabel: {
    marginTop: spacing.md,
  },
  smartGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  smartChip: {
    backgroundColor: colors.elevatedSurface,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  smartChipText: {
    ...typography.caption,
    color: colors.primaryAccent,
    fontWeight: '700',
  },
  collageBox: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    overflow: 'hidden',
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: colors.elevatedSurface,
  },
  collageCell: {
    width: 24,
    height: 24,
  },
});
