import React, { useEffect, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Mic, Play, Sparkles, X } from 'lucide-react-native';
import { useVoiceStore } from '../store/useVoiceStore';
import { colors, radius, spacing, typography } from '../theme';

export function FloatingNancyOverlay(): React.JSX.Element | null {
  const insets = useSafeAreaInsets();
  const phase = useVoiceStore(state => state.phase);
  const partialTranscript = useVoiceStore(state => state.partialTranscript);
  const recognizedCommand = useVoiceStore(state => state.recognizedCommand);
  const executionResult = useVoiceStore(state => state.executionResult);
  const errorMessage = useVoiceStore(state => state.errorMessage);
  const selectAmbiguousSong = useVoiceStore(state => state.selectAmbiguousSong);
  const dismissAndStopVoice = useVoiceStore(state => state.dismissAndStopVoice);
  const clearFeedback = useVoiceStore(state => state.clearFeedback);

  const pan = useRef(new Animated.ValueXY()).current;

  const isListeningOrProcessing =
    phase === 'wake_word_detected' ||
    phase === 'speech_listening' ||
    phase === 'processing';

  const isAmbiguous = executionResult?.status === 'ambiguous';
  const hasFeedback = Boolean(executionResult || errorMessage);
  const isVisible = isListeningOrProcessing || hasFeedback;

  const wasVisibleRef = useRef(false);

  useEffect(() => {
    if (isVisible && !wasVisibleRef.current) {
      pan.setValue({ x: 0, y: 0 });
    }
    wasVisibleRef.current = isVisible;
  }, [isVisible, pan]);

  const opacity = pan.x.interpolate({
    inputRange: [-220, 0, 220],
    outputRange: [0.2, 1, 0.2],
    extrapolate: 'clamp',
  });

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dx) > 4 || Math.abs(gesture.dy) > 4,
        onMoveShouldSetPanResponderCapture: (_evt, gesture) =>
          Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_evt, gesture) => {
          pan.setValue({
            x: gesture.dx,
            y: Math.min(18, gesture.dy),
          });
        },
        onPanResponderRelease: (_evt, gesture) => {
          const swipedUp = gesture.dy < -20 || gesture.vy < -0.35;
          const swipedSide =
            Math.abs(gesture.dx) > 50 || Math.abs(gesture.vx) > 0.45;
          if (swipedUp || swipedSide) {
            Animated.timing(pan, {
              toValue: {
                x: swipedSide ? (gesture.dx >= 0 ? 360 : -360) : gesture.dx,
                y: swipedUp ? -160 : gesture.dy,
              },
              duration: 150,
              useNativeDriver: true,
            }).start(() => {
              pan.setValue({ x: 0, y: 0 });
              void dismissAndStopVoice();
            });
          } else {
            Animated.spring(pan, {
              toValue: { x: 0, y: 0 },
              tension: 120,
              friction: 10,
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(pan, {
            toValue: { x: 0, y: 0 },
            tension: 120,
            friction: 10,
            useNativeDriver: true,
          }).start();
        },
      }),
    [pan, dismissAndStopVoice],
  );

  useEffect(() => {
    if (isListeningOrProcessing || isAmbiguous || !hasFeedback) {
      return;
    }
    const timer = setTimeout(() => {
      clearFeedback();
    }, 4000);
    return () => clearTimeout(timer);
  }, [isListeningOrProcessing, isAmbiguous, hasFeedback, clearFeedback]);

  if (!isListeningOrProcessing && !hasFeedback) {
    return null;
  }

  let title = 'Nancy';
  let subtitle = '';

  if (phase === 'wake_word_detected') {
    title = 'Nancy is ready...';
    subtitle = 'Speak your command';
  } else if (phase === 'speech_listening') {
    title = 'Nancy is listening...';
    subtitle = partialTranscript || 'Say a song, movie, artist, or command';
  } else if (phase === 'processing') {
    title = 'Thinking...';
    subtitle = recognizedCommand || executionResult?.message || '';
  } else if (errorMessage) {
    title = 'Nancy';
    subtitle = errorMessage;
  } else if (executionResult) {
    title =
      executionResult.status === 'executed'
        ? 'Nancy'
        : executionResult.status === 'ambiguous'
          ? 'Which one should I play?'
          : 'Nancy';
    subtitle = executionResult.message;
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.container, { top: Math.max(insets.top + 8, 16) }]}>
      <Animated.View
        {...panResponder.panHandlers}
        style={[
          styles.card,
          {
            opacity,
            transform: [{ translateX: pan.x }, { translateY: pan.y }],
          },
        ]}>
        <View style={styles.headerRow}>
          <View style={styles.iconBadge}>
            {phase === 'processing' ? (
              <ActivityIndicator size="small" color={colors.AMOLED_BACKGROUND} />
            ) : isListeningOrProcessing ? (
              <Mic size={16} color={colors.AMOLED_BACKGROUND} />
            ) : (
              <Sparkles size={16} color={colors.AMOLED_BACKGROUND} />
            )}
          </View>
          <View style={styles.textWrap}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={styles.subtitle} numberOfLines={2}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          <Pressable
            onPress={() => {
              void dismissAndStopVoice();
            }}
            hitSlop={10}
            style={styles.closeBtn}>
            <X size={16} color={colors.TEXT_SECONDARY} />
          </Pressable>
        </View>

        {isAmbiguous && executionResult?.matchedSongs?.length ? (
          <View style={styles.optionsList}>
            {executionResult.matchedSongs.slice(0, 3).map((song, idx) => (
              <Pressable
                key={String(song.id)}
                onPress={() => {
                  void selectAmbiguousSong(song);
                }}
                style={({ pressed }) => [
                  styles.optionRow,
                  pressed && styles.optionPressed,
                ]}>
                <Text style={styles.optionNum}>{idx + 1}.</Text>
                <View style={styles.optionMeta}>
                  <Text style={styles.optionTitle} numberOfLines={1}>
                    {song.title}
                  </Text>
                  <Text style={styles.optionArtist} numberOfLines={1}>
                    {song.artist}
                  </Text>
                </View>
                <Play size={14} color={colors.PRIMARY_GOLD} />
              </Pressable>
            ))}
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: spacing.base,
    right: spacing.base,
    zIndex: 999,
  },
  card: {
    backgroundColor: colors.SURFACE_ELEVATED,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.PRIMARY_GOLD,
    padding: spacing.md,
    gap: spacing.sm,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.55,
    shadowRadius: 12,
    elevation: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.PRIMARY_GOLD,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
  },
  title: {
    ...typography.headline,
    fontSize: 14,
    color: colors.PRIMARY_GOLD,
  },
  subtitle: {
    ...typography.caption,
    color: colors.TEXT_PRIMARY,
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  optionsList: {
    gap: 6,
    marginTop: 2,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.SURFACE_PRIMARY,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.BORDER,
    gap: spacing.sm,
  },
  optionPressed: {
    backgroundColor: colors.SURFACE_SECONDARY,
  },
  optionNum: {
    ...typography.caption,
    color: colors.PRIMARY_GOLD,
    fontWeight: '700',
    width: 18,
  },
  optionMeta: {
    flex: 1,
  },
  optionTitle: {
    ...typography.caption,
    color: colors.TEXT_PRIMARY,
    fontWeight: '600',
  },
  optionArtist: {
    ...typography.caption,
    fontSize: 11,
    color: colors.TEXT_SECONDARY,
  },
});

