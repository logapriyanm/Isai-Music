import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { Pause, Play, SkipForward } from 'lucide-react-native';
import { usePlayerStore } from '../store/usePlayerStore';
import { colors, radius, spacing, typography } from '../theme';
import { useAccentTheme } from '../theme/useAccentTheme';
import { ArtworkTile } from './ArtworkTile';

interface MiniPlayerProps {
  onPress: () => void;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function MiniPlayer({ onPress }: MiniPlayerProps): React.JSX.Element | null {
  const currentTrack = usePlayerStore(state => state.currentTrack);
  const isPlaying = usePlayerStore(state => state.isPlaying);
  const position = usePlayerStore(state => state.position);
  const duration = usePlayerStore(state => state.duration);
  const togglePlayPause = usePlayerStore(state => state.togglePlayPause);
  const skipNext = usePlayerStore(state => state.skipNext);
  const accent = useAccentTheme();

  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  if (!currentTrack) {
    return null;
  }

  const title = currentTrack.title ?? 'Unknown Title';
  const artist = currentTrack.artist ?? 'Unknown Artist';
  const initials = title.slice(0, 2).toUpperCase() || 'IS';
  const artworkUri =
    typeof currentTrack.artwork === 'string' ? currentTrack.artwork : undefined;
  const safeDuration = Math.max(1, duration);
  const progressRatio = Math.min(1, Math.max(0, position / safeDuration));

  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={() => {
        scale.value = withSpring(0.98);
      }}
      onPressOut={() => {
        scale.value = withSpring(1);
      }}
      style={[
        styles.wrapper,
        { borderColor: accent.borderStrong },
        animatedStyle,
      ]}>
      <View style={styles.content}>
        <ArtworkTile
          initials={initials}
          backgroundColor={colors.SURFACE_SECONDARY}
          artworkUri={artworkUri}
          size={42}
          borderRadius={radius.sm}
        />
        <View style={styles.meta}>
          <Text numberOfLines={1} style={styles.title}>
            {title}
          </Text>
          <Text numberOfLines={1} style={styles.artist}>
            {artist}
          </Text>
        </View>
        <Pressable
          onPress={() => {
            void togglePlayPause();
          }}
          hitSlop={8}
          style={styles.controlBtn}>
          {isPlaying ? (
            <Pause size={20} color={colors.primaryText} fill={colors.primaryText} />
          ) : (
            <Play size={20} color={colors.primaryText} fill={colors.primaryText} />
          )}
        </Pressable>
        <Pressable
          onPress={() => {
            void skipNext();
          }}
          hitSlop={8}
          style={styles.controlBtn}>
          <SkipForward size={20} color={colors.primaryText} />
        </Pressable>
      </View>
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
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    backgroundColor: colors.elevatedSurface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.md,
  },
  meta: {
    flex: 1,
  },
  title: {
    ...typography.headline,
    fontSize: 14,
    color: colors.primaryText,
  },
  artist: {
    ...typography.caption,
    color: colors.secondaryText,
  },
  controlBtn: {
    padding: spacing.xs,
  },
  progressTrack: {
    height: 2,
    backgroundColor: colors.border,
  },
  progressFill: {
    height: 2,
    backgroundColor: colors.primaryAccent,
  },
});
