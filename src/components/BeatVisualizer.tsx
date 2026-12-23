import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

interface BeatVisualizerProps {
  isPlaying: boolean;
  color: string;
}

const BAR_CONFIGS = [
  { min: 4, max: 14, dur: 420, delay: 0 },
  { min: 6, max: 22, dur: 360, delay: 60 },
  { min: 5, max: 28, dur: 480, delay: 120 },
  { min: 7, max: 20, dur: 390, delay: 40 },
  { min: 4, max: 30, dur: 450, delay: 90 },
  { min: 6, max: 24, dur: 340, delay: 150 },
  { min: 5, max: 18, dur: 410, delay: 20 },
  { min: 7, max: 29, dur: 470, delay: 110 },
  { min: 4, max: 22, dur: 350, delay: 70 },
  { min: 6, max: 26, dur: 430, delay: 130 },
  { min: 5, max: 19, dur: 380, delay: 50 },
  { min: 4, max: 25, dur: 440, delay: 100 },
  { min: 6, max: 17, dur: 370, delay: 30 },
  { min: 4, max: 12, dur: 400, delay: 80 },
];

function BeatBar({
  min,
  max,
  dur,
  delay,
  isPlaying,
  color,
}: {
  min: number;
  max: number;
  dur: number;
  delay: number;
  isPlaying: boolean;
  color: string;
}): React.JSX.Element {
  const height = useSharedValue(min);

  useEffect(() => {
    if (isPlaying) {
      height.value = withDelay(
        delay,
        withRepeat(
          withTiming(max, { duration: dur, easing: Easing.inOut(Easing.ease) }),
          -1,
          true,
        ),
      );
    } else {
      height.value = withTiming(min, { duration: 220 });
    }
  }, [isPlaying, min, max, dur, delay, height]);

  const animStyle = useAnimatedStyle(() => ({
    height: height.value,
  }));

  return (
    <Animated.View
      style={[
        styles.bar,
        { backgroundColor: color, opacity: isPlaying ? 0.9 : 0.35 },
        animStyle,
      ]}
    />
  );
}

export function BeatVisualizer({
  isPlaying,
  color,
}: BeatVisualizerProps): React.JSX.Element {
  return (
    <View style={styles.row}>
      {BAR_CONFIGS.map((cfg, idx) => (
        <BeatBar
          key={idx}
          min={cfg.min}
          max={cfg.max}
          dur={cfg.dur}
          delay={cfg.delay}
          isPlaying={isPlaying}
          color={color}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 32,
    gap: 5,
    marginBottom: 8,
  },
  bar: {
    width: 3.5,
    borderRadius: 2,
  },
});

