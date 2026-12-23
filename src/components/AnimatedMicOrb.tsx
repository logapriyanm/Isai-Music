import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Mic, MicOff } from 'lucide-react-native';
import { colors } from '../theme';
import { useAccentTheme } from '../theme/useAccentTheme';

interface AnimatedMicOrbProps {
  enabled: boolean;
  listening: boolean;
  onPress: () => void;
}

export function AnimatedMicOrb({
  enabled,
  listening,
  onPress,
}: AnimatedMicOrbProps): React.JSX.Element {
  const pulse = useSharedValue(1);
  const ringOpacity = useSharedValue(0.25);
  const accent = useAccentTheme();

  useEffect(() => {
    if (enabled && listening) {
      pulse.value = withRepeat(
        withTiming(1.35, { duration: 1200, easing: Easing.inOut(Easing.ease) }),
        -1,
        true,
      );
      ringOpacity.value = withRepeat(
        withTiming(0.65, { duration: 1200, easing: Easing.inOut(Easing.ease) }),
        -1,
        true,
      );
    } else {
      pulse.value = withTiming(1, { duration: 250 });
      ringOpacity.value = withTiming(enabled ? 0.25 : 0.08, { duration: 250 });
    }
  }, [enabled, listening, pulse, ringOpacity]);

  const outerRingStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
    opacity: ringOpacity.value,
  }));

  return (
    <View style={styles.container}>
      <Animated.View
        style={[
          styles.outerRing,
          {
            backgroundColor: accent.primaryAccentGlow,
            borderColor: accent.primaryAccent,
          },
          outerRingStyle,
        ]}
      />
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.orb,
          enabled && { borderColor: accent.primaryAccent },
          !enabled && styles.orbDisabled,
          listening && [
            styles.orbListening,
            { backgroundColor: accent.primaryAccent },
          ],
          pressed && styles.orbPressed,
        ]}>
        {enabled ? (
          <Mic size={36} color={colors.primaryText} />
        ) : (
          <MicOff size={36} color={colors.secondaryText} />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 156,
    height: 156,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outerRing: {
    position: 'absolute',
    width: 136,
    height: 136,
    borderRadius: 68,
    backgroundColor: colors.primaryAccentGlow,
    borderWidth: 1,
    borderColor: colors.primaryAccent,
  },
  orb: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.elevatedSurface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.primaryAccent,
  },
  orbListening: {
    backgroundColor: colors.primaryAccent,
  },
  orbDisabled: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  orbPressed: {
    opacity: 0.85,
  },
});

