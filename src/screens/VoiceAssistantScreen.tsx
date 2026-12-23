import React, { useEffect } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Mic, Square, Volume2 } from 'lucide-react-native';
import { AnimatedMicOrb } from '../components/AnimatedMicOrb';
import { ArtworkTile } from '../components/ArtworkTile';
import { ScreenContainer } from '../components/ScreenContainer';
import { SpeechLanguage } from '../features/voice/speechTypes';
import { useVoiceStore } from '../store/useVoiceStore';
import { colors, radius, spacing, typography } from '../theme';
import { RootStackParamList } from '../types/navigation';

type RootNav = NativeStackNavigationProp<RootStackParamList>;

const LANGUAGE_OPTIONS: Array<{ label: string; code: SpeechLanguage }> = [
  { label: 'English (IN)', code: 'en-IN' },
  { label: 'English (US)', code: 'en-US' },
  { label: 'தமிழ் (IN)', code: 'ta-IN' },
];

export function VoiceAssistantScreen(): React.JSX.Element {
  const navigation = useNavigation<RootNav>();
  const isEnabled = useVoiceStore(state => state.isEnabled);
  const spokenResponseEnabled = useVoiceStore(
    state => state.spokenResponseEnabled,
  );
  const language = useVoiceStore(state => state.language);
  const micPermissionGranted = useVoiceStore(
    state => state.micPermissionGranted,
  );
  const phase = useVoiceStore(state => state.phase);
  const wakeWordStatus = useVoiceStore(state => state.wakeWordStatus);
  const partialTranscript = useVoiceStore(state => state.partialTranscript);
  const recognizedCommand = useVoiceStore(state => state.recognizedCommand);
  const executionResult = useVoiceStore(state => state.executionResult);
  const errorMessage = useVoiceStore(state => state.errorMessage);

  const initVoiceAssistant = useVoiceStore(state => state.initVoiceAssistant);
  const setEnabled = useVoiceStore(state => state.setEnabled);
  const setSpokenResponseEnabled = useVoiceStore(
    state => state.setSpokenResponseEnabled,
  );
  const setLanguage = useVoiceStore(state => state.setLanguage);
  const triggerManualCommand = useVoiceStore(
    state => state.triggerManualCommand,
  );
  const stopAllListening = useVoiceStore(state => state.stopAllListening);
  const selectAmbiguousSong = useVoiceStore(state => state.selectAmbiguousSong);

  useEffect(() => {
    void initVoiceAssistant();
  }, [initVoiceAssistant]);

  const isListening =
    phase === 'wake_word_listening' ||
    phase === 'wake_word_detected' ||
    phase === 'speech_listening';

  const statusText = (() => {
    switch (phase) {
      case 'wake_word_listening':
        return 'Listening for "Hey Nancy" / "Nancy"...';
      case 'wake_word_detected':
        return 'Yes, I\'m listening...';
      case 'speech_listening':
        return 'Listening for command...';
      case 'processing':
        return 'Processing command...';
      case 'error':
        return 'Voice assistant error';
      case 'idle':
      default:
        return isEnabled ? 'Ready' : 'Assistant Disabled';
    }
  })();

  const displayedError = errorMessage ?? wakeWordStatus.lastError;

  return (
    <ScreenContainer>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.overline}>OFFLINE VOICE ASSISTANT</Text>
        <Text style={styles.title}>Nancy</Text>
        <Text style={styles.subtitle}>
          Hey Nancy / Nanc wake word • Offline speech engine
        </Text>

        <View style={styles.orbSection}>
          <AnimatedMicOrb
            enabled={isEnabled || phase === 'speech_listening'}
            listening={isListening}
            onPress={() => {
              void triggerManualCommand();
            }}
          />
          <View
            style={[
              styles.statusPill,
              phase === 'error' ? styles.statusPillOff : styles.statusPillActive,
            ]}>
            <View
              style={[
                styles.dot,
                {
                  backgroundColor:
                    phase === 'error'
                      ? colors.error
                      : isListening
                        ? colors.success
                        : colors.primaryAccent,
                },
              ]}
            />
            <Text style={styles.statusText}>{statusText}</Text>
          </View>

          <View style={styles.actionRow}>
            <Pressable
              onPress={() => {
                void triggerManualCommand();
              }}
              style={styles.manualBtn}>
              <Mic size={16} color={colors.background} />
              <Text style={styles.manualBtnText}>Speak Command</Text>
            </Pressable>

            {isListening || isEnabled ? (
              <Pressable
                onPress={() => {
                  void stopAllListening();
                }}
                style={styles.stopBtn}>
                <Square size={14} color={colors.error} fill={colors.error} />
                <Text style={styles.stopBtnText}>Stop</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {displayedError ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{displayedError}</Text>
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.cardLabel}>RECOGNISED COMMAND</Text>
          <Text style={styles.commandText}>
            {partialTranscript
              ? `${partialTranscript}...`
              : recognizedCommand
                ? `"${recognizedCommand}"`
                : 'Waiting for voice command...'}
          </Text>
          {executionResult ? (
            <Text
              style={[
                styles.resultText,
                executionResult.status === 'executed'
                  ? styles.resultSuccess
                  : styles.resultMuted,
              ]}>
              {executionResult.message}
            </Text>
          ) : null}
          {executionResult?.status === 'executed' &&
          executionResult.matchedSongs?.[0] ? (
            <Pressable
              onPress={() => navigation.navigate('NowPlaying')}
              style={styles.matchedTrackCard}>
              <ArtworkTile
                initials={
                  executionResult.matchedSongs[0].title
                    .slice(0, 2)
                    .toUpperCase() || 'IS'
                }
                backgroundColor={colors.elevatedSurface}
                artworkUri={
                  executionResult.matchedSongs[0].artworkUri || undefined
                }
                size={48}
                borderRadius={radius.sm}
              />
              <View style={styles.matchedTrackMeta}>
                <Text numberOfLines={1} style={styles.candidateTitle}>
                  {executionResult.matchedSongs[0].title}
                </Text>
                <Text numberOfLines={1} style={styles.candidateArtist}>
                  {executionResult.matchedSongs[0].artist} •{' '}
                  {executionResult.matchedSongs[0].album}
                </Text>
              </View>
            </Pressable>
          ) : null}
        </View>

        {executionResult?.status === 'ambiguous' &&
        executionResult.matchedSongs &&
        executionResult.matchedSongs.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardLabel}>CHOOSE A MATCHING SONG</Text>
            {executionResult.matchedSongs.map(song => (
              <Pressable
                key={song.id}
                onPress={() => {
                  void selectAmbiguousSong(song);
                }}
                style={styles.candidateRow}>
                <Text numberOfLines={1} style={styles.candidateTitle}>
                  {song.title}
                </Text>
                <Text numberOfLines={1} style={styles.candidateArtist}>
                  {song.artist}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.cardLabel}>STATUS & DIAGNOSTICS</Text>
          <Text style={styles.diagLine}>
            Microphone Permission:{' '}
            {micPermissionGranted ? 'Granted' : 'Not granted'}
          </Text>
          <Text style={styles.diagLine}>
            Wake-Word Service:{' '}
            {wakeWordStatus.isRunning ? 'Running' : 'Stopped'}
          </Text>
          <Text style={styles.diagLine}>
            Offline Voice Model:{' '}
            {wakeWordStatus.hasKeywordModel ? 'Ready' : 'Missing'}
          </Text>
        </View>

        <View style={styles.controlList}>
          <View style={styles.controlCard}>
            <View style={styles.controlMeta}>
              <Text style={styles.controlTitle}>Enable Wake-Word Service</Text>
              <Text style={styles.controlDesc}>
                Say &quot;Hey Nancy&quot;, &quot;Hey Nanc&quot;, &quot;Nancy&quot;, or &quot;Nanc&quot;
              </Text>
            </View>
            <Switch
              value={isEnabled}
              onValueChange={val => {
                void setEnabled(val);
              }}
              trackColor={{
                false: colors.elevatedSurface,
                true: colors.primaryAccent,
              }}
              thumbColor={colors.primaryText}
            />
          </View>

          <View style={styles.controlCard}>
            <Volume2 size={18} color={colors.primaryAccent} />
            <View style={styles.controlMeta}>
              <Text style={styles.controlTitle}>Spoken Response</Text>
              <Text style={styles.controlDesc}>
                Offline Android TTS confirmation
              </Text>
            </View>
            <Switch
              value={spokenResponseEnabled}
              onValueChange={setSpokenResponseEnabled}
              trackColor={{
                false: colors.elevatedSurface,
                true: colors.primaryAccent,
              }}
              thumbColor={colors.primaryText}
            />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardLabel}>RECOGNITION LANGUAGE</Text>
            <View style={styles.langRow}>
              {LANGUAGE_OPTIONS.map(opt => {
                const active = language === opt.code;
                return (
                  <Pressable
                    key={opt.code}
                    onPress={() => setLanguage(opt.code)}
                    style={[
                      styles.langPill,
                      active && styles.langPillActive,
                    ]}>
                    <Text
                      style={[
                        styles.langText,
                        active && styles.langTextActive,
                      ]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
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
  overline: {
    ...typography.overline,
    color: colors.primaryAccent,
  },
  title: {
    ...typography.hero,
    color: colors.primaryText,
    marginTop: 2,
  },
  subtitle: {
    ...typography.body,
    color: colors.secondaryText,
    marginTop: 2,
  },
  orbSection: {
    alignItems: 'center',
    marginVertical: spacing.xl,
    gap: spacing.base,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  statusPillActive: {
    backgroundColor: colors.surface,
    borderColor: colors.primaryAccentMuted,
  },
  statusPillOff: {
    backgroundColor: colors.errorMuted,
    borderColor: colors.error,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    ...typography.caption,
    color: colors.primaryText,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  manualBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primaryAccent,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
  },
  manualBtnText: {
    ...typography.headline,
    fontSize: 14,
    color: colors.background,
    fontWeight: '700',
  },
  stopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.errorMuted,
    borderColor: colors.error,
    borderWidth: 1,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
  },
  stopBtnText: {
    ...typography.headline,
    fontSize: 14,
    color: colors.error,
  },
  errorCard: {
    backgroundColor: colors.errorMuted,
    borderColor: colors.error,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorText: {
    ...typography.caption,
    color: colors.primaryText,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.base,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  cardLabel: {
    ...typography.overline,
    color: colors.secondaryText,
    marginBottom: spacing.xs,
  },
  commandText: {
    ...typography.title2,
    color: colors.primaryText,
  },
  resultText: {
    ...typography.body,
    marginTop: spacing.xs,
  },
  resultSuccess: {
    color: colors.success,
  },
  resultMuted: {
    color: colors.secondaryText,
  },
  candidateRow: {
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  candidateTitle: {
    ...typography.headline,
    fontSize: 14,
    color: colors.primaryText,
  },
  candidateArtist: {
    ...typography.caption,
    color: colors.secondaryText,
  },
  diagLine: {
    ...typography.body,
    color: colors.primaryText,
  },
  controlList: {
    gap: spacing.sm,
  },
  controlCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.base,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  controlMeta: {
    flex: 1,
  },
  controlTitle: {
    ...typography.headline,
    color: colors.primaryText,
  },
  controlDesc: {
    ...typography.caption,
    color: colors.secondaryText,
    marginTop: 2,
  },
  langRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  langPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.elevatedSurface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  langPillActive: {
    backgroundColor: colors.primaryAccent,
    borderColor: colors.primaryAccent,
  },
  langText: {
    ...typography.caption,
    color: colors.primaryText,
    fontWeight: '600',
  },
  langTextActive: {
    color: colors.background,
  },
  matchedTrackCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.elevatedSurface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  matchedTrackMeta: {
    flex: 1,
  },
});
