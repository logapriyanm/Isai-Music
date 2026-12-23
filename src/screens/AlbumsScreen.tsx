import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ArtworkTile } from '../components/ArtworkTile';
import { ScreenContainer } from '../components/ScreenContainer';
import { ScreenHeader } from '../components/ScreenHeader';
import { useLibraryStore } from '../store/useLibraryStore';
import { colors, radius, spacing, typography } from '../theme';
import { RootStackParamList } from '../types/navigation';

type Props = NativeStackScreenProps<RootStackParamList, 'Albums'>;

export function AlbumsScreen({ navigation }: Props): React.JSX.Element {
  const albums = useLibraryStore(state => state.albums);

  return (
    <ScreenContainer includeBottomInset>
      <ScreenHeader
        title="Albums"
        subtitle={`${albums.length} collections`}
        onBack={() => navigation.goBack()}
      />
      <FlatList
        data={albums}
        numColumns={2}
        keyExtractor={item => item.id}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              No albums indexed yet. Scan your local library first.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              navigation.navigate('Songs', { filterAlbum: item.title })
            }
            style={({ pressed }) => [
              styles.card,
              pressed && styles.pressed,
            ]}>
            <ArtworkTile
              initials={item.artworkInitials}
              backgroundColor={item.artworkColor}
              artworkUri={item.artworkUri}
              size={136}
              borderRadius={radius.md}
            />
            <Text numberOfLines={1} style={styles.title}>
              {item.title}
            </Text>
            <Text numberOfLines={1} style={styles.meta}>
              {item.artist} • {item.songCount} songs
            </Text>
          </Pressable>
        )}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  list: {
    paddingHorizontal: spacing.base,
    paddingBottom: spacing.xl,
  },
  row: {
    justifyContent: 'space-between',
    marginBottom: spacing.base,
  },
  card: {
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: {
    ...typography.headline,
    fontSize: 14,
    color: colors.primaryText,
    marginTop: spacing.sm,
    alignSelf: 'flex-start',
  },
  meta: {
    ...typography.caption,
    color: colors.secondaryText,
    marginTop: 2,
    alignSelf: 'flex-start',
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
});
