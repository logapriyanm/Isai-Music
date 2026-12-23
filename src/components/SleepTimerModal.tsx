import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Moon, Music, TimerOff, X } from 'lucide-react-native';
import { usePlayerStore } from '../store/usePlayerStore';
import { colors, radius, spacing, typography } from '../theme';

interface SleepTimerModalProps {
  visible: boolean;
  onClose: () => void;
}

const PRESET_MINUTES = [5, 10, 15, 30, 45, 60, 90];

export function formatCountdown(endsAt: number | null, nowMs: number): string {
  if (!endsAt) {
    return '';
  }
  const diffSec = Math.max(0, Math.ceil((endsAt - nowMs) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function SleepTimerModal({
  visible,
  onClose,
}: SleepTimerModalProps): React.JSX.Element {
  const sleepTimerMinutes = usePlayerStore(state => state.sleepTimerMinutes);
  const sleepTimerEndsAt = usePlayerStore(state => state.sleepTimerEndsAt);
  const sleepAfterCurrentTrack = usePlayerStore(
    state => state.sleepAfterCurrentTrack,
  );
  const setSleepTimer = usePlayerStore(state => state.setSleepTimer);
  const setSleepAfterCurrentTrack = usePlayerStore(
    state => state.setSleepAfterCurrentTrack,
  );
  const extendSleepTimer = usePlayerStore(state => state.extendSleepTimer);

  const [nowMs, setNowMs] = useState(Date.now());
  const [customInput, setCustomInput] = useState('');

  useEffect(() => {
    if (!visible || !sleepTimerEndsAt) {
      return;
    }
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [visible, sleepTimerEndsAt]);

  const countdown = formatCountdown(sleepTimerEndsAt, nowMs);
  const isActive = Boolean(sleepTimerEndsAt || sleepAfterCurrentTrack);

  const handleSetCustom = () => {
    const num = Number(customInput.trim());
    if (Number.isFinite(num) && num >= 1) {
      setSleepTimer(Math.min(240, Math.round(num)));
      setCustomInput('');
      onClose();
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}>
      <Pressable onPress={onClose} style={styles.backdrop}>
        <Pressable onPress={() => {}} style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconCircle}>
                <Moon size={18} color={colors.AMOLED_BACKGROUND} />
              </View>
              <View>
                <Text style={styles.title}>Sleep Timer</Text>
                <Text style={styles.subtitle}>
                  {sleepTimerEndsAt
                    ? `Pauses with fade-out in ${countdown}`
                    : sleepAfterCurrentTrack
                      ? 'Stops after current song finishes'
                      : 'Automatically pause playback'}
                </Text>
              </View>
            </View>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={20} color={colors.TEXT_SECONDARY} />
            </Pressable>
          </View>

          {sleepTimerEndsAt ? (
            <View style={styles.countdownCard}>
              <Text style={styles.countdownValue}>{countdown}</Text>
              <View style={styles.adjustRow}>
                <Pressable
                  onPress={() => extendSleepTimer(-5)}
                  style={styles.adjustBtn}>
                  <Text style={styles.adjustText}>-5m</Text>
                </Pressable>
                <Pressable
                  onPress={() => extendSleepTimer(5)}
                  style={styles.adjustBtn}>
                  <Text style={styles.adjustText}>+5m</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          <Text style={styles.sectionLabel}>QUICK PRESETS</Text>
          <View style={styles.presetGrid}>
            {PRESET_MINUTES.map(mins => {
              const active = !sleepAfterCurrentTrack && sleepTimerMinutes === mins;
              return (
                <Pressable
                  key={String(mins)}
                  onPress={() => {
                    setSleepTimer(mins);
                    onClose();
                  }}
                  style={[styles.presetBtn, active && styles.presetBtnActive]}>
                  <Text
                    style={[
                      styles.presetText,
                      active && styles.presetTextActive,
                    ]}>
                    {mins} min
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.customRow}>
            <TextInput
              value={customInput}
              onChangeText={setCustomInput}
              keyboardType="number-pad"
              placeholder="Custom minutes (1–240)"
              placeholderTextColor={colors.TEXT_MUTED}
              style={styles.customInput}
            />
            <Pressable onPress={handleSetCustom} style={styles.setBtn}>
              <Text style={styles.setBtnText}>Set</Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => {
              setSleepAfterCurrentTrack(!sleepAfterCurrentTrack);
              onClose();
            }}
            style={[
              styles.specialRow,
              sleepAfterCurrentTrack && styles.specialRowActive,
            ]}>
            <Music
              size={18}
              color={
                sleepAfterCurrentTrack
                  ? colors.AMOLED_BACKGROUND
                  : colors.PRIMARY_GOLD
              }
            />
            <Text
              style={[
                styles.specialText,
                sleepAfterCurrentTrack && styles.specialTextActive,
              ]}>
              End of current song
            </Text>
          </Pressable>

          {isActive ? (
            <Pressable
              onPress={() => {
                setSleepTimer(null);
                onClose();
              }}
              style={styles.offRow}>
              <TimerOff size={18} color={colors.ERROR} />
              <Text style={styles.offText}>Turn Off Sleep Timer</Text>
            </Pressable>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.SURFACE_PRIMARY,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: colors.BORDER,
    padding: spacing.lg,
    gap: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.PRIMARY_GOLD,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...typography.headline,
    color: colors.TEXT_PRIMARY,
  },
  subtitle: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
    marginTop: 2,
  },
  countdownCard: {
    backgroundColor: colors.SURFACE_SECONDARY,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.PRIMARY_GOLD,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  countdownValue: {
    fontSize: 28,
    fontWeight: '700',
    color: colors.PRIMARY_GOLD,
    letterSpacing: 1,
  },
  adjustRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  adjustBtn: {
    backgroundColor: colors.SURFACE_ELEVATED,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.BORDER,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  adjustText: {
    ...typography.caption,
    color: colors.TEXT_PRIMARY,
    fontWeight: '700',
  },
  sectionLabel: {
    ...typography.overline,
    color: colors.TEXT_SECONDARY,
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  presetBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
  },
  presetBtnActive: {
    backgroundColor: colors.PRIMARY_GOLD,
    borderColor: colors.PRIMARY_GOLD,
  },
  presetText: {
    ...typography.caption,
    color: colors.TEXT_PRIMARY,
    fontWeight: '600',
  },
  presetTextActive: {
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
  customRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  customInput: {
    flex: 1,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.BORDER,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    color: colors.TEXT_PRIMARY,
    ...typography.body,
  },
  setBtn: {
    backgroundColor: colors.PRIMARY_GOLD,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  setBtnText: {
    ...typography.body,
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
  specialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.BORDER,
    paddingVertical: 12,
  },
  specialRowActive: {
    backgroundColor: colors.PRIMARY_GOLD,
    borderColor: colors.PRIMARY_GOLD,
  },
  specialText: {
    ...typography.body,
    color: colors.TEXT_PRIMARY,
    fontWeight: '600',
  },
  specialTextActive: {
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
  offRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: 10,
  },
  offText: {
    ...typography.body,
    color: colors.ERROR,
    fontWeight: '600',
  },
});

