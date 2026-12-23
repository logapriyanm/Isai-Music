import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  AudioLines,
  BarChart3,
  BatteryCharging,
  ChevronRight,
  Clock,
  CopyCheck,
  Download,
  Folder,
  FolderSearch,
  Gauge,
  Headphones,
  Info,
  ListFilter,
  Mic,
  Moon,
  Palette,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  Volume2,
} from 'lucide-react-native';
import {
  exportLibraryBackup,
  importLibraryBackup,
} from '../database/backupService';
import { previewOrApplyTagCleanup } from '../database/libraryCleanupService';
import { runLibraryMetadataEnrichment } from '../database/metadataEnrichmentService';
import { getDatabase } from '../database/client';
import { runMigrations } from '../database/migrations';
import {
  clearSongMetadataInDb,
  getLyricsStatsInDb,
  getMetadataEnrichmentStatsInDb,
} from '../database/songRepository';
import { runBatchLyricsDownload } from '../features/lyrics/lyricsService';
import { testGeminiApiKey } from '../features/voice/geminiVoiceClient';
import {
  exportBackupJson,
  pickBackupJson,
} from '../features/scanner/mediaScannerService';
import { DuplicateSongsModal } from '../components/DuplicateSongsModal';
import { FolderFilterModal } from '../components/FolderFilterModal';
import { ScreenContainer } from '../components/ScreenContainer';
import { ScreenHeader } from '../components/ScreenHeader';
import { SleepTimerModal } from '../components/SleepTimerModal';
import { SongSortOrder, useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useUiStore } from '../store/useUiStore';
import { useVoiceStore } from '../store/useVoiceStore';
import {
  ACCENT_THEME_OPTIONS,
  colors,
  radius,
  spacing,
  typography,
} from '../theme';
import { useAccentTheme } from '../theme/useAccentTheme';
import { RootStackParamList } from '../types/navigation';

type RootNav = NativeStackNavigationProp<RootStackParamList>;

const SORT_OPTIONS: Array<{ label: string; value: SongSortOrder }> = [
  { label: 'Recent', value: 'recent' },
  { label: 'Title', value: 'title' },
  { label: 'Artist', value: 'artist' },
];

const RATE_OPTIONS = [0.75, 1, 1.25, 1.5];
const DURATION_FILTER_OPTIONS = [
  { label: 'Off', value: 0 },
  { label: '15s', value: 15 },
  { label: '30s', value: 30 },
  { label: '60s', value: 60 },
];
const CROSSFADE_OPTIONS = [
  { label: 'Off', value: 0 },
  { label: '3s', value: 3 },
  { label: '5s', value: 5 },
  { label: '8s', value: 8 },
];

const TTS_PITCH_OPTIONS = [
  { label: '0.85x Deep', value: 0.85 },
  { label: '1.0x Normal', value: 1.0 },
  { label: '1.15x Sweet', value: 1.15 },
  { label: '1.3x Bright', value: 1.3 },
];

const TTS_RATE_OPTIONS = [
  { label: '0.85x Slow', value: 0.85 },
  { label: '1.0x Normal', value: 1.0 },
  { label: '1.15x Fast', value: 1.15 },
  { label: '1.3x Quick', value: 1.3 },
];

export function SettingsScreen(): React.JSX.Element {
  const navigation = useNavigation<RootNav>();
  const voiceAssistantEnabled = useVoiceStore(state => state.isEnabled);
  const micPermissionGranted = useVoiceStore(
    state => state.micPermissionGranted,
  );
  const wakeWordRunning = useVoiceStore(
    state => state.wakeWordStatus.isRunning,
  );
  const language = useVoiceStore(state => state.language);
  const setLanguage = useVoiceStore(state => state.setLanguage);
  const setVoiceAssistantEnabled = useVoiceStore(state => state.setEnabled);
  const ttsVoiceName = useVoiceStore(state => state.ttsVoiceName);
  const ttsPitch = useVoiceStore(state => state.ttsPitch);
  const ttsSpeechRate = useVoiceStore(state => state.ttsSpeechRate);
  const userName = useVoiceStore(state => state.userName);
  const setUserName = useVoiceStore(state => state.setUserName);
  const geminiEnabled = useVoiceStore(state => state.geminiEnabled);
  const geminiApiKey = useVoiceStore(state => state.geminiApiKey);
  const setGeminiConfig = useVoiceStore(state => state.setGeminiConfig);
  const availableTtsVoices = useVoiceStore(state => state.availableTtsVoices);
  const loadTtsVoices = useVoiceStore(state => state.loadTtsVoices);
  const setTtsVoice = useVoiceStore(state => state.setTtsVoice);
  const setTtsPitch = useVoiceStore(state => state.setTtsPitch);
  const setTtsSpeechRate = useVoiceStore(state => state.setTtsSpeechRate);
  const previewCurrentTtsVoice = useVoiceStore(
    state => state.previewCurrentTtsVoice,
  );
  const accentTheme = useUiStore(state => state.accentTheme);
  const setAccentTheme = useUiStore(state => state.setAccentTheme);
  const updateDynamicAccentForArtwork = useUiStore(
    state => state.updateDynamicAccentForArtwork,
  );
  const currentArtwork = usePlayerStore(state => state.currentTrack?.artwork);
  const accent = useAccentTheme();

  useEffect(() => {
    void loadTtsVoices();
  }, [loadTtsVoices]);

  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [sleepModalOpen, setSleepModalOpen] = useState(false);
  const [duplicateModalOpen, setDuplicateModalOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [geminiBusy, setGeminiBusy] = useState(false);
  const [draftUserName, setDraftUserName] = useState(userName);
  const [draftGeminiKey, setDraftGeminiKey] = useState(geminiApiKey);

  useEffect(() => {
    setDraftUserName(userName);
  }, [userName]);

  useEffect(() => {
    setDraftGeminiKey(geminiApiKey);
  }, [geminiApiKey]);

  const sleepTimerMinutes = usePlayerStore(state => state.sleepTimerMinutes);
  const sleepAfterCurrentTrack = usePlayerStore(
    state => state.sleepAfterCurrentTrack,
  );

  const isScanning = useLibraryStore(state => state.isScanning);
  const totalSongs = useLibraryStore(state => state.totalSongs);
  const defaultSort = useLibraryStore(state => state.defaultSort);
  const selectedFolders = useLibraryStore(state => state.selectedFolders);
  const minDurationSec = useLibraryStore(state => state.minDurationSec);
  const requestAndScan = useLibraryStore(state => state.requestAndScan);
  const setDefaultSort = useLibraryStore(state => state.setDefaultSort);
  const setFolderFilter = useLibraryStore(state => state.setFolderFilter);
  const initializeLibrary = useLibraryStore(state => state.initializeLibrary);
  const initVoiceAssistant = useVoiceStore(state => state.initVoiceAssistant);

  const handleExportBackup = async () => {
    if (backupBusy) {
      return;
    }
    setBackupBusy(true);
    try {
      const db = getDatabase();
      const payload = await exportLibraryBackup(db);
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const savedPath = await exportBackupJson(
        `isai_backup_${stamp}.json`,
        JSON.stringify(payload, null, 2),
      );
      Alert.alert(
        'Backup Exported',
        `Saved ${payload.favorites.length} favourites, ${payload.playlists.length} playlists, and ${payload.aliases.length} voice nicknames to ${savedPath}.`,
      );
    } catch (err) {
      Alert.alert(
        'Backup Failed',
        err instanceof Error ? err.message : 'Unable to export backup.',
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const [enrichBusy, setEnrichBusy] = useState(false);
  const [enrichStats, setEnrichStats] = useState<{
    totalSongs: number;
    enrichedCount: number;
  }>({ totalSongs: 0, enrichedCount: 0 });
  const enrichStopRef = useRef(false);
  const [lyricsBusy, setLyricsBusy] = useState(false);
  const [lyricsStats, setLyricsStats] = useState<{
    totalSongs: number;
    cachedCount: number;
  }>({ totalSongs: 0, cachedCount: 0 });
  const lyricsStopRef = useRef(false);

  useEffect(() => {
    const db = getDatabase();
    void runMigrations(db)
      .then(async () => {
        const [metaStats, lyrStats] = await Promise.all([
          getMetadataEnrichmentStatsInDb(db),
          getLyricsStatsInDb(db),
        ]);
        setEnrichStats(metaStats);
        setLyricsStats(lyrStats);
      })
      .catch(() => {});
  }, [totalSongs]);

  const handleStartBatchLyrics = async () => {
    if (lyricsBusy) {
      return;
    }
    lyricsStopRef.current = false;
    setLyricsBusy(true);
    try {
      const db = getDatabase();
      await runMigrations(db);
      const res = await runBatchLyricsDownload({
        db,
        shouldStop: () => lyricsStopRef.current,
        onProgress: p => {
          setLyricsStats({
            totalSongs: p.totalSongs,
            cachedCount: p.cachedCount,
          });
        },
      });
      setLyricsStats({
        totalSongs: res.totalSongs,
        cachedCount: res.cachedCount,
      });
      Alert.alert(
        res.stoppedEarly ? 'Lyrics Sync Paused' : 'Lyrics Sync Complete',
        `Cached lyrics for ${res.cachedCount} songs offline (checked ${res.checkedCount} tracks).`,
      );
    } finally {
      setLyricsBusy(false);
    }
  };

  const handleStartEnrichment = async () => {
    if (enrichBusy) {
      return;
    }
    if (!geminiApiKey.trim()) {
      Alert.alert(
        'Gemini API Key Needed',
        'Please save your Gemini API key in Voice Assistant settings first.',
      );
      return;
    }
    enrichStopRef.current = false;
    setEnrichBusy(true);
    try {
      const db = getDatabase();
      await runMigrations(db);
      const res = await runLibraryMetadataEnrichment({
        db,
        apiKey: geminiApiKey,
        shouldStop: () => enrichStopRef.current,
        onProgress: p => {
          setEnrichStats({
            totalSongs: p.totalSongs,
            enrichedCount: p.enrichedCount,
          });
        },
      });
      setEnrichStats({
        totalSongs: res.totalSongs,
        enrichedCount: res.enrichedCount,
      });
      if (res.error) {
        Alert.alert('Metadata Sync Paused', res.error);
      } else if (res.stoppedEarly) {
        Alert.alert(
          'Metadata Sync Paused',
          `Saved ${res.enrichedCount} of ${res.totalSongs} songs. Tap Resume anytime to continue.`,
        );
      } else {
        Alert.alert(
          'Metadata Enriched',
          `All ${res.enrichedCount} songs now have offline actor, movie, director & year details! Try saying "Ajith Kumar movie songs play pannu".`,
        );
      }
    } finally {
      setEnrichBusy(false);
    }
  };

  const handleResetEnrichment = () => {
    if (enrichBusy) {
      return;
    }
    Alert.alert(
      'Reset Enriched Metadata?',
      'This clears cached actor/movie/year details so you can re-fetch them from scratch.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: async () => {
            const db = getDatabase();
            await runMigrations(db);
            await clearSongMetadataInDb(db);
            const stats = await getMetadataEnrichmentStatsInDb(db);
            setEnrichStats(stats);
          },
        },
      ],
    );
  };

  const handleCleanSongTags = async () => {
    if (cleanupBusy) {
      return;
    }
    setCleanupBusy(true);
    try {
      const db = getDatabase();
      const preview = await previewOrApplyTagCleanup(db, false);
      if (preview.affectedCount === 0) {
        Alert.alert(
          'Already Clean',
          'No MassTamilan, bitrate, or copy tags were found in your song titles.',
        );
        return;
      }
      const sampleText = preview.samples
        .slice(0, 3)
        .map(s => `• ${s.before} → ${s.after}`)
        .join('\n');
      Alert.alert(
        'Clean Song Titles & Tags',
        `Found ${preview.affectedCount} songs with extra site/bitrate tags:\n\n${sampleText}`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: `Clean ${preview.affectedCount} Songs`,
            onPress: async () => {
              const applied = await previewOrApplyTagCleanup(db, true);
              await initializeLibrary().catch(() => {});
              Alert.alert(
                'Cleanup Complete',
                `Cleaned ${applied.affectedCount} song titles & tags.`,
              );
            },
          },
        ],
      );
    } catch (err) {
      Alert.alert(
        'Cleanup Failed',
        err instanceof Error ? err.message : 'Unable to clean song tags.',
      );
    } finally {
      setCleanupBusy(false);
    }
  };

  const handleImportBackup = async () => {
    if (backupBusy) {
      return;
    }
    setBackupBusy(true);
    try {
      const rawJson = await pickBackupJson();
      if (!rawJson.trim()) {
        return;
      }
      const db = getDatabase();
      const summary = await importLibraryBackup(db, rawJson);
      await Promise.all([
        initializeLibrary().catch(() => {}),
        initVoiceAssistant().catch(() => {}),
      ]);
      Alert.alert(
        'Backup Restored',
        `Imported ${summary.favoritesAdded} favourites, ${summary.playlistsImported} playlists, and ${summary.aliasesAdded} voice nicknames.`,
      );
    } catch (err) {
      Alert.alert(
        'Restore Failed',
        err instanceof Error ? err.message : 'Unable to restore backup file.',
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const playbackRate = usePlayerStore(state => state.playbackRate);
  const crossfadeSeconds = usePlayerStore(state => state.crossfadeSeconds);
  const autoPlayOnHeadset = usePlayerStore(state => state.autoPlayOnHeadset);
  const setPlaybackRate = usePlayerStore(state => state.setPlaybackRate);
  const setCrossfadeSeconds = usePlayerStore(
    state => state.setCrossfadeSeconds,
  );
  const setAutoPlayOnHeadset = usePlayerStore(
    state => state.setAutoPlayOnHeadset,
  );

  return (
    <ScreenContainer includeBottomInset>
      <ScreenHeader
        title="Settings"
        subtitle="Offline playback & assistant preferences"
        onBack={
          navigation.canGoBack() ? () => navigation.goBack() : undefined
        }
      />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <View style={styles.group}>
          <Text style={styles.groupLabel}>APPEARANCE</Text>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.iconWrap}>
                <Palette size={17} color={accent.primaryAccent} />
              </View>
              <View style={styles.rowMeta}>
                <Text style={styles.rowTitle}>Accent Theme</Text>
                <Text style={styles.rowDesc}>
                  Pure #080808 AMOLED canvas • Custom glow accent
                </Text>
              </View>
            </View>
            <View style={styles.pillRow}>
              {ACCENT_THEME_OPTIONS.map(opt => {
                const active = accentTheme === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => {
                      void setAccentTheme(opt.id).then(() => {
                        if (opt.id === 'dynamic') {
                          void updateDynamicAccentForArtwork(currentArtwork);
                        }
                      });
                    }}
                    style={[
                      styles.pill,
                      styles.themePill,
                      active && {
                        backgroundColor: accent.primaryAccent,
                        borderColor: accent.primaryAccent,
                      },
                    ]}>
                    <View
                      style={[
                        styles.themeSwatch,
                        { backgroundColor: opt.swatch },
                        active && styles.themeSwatchActive,
                      ]}
                    />
                    <Text
                      style={[
                        styles.pillText,
                        active && styles.pillTextActive,
                      ]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>MUSIC & PLAYBACK</Text>
          <Pressable
            onPress={() => {
              void requestAndScan();
            }}
            disabled={isScanning}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.iconWrap}>
              {isScanning ? (
                <ActivityIndicator size="small" color={colors.PRIMARY_GOLD} />
              ) : (
                <FolderSearch size={18} color={colors.PRIMARY_GOLD} />
              )}
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Rescan Music Library</Text>
              <Text style={styles.rowDesc}>
                {isScanning
                  ? 'Scanning device MediaStore...'
                  : `${totalSongs} local tracks indexed in SQLite`}
              </Text>
            </View>
          </Pressable>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <ListFilter size={16} color={colors.PRIMARY_GOLD} />
              <Text style={styles.rowTitle}>Default Song Sorting</Text>
            </View>
            <View style={styles.pillRow}>
              {SORT_OPTIONS.map(opt => {
                const active = defaultSort === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => {
                      void setDefaultSort(opt.value);
                    }}
                    style={[styles.pill, active && styles.pillActive]}>
                    <Text
                      style={[
                        styles.pillText,
                        active && styles.pillTextActive,
                      ]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Pressable
            onPress={() => setFolderModalOpen(true)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.iconWrap}>
              <Folder size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Music Folders</Text>
              <Text style={styles.rowDesc}>
                {selectedFolders.length === 0
                  ? 'All device folders'
                  : `${selectedFolders.length} folder(s) selected`}
              </Text>
            </View>
            <ChevronRight size={18} color={colors.TEXT_SECONDARY} />
          </Pressable>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Clock size={16} color={colors.PRIMARY_GOLD} />
              <Text style={styles.rowTitle}>Ignore Short Clips</Text>
            </View>
            <View style={styles.pillRow}>
              {DURATION_FILTER_OPTIONS.map(opt => {
                const active = minDurationSec === opt.value;
                return (
                  <Pressable
                    key={opt.label}
                    onPress={() => {
                      void setFolderFilter(selectedFolders, opt.value);
                    }}
                    style={[styles.pill, active && styles.pillActive]}>
                    <Text
                      style={[
                        styles.pillText,
                        active && styles.pillTextActive,
                      ]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Pressable
            onPress={() => navigation.navigate('Stats')}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.iconWrap}>
              <BarChart3 size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Listening Statistics</Text>
              <Text style={styles.rowDesc}>
                Listening time, top artists/songs, weekly &amp; monthly reports
              </Text>
            </View>
            <ChevronRight size={18} color={colors.TEXT_SECONDARY} />
          </Pressable>

          <Pressable
            onPress={() => {
              void handleExportBackup();
            }}
            disabled={backupBusy}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.iconWrap}>
              <Download size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Export Backup (JSON)</Text>
              <Text style={styles.rowDesc}>
                Save playlists, favourites &amp; Nancy nicknames to Downloads/Isai
              </Text>
            </View>
            <ChevronRight size={18} color={colors.TEXT_SECONDARY} />
          </Pressable>

          <Pressable
            onPress={() => {
              void handleImportBackup();
            }}
            disabled={backupBusy}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.iconWrap}>
              <Upload size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Restore Backup (JSON)</Text>
              <Text style={styles.rowDesc}>
                Import a saved Isai backup JSON file
              </Text>
            </View>
            <ChevronRight size={18} color={colors.TEXT_SECONDARY} />
          </Pressable>

          <Pressable
            onPress={() => {
              void handleCleanSongTags();
            }}
            disabled={cleanupBusy}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.iconWrap}>
              <Sparkles size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Clean Song Titles &amp; Tags</Text>
              <Text style={styles.rowDesc}>
                Remove - MassTamilan.com, _128kbps &amp; (1) suffixes in 1 tap
              </Text>
            </View>
            {cleanupBusy ? (
              <ActivityIndicator size="small" color={colors.PRIMARY_GOLD} />
            ) : (
              <ChevronRight size={18} color={colors.TEXT_SECONDARY} />
            )}
          </Pressable>

          <Pressable
            onPress={() => setDuplicateModalOpen(true)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.iconWrap}>
              <CopyCheck size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Find Duplicate Songs</Text>
              <Text style={styles.rowDesc}>
                Detect and delete duplicate song copies from your device
              </Text>
            </View>
            <ChevronRight size={18} color={colors.TEXT_SECONDARY} />
          </Pressable>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Sparkles size={16} color={accent.primaryAccent} />
              <Text style={styles.rowTitle}>
                Enrich Song Metadata (Actor / Movie / Year)
              </Text>
            </View>
            <Text style={styles.rowDesc}>
              {enrichStats.enrichedCount} / {enrichStats.totalSongs || totalSongs} songs
              indexed offline for actor &amp; movie voice commands
            </Text>
            <View style={styles.pillRow}>
              <Pressable
                onPress={() => {
                  if (enrichBusy) {
                    enrichStopRef.current = true;
                  } else {
                    void handleStartEnrichment();
                  }
                }}
                style={[
                  styles.pill,
                  {
                    backgroundColor: accent.primaryAccent,
                    borderColor: accent.primaryAccent,
                  },
                ]}>
                <Text style={[styles.pillText, styles.pillTextActive]}>
                  {enrichBusy
                    ? 'Stop Sync'
                    : enrichStats.enrichedCount > 0 &&
                        enrichStats.enrichedCount <
                          (enrichStats.totalSongs || totalSongs)
                      ? 'Resume Sync'
                      : enrichStats.enrichedCount >=
                            (enrichStats.totalSongs || totalSongs) &&
                          (enrichStats.totalSongs || totalSongs) > 0
                        ? 'Up to Date'
                        : 'Fetch Online Details'}
                </Text>
              </Pressable>
              {enrichStats.enrichedCount > 0 && !enrichBusy ? (
                <Pressable
                  onPress={handleResetEnrichment}
                  style={styles.pill}>
                  <Text style={styles.pillText}>Reset</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <AudioLines size={16} color={accent.primaryAccent} />
              <Text style={styles.rowTitle}>
                Download Offline Lyrics (LRCLIB)
              </Text>
            </View>
            <Text style={styles.rowDesc}>
              {lyricsStats.cachedCount} / {lyricsStats.totalSongs || totalSongs} songs
              with cached lyrics offline (100% free, no API key needed)
            </Text>
            <View style={styles.pillRow}>
              <Pressable
                onPress={() => {
                  if (lyricsBusy) {
                    lyricsStopRef.current = true;
                  } else {
                    void handleStartBatchLyrics();
                  }
                }}
                style={[
                  styles.pill,
                  {
                    backgroundColor: accent.primaryAccent,
                    borderColor: accent.primaryAccent,
                  },
                ]}>
                <Text style={[styles.pillText, styles.pillTextActive]}>
                  {lyricsBusy ? 'Stop Lyrics Sync' : 'Download All Lyrics'}
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.row}>
            <View style={styles.iconWrap}>
              <Headphones size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Headset Plug Detection</Text>
              <Text style={styles.rowDesc}>
                Pause on unplug • Auto-play when headset connects
              </Text>
            </View>
            <Switch
              value={autoPlayOnHeadset}
              onValueChange={val => {
                void setAutoPlayOnHeadset(val);
              }}
              trackColor={{
                false: colors.SURFACE_ELEVATED,
                true: colors.PRIMARY_GOLD,
              }}
              thumbColor={colors.TEXT_PRIMARY}
            />
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <AudioLines size={16} color={colors.PRIMARY_GOLD} />
              <Text style={styles.rowTitle}>
                Crossfade {crossfadeSeconds === 0 ? '(Gapless Active)' : ''}
              </Text>
            </View>
            <View style={styles.pillRow}>
              {CROSSFADE_OPTIONS.map(opt => {
                const active = crossfadeSeconds === opt.value;
                return (
                  <Pressable
                    key={opt.label}
                    onPress={() => {
                      void setCrossfadeSeconds(opt.value);
                    }}
                    style={[styles.pill, active && styles.pillActive]}>
                    <Text
                      style={[
                        styles.pillText,
                        active && styles.pillTextActive,
                      ]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Gauge size={16} color={colors.PRIMARY_GOLD} />
              <Text style={styles.rowTitle}>Playback Speed</Text>
            </View>
            <View style={styles.pillRow}>
              {RATE_OPTIONS.map(rate => {
                const active = playbackRate === rate;
                return (
                  <Pressable
                    key={String(rate)}
                    onPress={() => {
                      void setPlaybackRate(rate);
                    }}
                    style={[styles.pill, active && styles.pillActive]}>
                    <Text
                      style={[
                        styles.pillText,
                        active && styles.pillTextActive,
                      ]}>
                      {rate}x
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Pressable
            onPress={() => setSleepModalOpen(true)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.iconWrap}>
              <Moon size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Sleep Timer</Text>
              <Text style={styles.rowDesc}>
                {sleepAfterCurrentTrack
                  ? 'Active • Stops after current song'
                  : sleepTimerMinutes
                    ? `Active • ${sleepTimerMinutes} min timer`
                    : 'Off • Tap to set countdown'}
              </Text>
            </View>
            <ChevronRight size={18} color={colors.TEXT_SECONDARY} />
          </Pressable>
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>VOICE ASSISTANT</Text>
          <View style={styles.row}>
            <View style={styles.iconWrap}>
              <Mic size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Nancy Wake Word</Text>
              <Text style={styles.rowDesc}>
                Mic: {micPermissionGranted ? 'Granted' : 'Not granted'} •{' '}
                {wakeWordRunning ? 'Running' : 'Stopped'} ({language})
              </Text>
            </View>
            <Switch
              value={voiceAssistantEnabled}
              onValueChange={val => {
                void setVoiceAssistantEnabled(val);
              }}
              trackColor={{
                false: colors.SURFACE_ELEVATED,
                true: colors.PRIMARY_GOLD,
              }}
              thumbColor={colors.TEXT_PRIMARY}
            />
          </View>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.iconWrap}>
                <Sparkles size={18} color={colors.PRIMARY_GOLD} />
              </View>
              <View style={styles.rowMeta}>
                <Text style={styles.rowTitle}>Gemini Smart Voice</Text>
                <Text style={styles.rowDesc}>
                  Online AI when connected • Automatic offline fallback
                </Text>
              </View>
              <Switch
                value={geminiEnabled}
                onValueChange={val => {
                  void setGeminiConfig(val, draftGeminiKey);
                }}
                trackColor={{
                  false: colors.SURFACE_ELEVATED,
                  true: colors.PRIMARY_GOLD,
                }}
                thumbColor={colors.TEXT_PRIMARY}
              />
            </View>
            <View style={styles.nameInputRow}>
              <TextInput
                value={draftGeminiKey}
                onChangeText={setDraftGeminiKey}
                placeholder="Paste Gemini API key (AIza...)"
                placeholderTextColor={colors.TEXT_SECONDARY}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.nameInput}
              />
              <Pressable
                disabled={geminiBusy}
                onPress={() => {
                  void (async () => {
                    setGeminiBusy(true);
                    try {
                      await setGeminiConfig(geminiEnabled, draftGeminiKey);
                      if (!draftGeminiKey.trim()) {
                        Alert.alert(
                          'Gemini Key Cleared',
                          'Nancy will use 100% local offline mode.',
                        );
                        return;
                      }
                      const res = await testGeminiApiKey(draftGeminiKey);
                      Alert.alert(
                        res.ok ? 'Gemini Connected' : 'Key Saved (Check Connection)',
                        res.ok
                          ? `${res.model ?? 'Gemini'} is ready when internet is ON, and will auto-fallback offline when net is OFF.`
                          : `Saved key, but test failed (${res.error ?? 'Unknown error'}).`,
                      );
                    } finally {
                      setGeminiBusy(false);
                    }
                  })();
                }}
                style={[styles.pill, styles.pillActive]}>
                <Text style={[styles.pillText, styles.pillTextActive]}>
                  {geminiBusy ? '...' : 'Save'}
                </Text>
              </Pressable>
            </View>
          </View>
          <Pressable
            onPress={() =>
              navigation.navigate('MainTabs', { screen: 'VoiceAssistant' })
            }
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.iconWrap}>
              <Mic size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Nancy Voice Console</Text>
              <Text style={styles.rowDesc}>
                Language, diagnostics, and manual trigger
              </Text>
            </View>
            <ChevronRight size={18} color={colors.TEXT_SECONDARY} />
          </Pressable>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.iconWrap}>
                <Volume2 size={18} color={colors.PRIMARY_GOLD} />
              </View>
              <View style={styles.rowMeta}>
                <Text style={styles.rowTitle}>Nancy Response Voice</Text>
                <Text style={styles.rowDesc}>
                  Tap a voice to select and preview ({availableTtsVoices.length} found)
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  void previewCurrentTtsVoice();
                }}
                style={[styles.pill, styles.pillActive]}>
                <Text style={[styles.pillText, styles.pillTextActive]}>
                  Test
                </Text>
              </Pressable>
            </View>
            <View style={styles.pillRow}>
              <Pressable
                onPress={() => {
                  void setTtsVoice(null);
                }}
                style={[styles.pill, ttsVoiceName === null && styles.pillActive]}>
                <Text
                  style={[
                    styles.pillText,
                    ttsVoiceName === null && styles.pillTextActive,
                  ]}>
                  Default (en-IN)
                </Text>
              </Pressable>
              {availableTtsVoices.map(voice => {
                const active = ttsVoiceName === voice.id;
                return (
                  <Pressable
                    key={voice.id}
                    onPress={() => {
                      void setTtsVoice(voice.id);
                    }}
                    style={[styles.pill, active && styles.pillActive]}>
                    <Text
                      style={[
                        styles.pillText,
                        active && styles.pillTextActive,
                      ]}>
                      {voice.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.iconWrap}>
                <Gauge size={18} color={colors.PRIMARY_GOLD} />
              </View>
              <View style={styles.rowMeta}>
                <Text style={styles.rowTitle}>Nancy Voice Pitch</Text>
                <Text style={styles.rowDesc}>
                  Adjust tone from deep to sweet/bright
                </Text>
              </View>
            </View>
            <View style={styles.pillRow}>
              {TTS_PITCH_OPTIONS.map(opt => {
                const active = Math.abs(ttsPitch - opt.value) < 0.02;
                return (
                  <Pressable
                    key={opt.label}
                    onPress={() => {
                      void setTtsPitch(opt.value);
                    }}
                    style={[styles.pill, active && styles.pillActive]}>
                    <Text
                      style={[
                        styles.pillText,
                        active && styles.pillTextActive,
                      ]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.iconWrap}>
                <Gauge size={18} color={colors.PRIMARY_GOLD} />
              </View>
              <View style={styles.rowMeta}>
                <Text style={styles.rowTitle}>Nancy Voice Speed</Text>
                <Text style={styles.rowDesc}>
                  Adjust how fast Nancy speaks
                </Text>
              </View>
            </View>
            <View style={styles.pillRow}>
              {TTS_RATE_OPTIONS.map(opt => {
                const active = Math.abs(ttsSpeechRate - opt.value) < 0.02;
                return (
                  <Pressable
                    key={opt.label}
                    onPress={() => {
                      void setTtsSpeechRate(opt.value);
                    }}
                    style={[styles.pill, active && styles.pillActive]}>
                    <Text
                      style={[
                        styles.pillText,
                        active && styles.pillTextActive,
                      ]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Mic size={18} color={colors.PRIMARY_GOLD} />
              <View style={styles.rowMeta}>
                <Text style={styles.rowTitle}>Your Name (Nancy calls you)</Text>
                <Text style={styles.rowDesc}>
                  Personalizes Nancy&apos;s voice responses
                </Text>
              </View>
            </View>
            <View style={styles.nameInputRow}>
              <TextInput
                value={draftUserName}
                onChangeText={setDraftUserName}
                placeholder="Enter your name"
                placeholderTextColor={colors.TEXT_MUTED}
                style={styles.nameInput}
              />
              <Pressable
                onPress={() => {
                  void setUserName(draftUserName);
                }}
                style={[styles.pill, styles.pillActive]}>
                <Text style={[styles.pillText, styles.pillTextActive]}>
                  Save
                </Text>
              </Pressable>
            </View>
          </View>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Mic size={18} color={colors.PRIMARY_GOLD} />
              <View style={styles.rowMeta}>
                <Text style={styles.rowTitle}>Speech Recognition Language</Text>
                <Text style={styles.rowDesc}>
                  Switch between English/Tanglish and Tamil
                </Text>
              </View>
            </View>
            <View style={styles.pillRow}>
              {[
                { label: 'English / Tanglish (en-IN)', value: 'en-IN' as const },
                { label: 'Tamil (ta-IN)', value: 'ta-IN' as const },
              ].map(opt => {
                const active = language === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => setLanguage(opt.value)}
                    style={[styles.pill, active && styles.pillActive]}>
                    <Text
                      style={[
                        styles.pillText,
                        active && styles.pillTextActive,
                      ]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={styles.row}>
            <View style={styles.iconWrap}>
              <BatteryCharging size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Battery Usage</Text>
              <Text style={styles.rowDesc}>
                Wake-word runs only as a foreground service when enabled
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>ABOUT & PRIVACY</Text>
          <View style={styles.row}>
            <View style={styles.iconWrap}>
              <ShieldCheck size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>100% Offline Privacy</Text>
              <Text style={styles.rowDesc}>
                Zero audio uploads, zero cloud storage, no accounts
              </Text>
            </View>
          </View>
          <View style={styles.row}>
            <View style={styles.iconWrap}>
              <Smartphone size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Target Hardware</Text>
              <Text style={styles.rowDesc}>
                Realme 11 Pro • Android 15 / Realme UI 6.0
              </Text>
            </View>
          </View>
          <View style={styles.row}>
            <View style={styles.iconWrap}>
              <Info size={18} color={colors.PRIMARY_GOLD} />
            </View>
            <View style={styles.rowMeta}>
              <Text style={styles.rowTitle}>Isai</Text>
              <Text style={styles.rowDesc}>
                Version 1.0.0 • com.logi.music
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
      <FolderFilterModal
        visible={folderModalOpen}
        onClose={() => setFolderModalOpen(false)}
      />
      <SleepTimerModal
        visible={sleepModalOpen}
        onClose={() => setSleepModalOpen(false)}
      />
      <DuplicateSongsModal
        visible={duplicateModalOpen}
        onClose={() => setDuplicateModalOpen(false)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxl + 24,
  },
  group: {
    marginBottom: spacing.lg,
    gap: 8,
  },
  groupLabel: {
    ...typography.overline,
    fontSize: 11,
    letterSpacing: 1.1,
    color: colors.TEXT_SECONDARY,
    marginLeft: 4,
    marginBottom: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.SURFACE_PRIMARY,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.BORDER,
    gap: 12,
  },
  card: {
    backgroundColor: colors.SURFACE_PRIMARY,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.BORDER,
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderWidth: 1,
    borderColor: colors.BORDER,
  },
  pillActive: {
    backgroundColor: colors.PRIMARY_GOLD,
    borderColor: colors.PRIMARY_GOLD,
  },
  pillText: {
    ...typography.caption,
    color: colors.TEXT_PRIMARY,
    fontWeight: '600',
  },
  pillTextActive: {
    color: colors.AMOLED_BACKGROUND,
    fontWeight: '700',
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.primaryAccentMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowMeta: {
    flex: 1,
  },
  rowTitle: {
    ...typography.headline,
    fontSize: 15,
    color: colors.TEXT_PRIMARY,
  },
  rowDesc: {
    ...typography.caption,
    color: colors.TEXT_SECONDARY,
    marginTop: 2,
  },
  pressed: {
    backgroundColor: colors.SURFACE_ELEVATED,
  },
  nameInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  nameInput: {
    flex: 1,
    backgroundColor: colors.SURFACE_SECONDARY,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.BORDER,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    color: colors.TEXT_PRIMARY,
    ...typography.body,
  },
  themePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  themeSwatch: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  themeSwatchActive: {
    borderWidth: 1,
    borderColor: colors.background,
  },
});
