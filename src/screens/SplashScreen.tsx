import React, { useEffect } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { colors, spacing, typography } from '../theme';
import { RootStackParamList } from '../types/navigation';

type Props = NativeStackScreenProps<RootStackParamList, 'Splash'>;

export function SplashScreen({ navigation }: Props): React.JSX.Element {
  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.82);
  const ringScale = useSharedValue(1);

  useEffect(() => {
    opacity.value = withTiming(1, {
      duration: 520,
      easing: Easing.out(Easing.cubic),
    });
    scale.value = withTiming(1, {
      duration: 600,
      easing: Easing.out(Easing.back(1.2)),
    });
    ringScale.value = withRepeat(
      withSequence(
        withTiming(1.06, { duration: 480 }),
        withTiming(1, { duration: 480 }),
      ),
      2,
      true,
    );

    const timer = setTimeout(() => {
      navigation.replace('MainTabs', { screen: 'Home' });
    }, 1150);

    return () => clearTimeout(timer);
  }, [navigation, opacity, ringScale, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value * ringScale.value }],
  }));

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.logoBlock, animatedStyle]}>
        <View style={styles.iconRing}>
          <Image
            source={require('../../assets/isai_logo.png')}
            style={styles.logoImage}
            resizeMode="cover"
          />
        </View>
        <Text style={styles.brand}>ISAI</Text>
        <Text style={styles.tagline}>YOUR MUSIC. YOUR WORLD.</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.AMOLED_BACKGROUND,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoBlock: {
    alignItems: 'center',
  },
  iconRing: {
    width: 108,
    height: 108,
    borderRadius: 28,
    backgroundColor: colors.SURFACE_PRIMARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  logoImage: {
    width: 108,
    height: 108,
  },
  brand: {
    ...typography.hero,
    color: colors.TEXT_PRIMARY,
    letterSpacing: 6,
  },
  tagline: {
    ...typography.overline,
    color: colors.PRIMARY_GOLD,
    marginTop: spacing.sm,
    letterSpacing: 2,
  },
});
