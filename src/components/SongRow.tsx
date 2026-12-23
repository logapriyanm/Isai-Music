import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  CheckCircle2,
  Circle,
  Heart,
  ListPlus,
  MoreVertical,
  Trash2,
} from 'lucide-react-native';
import { colors, radius, spacing, typography } from '../theme';
import { Song } from '../types/music';
import { formatDuration } from '../utils/formatters';
import { ArtworkTile } from './ArtworkTile';

interface SongRowProps {
  song: Song;
  isActive?: boolean;
  selectionMode?: boolean;
  selected?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  onToggleFavorite?: () => void;
  onAddToPlaylist?: () => void;
  onMore?: () => void;
  onRemove?: () => void;
}

function SongRowInner({
  song,
  isActive = false,
  selectionMode = false,
  selected = false,
  onPress,
  onLongPress,
  onToggleFavorite,
  onAddToPlaylist,
  onMore,
  onRemove,
}: SongRowProps): React.JSX.Element {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.container,
        isActive && styles.activeContainer,
        selected && styles.selectedContainer,
        pressed && styles.pressed,
      ]}>
      {selectionMode ? (
        selected ? (
          <CheckCircle2 size={20} color={colors.PRIMARY_GOLD} />
        ) : (
          <Circle size={20} color={colors.TEXT_MUTED} />
        )
      ) : null}
      <ArtworkTile
        initials={song.artworkInitials}
        backgroundColor={song.artworkColor}
        artworkUri={song.artworkUri}
        size={48}
        borderRadius={radius.sm}
      />
      <View style={styles.meta}>
        <Text
          numberOfLines={1}
          style={[styles.title, isActive && styles.activeTitle]}>
          {song.title}
        </Text>
        <Text numberOfLines={1} style={styles.subtitle}>
          {song.artist} • {song.album}
        </Text>
      </View>
      <Text style={styles.duration}>{formatDuration(song.durationSec)}</Text>
      {!selectionMode && onToggleFavorite ? (
        <Pressable
          onPress={onToggleFavorite}
          hitSlop={10}
          style={styles.actionBtn}>
          <Heart
            size={18}
            color={song.isFavorite ? colors.PRIMARY_GOLD : colors.TEXT_SECONDARY}
            fill={song.isFavorite ? colors.PRIMARY_GOLD : 'transparent'}
          />
        </Pressable>
      ) : null}
      {!selectionMode && onAddToPlaylist ? (
        <Pressable
          onPress={onAddToPlaylist}
          hitSlop={10}
          style={styles.actionBtn}>
          <ListPlus size={18} color={colors.TEXT_SECONDARY} />
        </Pressable>
      ) : null}
      {!selectionMode && onMore ? (
        <Pressable onPress={onMore} hitSlop={10} style={styles.actionBtn}>
          <MoreVertical size={18} color={colors.TEXT_SECONDARY} />
        </Pressable>
      ) : null}
      {!selectionMode && onRemove ? (
        <Pressable onPress={onRemove} hitSlop={10} style={styles.actionBtn}>
          <Trash2 size={17} color={colors.ERROR} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

export const SongRow = memo(
  SongRowInner,
  (prev, next) =>
    prev.song.id === next.song.id &&
    prev.song.title === next.song.title &&
    prev.song.artist === next.song.artist &&
    prev.song.isFavorite === next.song.isFavorite &&
    prev.song.artworkUri === next.song.artworkUri &&
    prev.isActive === next.isActive &&
    prev.selectionMode === next.selectionMode &&
    prev.selected === next.selected,
);

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    gap: spacing.md,
  },
  activeContainer: {
    backgroundColor: colors.SURFACE_PRIMARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
  },
  selectedContainer: {
    backgroundColor: colors.primaryAccentMuted,
  },
  pressed: {
    backgroundColor: colors.SURFACE_ELEVATED,
  },
  meta: {
    flex: 1,
  },
  title: {
    ...typography.headline,
    color: colors.TEXT_PRIMARY,
  },
  activeTitle: {
    color: colors.PRIMARY_GOLD,
  },
  subtitle: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
    marginTop: 2,
  },
  duration: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
  },
  actionBtn: {
    padding: spacing.xs,
  },
});
