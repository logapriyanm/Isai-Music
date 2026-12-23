import {
  DeviceEventEmitter,
  EmitterSubscription,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import { create } from 'zustand';
import { getDatabase } from '../database/client';
import { runMigrations } from '../database/migrations';
import {
  DbSongRow,
  getMostPlayedSongs,
  getPlaylists,
  getSettingInDb,
  getSongMetadataByIdInDb,
  getSongPlayCountInDb,
} from '../database/songRepository';
import { executeVoiceCommand } from '../features/voice/commandExecutor';
import {
  addSongAlias,
  addSongToNamedPlaylist,
  createNamedPlaylist,
  getAssistantPreference,
  removeSongFromNamedPlaylist,
  setAssistantPreference,
} from '../features/voice/commandMatcher';
import { ConversationContext } from '../features/voice/conversationContext';
import {
  CurrentTrackRichContext,
  resolveVoiceWithGemini,
  runNativeGeminiLiveTurn,
  stopGeminiLiveTurn,
  TopPlayedTrackContext,
} from '../features/voice/geminiVoiceClient';
import { RecognitionManager } from '../features/voice/recognitionManager';
import { SpeechLanguage } from '../features/voice/speechTypes';
import {
  getAvailableTtsVoices,
  previewTtsVoice,
  setTtsVoiceConfig,
  speakFeedback,
  stopSpeaking,
  TtsVoiceOption,
} from '../features/voice/ttsService';
import {
  CommandExecutionResult,
  ParsedCommand,
  VoiceIntent,
} from '../features/voice/voiceTypes';
import {
  getWakeWordStatus,
  isVoiceNetworkAvailable,
  pauseWakeWordListening,
  requestMicrophonePermission,
  resumeWakeWordListening,
  setWidgetVoiceActive,
  startWakeWordListening,
  stopWakeWordListening,
  subscribeWakeWordEvents,
  WakeWordStatus,
} from '../features/voice/wakeWordService';
import * as audioService from '../services/audioService';
import { useLibraryStore } from './useLibraryStore';
import { usePlayerStore } from './usePlayerStore';

export type AssistantPhase =
  | 'idle'
  | 'wake_word_listening'
  | 'wake_word_detected'
  | 'speech_listening'
  | 'processing'
  | 'error';

interface VoiceState {
  isEnabled: boolean;
  spokenResponseEnabled: boolean;
  language: SpeechLanguage;
  micPermissionGranted: boolean;
  phase: AssistantPhase;
  wakeWordStatus: WakeWordStatus;
  partialTranscript: string;
  recognizedCommand: string;
  executionResult: CommandExecutionResult | null;
  errorMessage: string | null;
  ttsVoiceName: string | null;
  ttsPitch: number;
  ttsSpeechRate: number;
  userName: string;
  geminiEnabled: boolean;
  geminiApiKey: string;
  availableTtsVoices: TtsVoiceOption[];
  initVoiceAssistant: () => Promise<void>;
  loadTtsVoices: () => Promise<void>;
  setTtsVoice: (voiceName: string | null) => Promise<void>;
  setTtsPitch: (pitch: number) => Promise<void>;
  setTtsSpeechRate: (rate: number) => Promise<void>;
  setUserName: (name: string) => Promise<void>;
  setGeminiConfig: (enabled: boolean, apiKey: string) => Promise<void>;
  previewCurrentTtsVoice: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
  setSpokenResponseEnabled: (enabled: boolean) => void;
  setLanguage: (language: SpeechLanguage) => void;
  triggerManualCommand: () => Promise<void>;
  stopAllListening: () => Promise<void>;
  selectAmbiguousSong: (song: DbSongRow) => Promise<void>;
  dismissAndStopVoice: () => Promise<void>;
  clearFeedback: () => void;
}

const recognitionManager = new RecognitionManager();
let wakeWordUnsubscribe: (() => void) | null = null;
let externalCommandSub: EmitterSubscription | null = null;
let conversationContext: ConversationContext | null = null;
let isCommandCaptureActive = false;

const MAX_FOLLOW_UP_TURNS = 2;

async function buildRichVoiceContext(
  track: { id?: unknown; title?: string; artist?: string; album?: string } | null | undefined,
): Promise<{
  currentTrack: CurrentTrackRichContext | null;
  topPlayedSong: TopPlayedTrackContext | null;
}> {
  let currentTrack: CurrentTrackRichContext | null = track
    ? {
        title: track.title ?? '',
        artist: track.artist ?? '',
        album: track.album ?? '',
      }
    : null;
  let topPlayedSong: TopPlayedTrackContext | null = null;
  try {
    const db = getDatabase();
    await runMigrations(db);
    const trackId = Number(track?.id);
    if (currentTrack && Number.isFinite(trackId) && trackId > 0) {
      const [meta, playCount] = await Promise.all([
        getSongMetadataByIdInDb(db, trackId),
        getSongPlayCountInDb(db, trackId),
      ]);
      currentTrack = {
        ...currentTrack,
        ...(meta?.actor ? { actor: meta.actor } : {}),
        ...(meta?.movie ? { movie: meta.movie } : {}),
        ...(meta?.musicDirector ? { musicDirector: meta.musicDirector } : {}),
        ...(meta?.releaseYear ? { releaseYear: meta.releaseYear } : {}),
        ...(meta?.moodTags ? { moodTags: meta.moodTags } : {}),
        playCount,
      };
    }
    const mostPlayed = await getMostPlayedSongs(db, 1);
    const top = mostPlayed[0];
    if (top) {
      const topCount = await getSongPlayCountInDb(db, top.id);
      topPlayedSong = {
        title: top.title,
        artist: top.artist,
        playCount: topCount,
      };
    }
  } catch {
    // fallback to basic track context
  }
  return { currentTrack, topPlayedSong };
}

function getUpcomingQueueContext(): Array<{ title: string; artist: string }> {
  const ps = usePlayerStore.getState();
  const curId = ps.currentTrack?.id ? String(ps.currentTrack.id) : '';
  const curIdx = curId
    ? ps.queue.findIndex(t => String(t.id) === curId)
    : -1;
  const upcoming = curIdx >= 0 ? ps.queue.slice(curIdx + 1) : ps.queue;
  return upcoming.slice(0, 6).map(t => ({
    title: t.title ?? 'Unknown Title',
    artist: t.artist ?? 'Unknown Artist',
  }));
}

const PLAYBACK_ALTERING_INTENTS = new Set<VoiceIntent>([
  'PAUSE',
  'STOP',
  'RESUME',
  'PLAY_SONG',
  'PLAY_ARTIST',
  'PLAY_ACTOR',
  'PLAY_DECADE',
  'PLAY_FILTERED',
  'VOICE_ROUTINE',
  'PLAY_ALBUM',
  'PLAY_PLAYLIST',
  'PLAY_FAVORITES',
  'PLAY_RECENTLY_ADDED',
  'PLAY_BY_MOOD',
  'PLAY_SIMILAR',
  'RESUME_AZ',
  'NEXT',
  'PREVIOUS',
  'REPLAY',
]);

async function resumePreviousPlaybackIfNeeded(wasPlayingBeforeVoice: boolean): Promise<void> {
  if (!wasPlayingBeforeVoice) {
    return;
  }
  const player = usePlayerStore.getState();
  if (!player.isPlaying) {
    await player.togglePlayPause().catch(() => {});
  }
}

export function personalizeSpokenFeedback(
  feedback: string,
  userName: string,
): string {
  const cleanFeedback = feedback.trim();
  const cleanName = userName.trim();
  if (!cleanFeedback || !cleanName) {
    return cleanFeedback;
  }
  if (cleanFeedback.toLowerCase().includes(cleanName.toLowerCase())) {
    return cleanFeedback;
  }
  if (/^(sorry|okay|cancelled|i found)/i.test(cleanFeedback)) {
    return `${cleanName}, ${cleanFeedback.charAt(0).toLowerCase()}${cleanFeedback.slice(1)}`;
  }
  if (cleanFeedback.endsWith('.') || cleanFeedback.endsWith('?') || cleanFeedback.endsWith('!')) {
    const punct = cleanFeedback.slice(-1);
    return `${cleanFeedback.slice(0, -1)}, ${cleanName}${punct}`;
  }
  return `${cleanFeedback}, ${cleanName}.`;
}

async function checkMicPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }
  return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
}

export const useVoiceStore = create<VoiceState>((set, get) => {
  const runCommandCapture = async (
    resumeWakeWordAfter: boolean,
    options?: {
      followUpDepth?: number;
      wasPlayingBeforeVoice?: boolean;
      autoFollowUp?: boolean;
      externalCommand?: string;
    },
  ) => {
    const externalCmd = options?.externalCommand?.trim();
    const followUpDepth = options?.followUpDepth ?? 0;
    const isInitialTurn = followUpDepth === 0;
    const isAutoFollowUp = Boolean(options?.autoFollowUp);
    if (isInitialTurn && isCommandCaptureActive) {
      return;
    }
    if (isInitialTurn) {
      isCommandCaptureActive = true;
      setWidgetVoiceActive(true);
    }
    const releaseCaptureLock = () => {
      isCommandCaptureActive = false;
      setWidgetVoiceActive(false);
    };
    const wasPlayingBeforeVoice = isInitialTurn && !externalCmd
      ? usePlayerStore.getState().isPlaying
      : (options?.wasPlayingBeforeVoice ?? false);

    if (!externalCmd) {
      const hasMic = await requestMicrophonePermission();
      set({ micPermissionGranted: hasMic });
      if (!hasMic) {
        releaseCaptureLock();
        set({
          phase: 'error',
          errorMessage: 'Microphone permission (RECORD_AUDIO) is required.',
        });
        return;
      }

      const hasNetwork = await isVoiceNetworkAvailable();
      if (!hasNetwork) {
        releaseCaptureLock();
        set({
          phase: 'error',
          errorMessage: 'Internet is off. Nancy works only online with Gemini.',
        });
        return;
      }

      if (!get().geminiApiKey.trim()) {
        releaseCaptureLock();
        set({
          phase: 'error',
          errorMessage: 'Gemini API key is required in Settings.',
        });
        return;
      }
    }

    let micHandoffDelayMs = 0;
    if (!externalCmd && isInitialTurn && wasPlayingBeforeVoice) {
      await usePlayerStore.getState().togglePlayPause().catch(() => {});
      // Let speaker audio tail completely drain before opening command mic.
      micHandoffDelayMs = 360;
    }

    if (!externalCmd && (get().wakeWordStatus.isRunning || resumeWakeWordAfter)) {
      if (resumeWakeWordAfter) {
        await pauseWakeWordListening().catch(() => {});
      } else {
        await stopWakeWordListening();
      }
      // Minimal native handoff delay after Vosk stops so immediate speech is captured cleanly.
      micHandoffDelayMs = Math.max(micHandoffDelayMs, 150);
    }

    if (!externalCmd) {
      set({
        phase: 'speech_listening',
        partialTranscript: '',
        errorMessage: null,
      });
    }

    const processTranscript = async (
      transcript: string,
      overrideParsed?: ParsedCommand,
      skipTts = false,
      overrideActions?: ParsedCommand[],
    ) => {
      set({
        recognizedCommand: transcript,
        partialTranscript: '',
        phase: 'processing',
      });

      try {
        const db = getDatabase();
        await runMigrations(db);
        const playerState = usePlayerStore.getState();

        let actionsToRun =
          overrideActions && overrideActions.length > 0
            ? overrideActions
            : [overrideParsed];

        if (
          !overrideParsed &&
          (!overrideActions || overrideActions.length === 0) &&
          get().geminiEnabled &&
          get().geminiApiKey.trim()
        ) {
          const libState = useLibraryStore.getState();
          const playerSnapshot = usePlayerStore.getState();
          const track = playerSnapshot.currentTrack;
          let sleepTimerText: string | null = null;
          if (playerSnapshot.sleepAfterCurrentTrack) {
            sleepTimerText = 'stop after current song';
          } else if (playerSnapshot.sleepTimerEndsAt) {
            const minsLeft = Math.max(
              1,
              Math.ceil((playerSnapshot.sleepTimerEndsAt - Date.now()) / 60000),
            );
            sleepTimerText = `${minsLeft} minute(s) remaining`;
          }
          const richCtx = await buildRichVoiceContext(track);
          const onlineResolved = await resolveVoiceWithGemini({
            apiKey: get().geminiApiKey,
            transcript,
            playlistNames: libState.playlists.map(p => p.name),
            playlists: libState.playlists.map(p => ({
              name: p.name,
              count: p.songCount,
            })),
            currentTrack: richCtx.currentTrack,
            topPlayedSong: richCtx.topPlayedSong,
            upcomingQueue: getUpcomingQueueContext(),
            sleepTimerText,
          });
          if (onlineResolved) {
            if (onlineResolved.actions.length > 0) {
              actionsToRun = onlineResolved.actions;
            } else if (onlineResolved.spokenAnswer) {
              set({
                phase:
                  get().isEnabled && resumeWakeWordAfter
                    ? 'wake_word_listening'
                    : 'idle',
                errorMessage: null,
              });
              if (get().spokenResponseEnabled) {
                await speakFeedback(
                  personalizeSpokenFeedback(
                    onlineResolved.spokenAnswer,
                    get().userName,
                  ),
                );
              }
              await resumePreviousPlaybackIfNeeded(wasPlayingBeforeVoice);
              if (resumeWakeWordAfter && get().isEnabled) {
                await resumeWakeWordListening().catch(() => {});
                const latest = await getWakeWordStatus();
                set({ wakeWordStatus: latest });
              }
              releaseCaptureLock();
              return;
            }
          }
        }

        const buildExecutorDeps = (
          parsedOverride?: ParsedCommand,
        ): Parameters<typeof executeVoiceCommand>[1] => ({
          db,
          context: conversationContext,
          overrideParsed: parsedOverride,
          player: {
              playSong: playerState.playSong,
              resumeAzBookmark: playerState.resumeAzBookmark,
              playInterruptingSong: playerState.playInterruptingSong,
              hasActiveQueue: () =>
                usePlayerStore.getState().queue.length > 0 &&
                Boolean(usePlayerStore.getState().currentTrack),
              pause: async () => {
                if (usePlayerStore.getState().isPlaying) {
                  await playerState.togglePlayPause();
                }
              },
              resume: async () => {
                if (!usePlayerStore.getState().isPlaying) {
                  await playerState.togglePlayPause();
                }
              },
              next: playerState.skipNext,
              previous: playerState.skipPrevious,
              stop: async () => {
                if (usePlayerStore.getState().isPlaying) {
                  await playerState.togglePlayPause();
                }
              },
              toggleShuffle: playerState.toggleShuffle,
              setShuffleEnabled: playerState.setShuffleEnabled,
              cycleRepeat: playerState.cycleRepeatMode,
              replay: async () => {
                await playerState.seekTo(0);
                if (!usePlayerStore.getState().isPlaying) {
                  await playerState.togglePlayPause();
                }
              },
              setRepeatMode: async mode => {
                await audioService.setRepeatMode(mode);
                usePlayerStore.setState({ repeatMode: mode });
              },
              setSleepTimer: playerState.setSleepTimer,
              setSleepAfterCurrentTrack: playerState.setSleepAfterCurrentTrack,
              playNext: playerState.playNextInQueue,
              playNextBatch: playerState.playNextBatch,
              addToQueue: playerState.addToQueue,
              clearQueue: playerState.clearQueue,
              getUpcomingQueue: () => getUpcomingQueueContext(),
              removeFromQueueByQuery: async query => {
                const ps = usePlayerStore.getState();
                const cleanQ = query?.trim().toLowerCase() ?? '';
                let targetIdx = -1;
                if (cleanQ) {
                  targetIdx = ps.queue.findIndex(t =>
                    (t.title ?? '').toLowerCase().includes(cleanQ),
                  );
                } else if (ps.currentTrack?.id) {
                  targetIdx = ps.queue.findIndex(
                    t => String(t.id) === String(ps.currentTrack?.id),
                  );
                }
                if (targetIdx < 0) {
                  return null;
                }
                const target = ps.queue[targetIdx];
                await ps.removeFromQueue(targetIdx);
                return { title: target?.title ?? 'Song' };
              },
              seekBy: async deltaSeconds => {
                const ps = usePlayerStore.getState();
                const nextPos = Math.max(
                  0,
                  Math.min(
                    ps.duration > 0 ? ps.duration : Number.MAX_SAFE_INTEGER,
                    ps.position + deltaSeconds,
                  ),
                );
                await ps.seekTo(nextPos);
                return nextPos;
              },
              seekTo: async seconds => {
                const ps = usePlayerStore.getState();
                const clamped = Math.max(0, seconds);
                await ps.seekTo(clamped);
                return clamped;
              },
              setPlaybackRate: async rate => {
                const clamped = Math.min(2.0, Math.max(0.5, rate));
                await usePlayerStore.getState().setPlaybackRate(clamped);
                return clamped;
              },
              setVolumePercent: async percent => {
                const mod = NativeModules.HeadsetModule as
                  | { setMediaVolume?: (p: number) => Promise<number> }
                  | undefined;
                if (mod?.setMediaVolume) {
                  return mod.setMediaVolume(percent);
                }
                return percent;
              },
              adjustVolume: async direction => {
                const mod = NativeModules.HeadsetModule as
                  | { adjustMediaVolume?: (d: number) => Promise<number> }
                  | undefined;
                if (mod?.adjustMediaVolume) {
                  return mod.adjustMediaVolume(direction);
                }
                return -1;
              },
              setCurrentFavorite: async favorite => {
                const track = usePlayerStore.getState().currentTrack;
                if (!track?.id) {
                  return null;
                }
                const lib = useLibraryStore.getState();
                const song = lib.songs.find(s => s.id === String(track.id));
                if (!song || Boolean(song.isFavorite) !== favorite) {
                  await lib.toggleFavorite(String(track.id));
                }
                return { title: track.title ?? 'Current song' };
              },
              addCurrentToPlaylist: async playlistName => {
                const track = usePlayerStore.getState().currentTrack;
                if (!track?.id) {
                  return null;
                }
                const added = await addSongToNamedPlaylist(
                  db,
                  Number(track.id),
                  playlistName,
                );
                if (!added) {
                  return null;
                }
                try {
                  const playlists = await getPlaylists(db);
                  useLibraryStore.setState({ playlists });
                } catch {
                }
                return {
                  songTitle: track.title ?? 'Current song',
                  playlistName: added.playlistName,
                  created: added.created,
                };
              },
              removeCurrentFromPlaylist: async playlistName => {
                const track = usePlayerStore.getState().currentTrack;
                if (!track?.id) {
                  return null;
                }
                const removed = await removeSongFromNamedPlaylist(
                  db,
                  Number(track.id),
                  playlistName,
                );
                if (!removed) {
                  return null;
                }
                try {
                  const playlists = await getPlaylists(db);
                  useLibraryStore.setState({ playlists });
                } catch {
                }
                return {
                  songTitle: track.title ?? 'Current song',
                  playlistName: removed.playlistName,
                  removed: removed.removed,
                };
              },
              createPlaylist: async playlistName => {
                const res = await createNamedPlaylist(db, playlistName);
                if (!res) {
                  return null;
                }
                try {
                  const playlists = await getPlaylists(db);
                  useLibraryStore.setState({ playlists });
                } catch {
                }
                return {
                  playlistName: res.playlistName,
                  created: res.created,
                };
              },
              setCurrentSongAlias: async alias => {
                const track = usePlayerStore.getState().currentTrack;
                if (!track?.id) {
                  return null;
                }
                await addSongAlias(db, Number(track.id), alias);
                return {
                  songTitle: track.title ?? 'Current song',
                  alias: alias.trim(),
                };
              },
              getCurrentTrackInfo: () => {
                const track = usePlayerStore.getState().currentTrack;
                if (!track) {
                  return null;
                }
                return {
                  title: track.title ?? 'Unknown Title',
                  artist: track.artist ?? 'Unknown Artist',
                };
              },
              getCurrentTrackId: () => {
                const id = Number(usePlayerStore.getState().currentTrack?.id);
                return Number.isFinite(id) && id > 0 ? id : null;
              },
            },
          });

        let execResult = await executeVoiceCommand(
          actionsToRun[0]?.rawText || transcript,
          buildExecutorDeps(actionsToRun[0]),
        );
        let anyPlaybackAltering =
          execResult.status === 'executed' &&
          PLAYBACK_ALTERING_INTENTS.has(execResult.intent);
        let anySkipCommand =
          execResult.status === 'executed' &&
          (execResult.intent === 'NEXT' || execResult.intent === 'PREVIOUS');

        if (actionsToRun.length > 1) {
          const messages = [execResult.message].filter(Boolean);
          const feedbacks = [execResult.spokenFeedback].filter(Boolean);
          for (let idx = 1; idx < actionsToRun.length; idx++) {
            const nextAction = actionsToRun[idx];
            if (!nextAction) {
              continue;
            }
            const nextRes = await executeVoiceCommand(
              nextAction.rawText || transcript,
              buildExecutorDeps(nextAction),
            );
            if (nextRes.message) {
              messages.push(nextRes.message);
            }
            if (nextRes.spokenFeedback) {
              feedbacks.push(nextRes.spokenFeedback);
            }
            if (
              nextRes.status === 'executed' &&
              PLAYBACK_ALTERING_INTENTS.has(nextRes.intent)
            ) {
              anyPlaybackAltering = true;
            }
            if (
              nextRes.status === 'executed' &&
              (nextRes.intent === 'NEXT' || nextRes.intent === 'PREVIOUS')
            ) {
              anySkipCommand = true;
            }
            execResult = {
              ...nextRes,
              message: messages.join(' • '),
              spokenFeedback: feedbacks.join(' '),
            };
          }
        }

          const topMatch = execResult.matchedSongs?.[0];
          if (execResult.status === 'executed') {
            conversationContext = {
              lastArtist:
                topMatch?.artist ?? conversationContext?.lastArtist,
              lastAlbum: topMatch?.album ?? conversationContext?.lastAlbum,
              lastSong: topMatch ?? conversationContext?.lastSong,
              lastIntent: execResult.intent,
              pendingDisambiguation: null,
              pendingAction: null,
              updatedAt: Date.now(),
            };
          } else if (
            execResult.needsFollowUp &&
            execResult.followUpReason === 'disambiguation' &&
            execResult.matchedSongs?.length
          ) {
            conversationContext = {
              ...(conversationContext ?? { updatedAt: Date.now() }),
              pendingDisambiguation: {
                candidates: execResult.matchedSongs,
                query: transcript,
                createdAt: Date.now(),
              },
              pendingAction: null,
              updatedAt: Date.now(),
            };
          } else if (
            execResult.needsFollowUp &&
            execResult.intent === 'ADD_TO_PLAYLIST'
          ) {
            conversationContext = {
              ...(conversationContext ?? { updatedAt: Date.now() }),
              pendingAction: 'add_to_playlist',
              updatedAt: Date.now(),
            };
          } else if (
            execResult.needsFollowUp &&
            execResult.intent === 'PLAY_BY_MOOD'
          ) {
            conversationContext = {
              ...(conversationContext ?? { updatedAt: Date.now() }),
              pendingAction: 'pick_mood',
              updatedAt: Date.now(),
            };
          }

          if (execResult.needsFollowUp && followUpDepth < MAX_FOLLOW_UP_TURNS) {
            set({
              executionResult: execResult,
              phase: 'processing',
              errorMessage: null,
            });
            if (get().spokenResponseEnabled && execResult.spokenFeedback) {
              await speakFeedback(
                personalizeSpokenFeedback(execResult.spokenFeedback, get().userName),
              );
            }
            await runCommandCapture(resumeWakeWordAfter, {
              followUpDepth: followUpDepth + 1,
              wasPlayingBeforeVoice,
            });
            return;
          }

          if (conversationContext?.pendingDisambiguation || conversationContext?.pendingAction) {
            conversationContext = {
              ...conversationContext,
              pendingDisambiguation: null,
              pendingAction: null,
              updatedAt: Date.now(),
            };
          }

          set({
            executionResult: execResult,
            phase: get().isEnabled && resumeWakeWordAfter ? 'wake_word_listening' : 'idle',
            errorMessage: null,
          });

          if (get().spokenResponseEnabled && !skipTts && execResult.spokenFeedback) {
            await speakFeedback(
              personalizeSpokenFeedback(
                execResult.spokenFeedback,
                get().userName,
              ),
            );
          }

          if (anySkipCommand) {
            if (!usePlayerStore.getState().isPlaying) {
              await usePlayerStore.getState().togglePlayPause().catch(() => {});
            }
          } else {
            if (!anyPlaybackAltering) {
              await resumePreviousPlaybackIfNeeded(wasPlayingBeforeVoice);
            }
          }
          if (resumeWakeWordAfter && get().isEnabled) {
            await resumeWakeWordListening().catch(() => {});
            const latest = await getWakeWordStatus();
            set({ wakeWordStatus: latest });
          }
          releaseCaptureLock();
        } catch (err) {
          set({
            phase: 'error',
            errorMessage:
              err instanceof Error
                ? err.message
                : 'Failed to execute voice command.',
          });
          await resumePreviousPlaybackIfNeeded(wasPlayingBeforeVoice);
          if (resumeWakeWordAfter && get().isEnabled) {
            await resumeWakeWordListening().catch(() => {});
            const latest = await getWakeWordStatus();
            set({ wakeWordStatus: latest });
          }
          releaseCaptureLock();
        }
    };

    if (externalCmd) {
      try {
        if (useLibraryStore.getState().songs.length === 0) {
          await useLibraryStore.getState().initializeLibrary().catch(() => {});
        }
        await processTranscript(externalCmd, undefined, true);
      } finally {
        releaseCaptureLock();
      }
      return;
    }

    const libState = useLibraryStore.getState();
    const playlistNames = libState.playlists.map(p => p.name);
    const playlists = libState.playlists.map(p => ({
      name: p.name,
      count: p.songCount,
    }));
    const favoritesCount = libState.songs.filter(s => s.isFavorite).length;
    const playerSnapshot = usePlayerStore.getState();
    const track = playerSnapshot.currentTrack;
    let sleepTimerText: string | null = null;
    if (playerSnapshot.sleepAfterCurrentTrack) {
      sleepTimerText = 'stop after current song';
    } else if (playerSnapshot.sleepTimerEndsAt) {
      const minsLeft = Math.max(
        1,
        Math.ceil((playerSnapshot.sleepTimerEndsAt - Date.now()) / 60000),
      );
      sleepTimerText = `${minsLeft} minute(s) remaining`;
    }

    const richCtx = await buildRichVoiceContext(track);
    const liveRes = await runNativeGeminiLiveTurn({
      apiKey: get().geminiApiKey,
      playlistNames,
      playlists,
      totalSongs: libState.songs.length,
      favoritesCount,
      sleepTimerText,
      isFollowUp: followUpDepth > 0,
      currentTrack: richCtx.currentTrack,
      topPlayedSong: richCtx.topPlayedSong,
      upcomingQueue: getUpcomingQueueContext(),
      startDelayMs: micHandoffDelayMs,
      onInputTranscript: text => set({ partialTranscript: text }),
      onStatusListening: () => set({ phase: 'speech_listening' }),
    });
    if (liveRes.ok && (liveRes.parsedActions?.length || liveRes.parsed)) {
      const actions = liveRes.parsedActions ?? (liveRes.parsed ? [liveRes.parsed] : []);
      await processTranscript(
        liveRes.inputTranscript || actions[0]?.rawText || '',
        actions[0],
        Boolean(liveRes.spokeAudio),
        actions,
      );
      return;
    }
    if (liveRes.ok && liveRes.spokeAudio) {
      set({
        recognizedCommand: liveRes.inputTranscript || '',
        partialTranscript: '',
      });
      if (followUpDepth === 0) {
        await runCommandCapture(resumeWakeWordAfter, {
          followUpDepth: 1,
          wasPlayingBeforeVoice,
          autoFollowUp: true,
        });
        return;
      }
      set({
        phase: get().isEnabled && resumeWakeWordAfter ? 'wake_word_listening' : 'idle',
      });
      await resumePreviousPlaybackIfNeeded(wasPlayingBeforeVoice);
      if (resumeWakeWordAfter && get().isEnabled) {
        await resumeWakeWordListening().catch(() => {});
        const latest = await getWakeWordStatus();
        set({ wakeWordStatus: latest });
      }
      releaseCaptureLock();
      return;
    }
    if (isAutoFollowUp) {
      set({
        phase: get().isEnabled && resumeWakeWordAfter ? 'wake_word_listening' : 'idle',
      });
      await resumePreviousPlaybackIfNeeded(wasPlayingBeforeVoice);
      if (resumeWakeWordAfter && get().isEnabled) {
        await resumeWakeWordListening().catch(() => {});
        const latest = await getWakeWordStatus();
        set({ wakeWordStatus: latest });
      }
      releaseCaptureLock();
      return;
    }

    if (conversationContext?.pendingDisambiguation) {
      conversationContext = {
        ...conversationContext,
        pendingDisambiguation: null,
        updatedAt: Date.now(),
      };
    }
    set({
      phase: 'error',
      errorMessage: liveRes.error || 'Gemini voice did not catch that. Please try again.',
      partialTranscript: '',
    });
    await resumePreviousPlaybackIfNeeded(wasPlayingBeforeVoice);
    if (resumeWakeWordAfter && get().isEnabled) {
      await resumeWakeWordListening().catch(() => {});
      const latest = await getWakeWordStatus();
      set({ wakeWordStatus: latest });
    }
    releaseCaptureLock();
  };

  return {
    isEnabled: false,
    spokenResponseEnabled: true,
    language: 'en-IN',
    micPermissionGranted: false,
    phase: 'idle',
    wakeWordStatus: {
      isRunning: false,
      hasKeywordModel: false,
      hasBuildConfigKey: false,
      lastError: null,
    },
    partialTranscript: '',
    recognizedCommand: '',
    executionResult: null,
    errorMessage: null,
    ttsVoiceName: null,
    ttsPitch: 1.0,
    ttsSpeechRate: 1.0,
    userName: 'Logi',
    geminiEnabled: true,
    geminiApiKey: '',
    availableTtsVoices: [],

    initVoiceAssistant: async () => {
      if (!wakeWordUnsubscribe) {
        wakeWordUnsubscribe = subscribeWakeWordEvents({
          onDetected: () => {
            set({ phase: 'wake_word_detected' });
            void runCommandCapture(true);
          },
          onStatusChanged: isRunning => {
            set(state => ({
              wakeWordStatus: { ...state.wakeWordStatus, isRunning },
              phase:
                isRunning && state.phase === 'idle'
                  ? 'wake_word_listening'
                  : !isRunning && state.phase === 'wake_word_listening'
                    ? 'idle'
                    : state.phase,
            }));
          },
          onError: err => {
            set({ phase: 'error', errorMessage: err.message });
          },
        });
      }

      if (!externalCommandSub) {
        externalCommandSub = DeviceEventEmitter.addListener(
          'ExternalVoiceCommand',
          (payload?: { command?: string }) => {
            const cmd = payload?.command?.trim();
            if (cmd) {
              void runCommandCapture(false, { externalCommand: cmd });
            }
          },
        );
      }

      const pendingExternal = await (
        NativeModules.VoiceWakeWord as
          | { consumePendingExternalCommand?: () => Promise<string | null> }
          | undefined
      )?.consumePendingExternalCommand?.().catch(() => null);
      if (pendingExternal?.trim()) {
        void runCommandCapture(false, { externalCommand: pendingExternal.trim() });
      }

      let autoEnabled = false;
      let savedVoiceName: string | null = null;
      let savedPitch = 1.0;
      let savedRate = 1.0;
      let savedUserName = 'Logi';
      let savedGeminiEnabled = true;
      let savedGeminiApiKey = '';
      try {
        const db = getDatabase();
        await runMigrations(db);
        const [
          autoVal,
          voiceVal,
          pitchVal,
          rateVal,
          userNameVal,
          geminiEnabledVal,
          geminiKeyVal,
        ] = await Promise.all([
          getAssistantPreference(db, 'voice_auto_enabled').then(
            v => v ?? getSettingInDb(db, 'voice_auto_enabled'),
          ),
          getAssistantPreference(db, 'tts_voice_name').then(
            v => v ?? getSettingInDb(db, 'tts_voice_name'),
          ),
          getAssistantPreference(db, 'tts_pitch').then(
            v => v ?? getSettingInDb(db, 'tts_pitch'),
          ),
          getAssistantPreference(db, 'tts_speech_rate').then(
            v => v ?? getSettingInDb(db, 'tts_speech_rate'),
          ),
          getAssistantPreference(db, 'user_name'),
          getAssistantPreference(db, 'gemini_voice_enabled'),
          getAssistantPreference(db, 'gemini_api_key'),
        ]);
        if (userNameVal?.trim()) {
          savedUserName = userNameVal.trim();
        }
        if (geminiEnabledVal === '0') {
          savedGeminiEnabled = true;
        }
        if (geminiKeyVal?.trim()) {
          savedGeminiApiKey = geminiKeyVal.trim();
        }
        if (autoVal === '0') {
          autoEnabled = false;
        }
        savedVoiceName = voiceVal?.trim() ? voiceVal.trim() : null;
        if (pitchVal) {
          const parsed = Number(pitchVal);
          if (Number.isFinite(parsed) && parsed >= 0.6 && parsed <= 1.6) {
            savedPitch = parsed;
          }
        }
        if (rateVal) {
          const parsed = Number(rateVal);
          if (Number.isFinite(parsed) && parsed >= 0.6 && parsed <= 1.6) {
            savedRate = parsed;
          }
        }
      } catch {
      }

      await setTtsVoiceConfig(savedVoiceName, savedPitch, savedRate);

      const [hasMic, status] = await Promise.all([
        checkMicPermission(),
        getWakeWordStatus(),
      ]);
      set({
        micPermissionGranted: hasMic,
        wakeWordStatus: status,
        isEnabled: status.isRunning,
        phase: status.isRunning ? 'wake_word_listening' : 'idle',
        ttsVoiceName: savedVoiceName,
        ttsPitch: savedPitch,
        ttsSpeechRate: savedRate,
        userName: savedUserName,
        geminiEnabled: savedGeminiEnabled,
        geminiApiKey: savedGeminiApiKey,
      });

      if (!autoEnabled && status.isRunning) {
        await stopWakeWordListening().catch(() => {});
        set({
          isEnabled: false,
          phase: 'idle',
          wakeWordStatus: { ...status, isRunning: false },
        });
      } else if (autoEnabled && !status.isRunning) {
        const granted = hasMic || (await requestMicrophonePermission().catch(() => false));
        if (granted) {
          await get().setEnabled(true);
        }
      }
    },

    loadTtsVoices: async () => {
      const voices = await getAvailableTtsVoices();
      set({ availableTtsVoices: voices });
    },

    setTtsVoice: async (voiceName: string | null) => {
      const { ttsPitch, ttsSpeechRate } = get();
      set({ ttsVoiceName: voiceName });
      try {
        const db = getDatabase();
        await setAssistantPreference(db, 'tts_voice_name', voiceName ?? '');
      } catch {
      }
      await previewTtsVoice(
        'Hi, I am Nancy, your music assistant.',
        voiceName,
        ttsPitch,
        ttsSpeechRate,
      ).catch(() => false);
    },

    setTtsPitch: async (pitch: number) => {
      const clamped = Math.round(Math.min(1.6, Math.max(0.6, pitch)) * 100) / 100;
      const { ttsVoiceName, ttsSpeechRate } = get();
      set({ ttsPitch: clamped });
      try {
        const db = getDatabase();
        await setAssistantPreference(db, 'tts_pitch', String(clamped));
      } catch {
      }
      await setTtsVoiceConfig(ttsVoiceName, clamped, ttsSpeechRate);
    },

    setTtsSpeechRate: async (rate: number) => {
      const clamped = Math.round(Math.min(1.6, Math.max(0.6, rate)) * 100) / 100;
      const { ttsVoiceName, ttsPitch } = get();
      set({ ttsSpeechRate: clamped });
      try {
        const db = getDatabase();
        await setAssistantPreference(db, 'tts_speech_rate', String(clamped));
      } catch {
      }
      await setTtsVoiceConfig(ttsVoiceName, ttsPitch, clamped);
    },

    setUserName: async (name: string) => {
      const clean = name.trim() || 'Logi';
      set({ userName: clean });
      try {
        const db = getDatabase();
        await setAssistantPreference(db, 'user_name', clean);
      } catch {
      }
      const { ttsVoiceName, ttsPitch, ttsSpeechRate } = get();
      await previewTtsVoice(
        `Hi ${clean}, I am Nancy, your music assistant.`,
        ttsVoiceName,
        ttsPitch,
        ttsSpeechRate,
      ).catch(() => false);
    },

    previewCurrentTtsVoice: async () => {
      const { ttsVoiceName, ttsPitch, ttsSpeechRate, userName } = get();
      await previewTtsVoice(
        `Hi ${userName}, I am Nancy. Say play a song anytime!`,
        ttsVoiceName,
        ttsPitch,
        ttsSpeechRate,
      ).catch(() => false);
    },

    setEnabled: async (enabled: boolean) => {
      set({ isEnabled: enabled, errorMessage: null });
      try {
        const db = getDatabase();
        await setAssistantPreference(db, 'voice_auto_enabled', enabled ? '1' : '0');
      } catch {
      }
      if (enabled) {
        try {
          await startWakeWordListening();
          const latest = await getWakeWordStatus();
          set({
            micPermissionGranted: true,
            wakeWordStatus: latest,
            phase: latest.isRunning ? 'wake_word_listening' : 'idle',
          });
        } catch (err) {
          set({
            isEnabled: false,
            phase: 'error',
            errorMessage:
              err instanceof Error
                ? err.message
                : 'Unable to start wake-word service.',
          });
        }
      } else {
        isCommandCaptureActive = false;
        await stopGeminiLiveTurn();
        await recognitionManager.cancel();
        await stopWakeWordListening();
        const latest = await getWakeWordStatus();
        set({
          wakeWordStatus: latest,
          phase: 'idle',
          partialTranscript: '',
        });
      }
    },

    setSpokenResponseEnabled: (enabled: boolean) => {
      set({ spokenResponseEnabled: enabled });
    },

    setGeminiConfig: async (enabled: boolean, apiKey: string) => {
      const cleanKey = apiKey.trim();
      set({ geminiEnabled: enabled, geminiApiKey: cleanKey });
      try {
        const db = getDatabase();
        await runMigrations(db);
        await Promise.all([
          setAssistantPreference(db, 'gemini_voice_enabled', enabled ? '1' : '0'),
          setAssistantPreference(db, 'gemini_api_key', cleanKey),
        ]);
      } catch {
      }
    },

    setLanguage: (language: SpeechLanguage) => {
      recognitionManager.setLanguage(language);
      set({ language });
    },

    triggerManualCommand: async () => {
      const shouldResumeWakeWord = get().isEnabled && get().wakeWordStatus.isRunning;
      await runCommandCapture(shouldResumeWakeWord);
    },

    stopAllListening: async () => {
      await recognitionManager.cancel();
      await stopWakeWordListening();
      const latest = await getWakeWordStatus();
      set({
        isEnabled: false,
        wakeWordStatus: latest,
        phase: 'idle',
        partialTranscript: '',
      });
    },

    selectAmbiguousSong: async (song: DbSongRow) => {
      await recognitionManager.cancel().catch(() => {});
      if (conversationContext?.pendingDisambiguation) {
        conversationContext = {
          ...conversationContext,
          pendingDisambiguation: null,
          updatedAt: Date.now(),
        };
      }
      const player = usePlayerStore.getState();
      await player.playSong(song, [song]);
      set({
        executionResult: {
          status: 'executed',
          intent: 'PLAY_SONG',
          message: `Playing "${song.title}" by ${song.artist}.`,
          spokenFeedback: `Playing ${song.title}.`,
          matchedSongs: [song],
        },
        phase: get().isEnabled ? 'wake_word_listening' : 'idle',
      });
    },

    dismissAndStopVoice: async () => {
      isCommandCaptureActive = false;
      setWidgetVoiceActive(false);
      await Promise.all([
        stopGeminiLiveTurn().catch(() => {}),
        recognitionManager.cancel().catch(() => {}),
        stopSpeaking().catch(() => {}),
      ]);
      set({
        executionResult: null,
        errorMessage: null,
        partialTranscript: '',
        phase: get().isEnabled ? 'wake_word_listening' : 'idle',
      });
      if (get().isEnabled) {
        await resumeWakeWordListening().catch(() => {});
        const latest = await getWakeWordStatus();
        set({ wakeWordStatus: latest });
      }
    },

    clearFeedback: () => {
      set({
        executionResult: null,
        errorMessage: null,
        partialTranscript: '',
      });
    },
  };
});
