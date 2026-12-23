import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ScreenContainer } from '../components/ScreenContainer';
import { ScreenHeader } from '../components/ScreenHeader';
import { useLibraryStore } from '../store/useLibraryStore';
import { colors, radius, spacing, typography } from '../theme';
import { RootStackParamList } from '../types/navigation';

type Props = NativeStackScreenProps<RootStackParamList, 'Artists'>;

export function ArtistsScreen({ navigation }: Props): React.JSX.Element {
  const artists = useLibraryStore(state => state.artists);

  return (
    <ScreenContainer includeBottomInset>
      <ScreenHeader
        title="Artists"
        subtitle={`${artists.length} local artists`}
        onBack={() => navigation.goBack()}
      />
      <FlatList
        data={artists}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              No artists indexed yet. Scan your local library first.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              navigation.navigate('Songs', { filterArtist: item.name })
            }
            style={({ pressed }) => [
              styles.row,
              pressed && styles.pressed,
            ]}>
            <View
              style={[
                styles.avatar,
                { borderColor: item.accentColor },
              ]}>
              <Text style={[styles.initials, { color: item.accentColor }]}>
                {item.initials}
              </Text>
            </View>
            <View style={styles.meta}>
              <Text style={styles.name}>{item.name}</Text>
              <Text style={styles.counts}>
                {item.albumCount} albums • {item.songCount} songs
              </Text>
            </View>
          </Pressable>
        )}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  list: {
    paddingHorizontal: spacing.base,
    gap: spacing.sm,
    paddingBottom: spacing.xl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.elevatedSurface,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    ...typography.caption,
    fontWeight: '700',
  },
  meta: {
    flex: 1,
  },
  name: {
    ...typography.headline,
    color: colors.primaryText,
  },
  counts: {
    ...typography.caption,
    color: colors.secondaryText,
    marginTop: 2,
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
