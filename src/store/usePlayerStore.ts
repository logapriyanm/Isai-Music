import {
  AppState,
  DeviceEventEmitter,
  NativeEventEmitter,
  NativeModules,
} from 'react-native';
import { create } from 'zustand';
import TrackPlayer, {
  Event,
  State,
  Track,
} from 'react-native-track-player';
import { getDatabase } from '../database/client';
import { runMigrations } from '../database/migrations';
import {
  getSongsByIds,
  loadPlaybackState,
  recordSongPlay,
  savePlaybackState,
} from '../database/playbackRepository';
import {
  DbSongRow,
  getSettingInDb,
  getSongsPaginated,
  setSettingInDb,
} from '../database/songRepository';
import { recordListeningSeconds } from '../database/statsRepository';
import * as audioService from '../services/audioService';
import { RepeatMode } from '../types/music';

export interface AzBookmark {
  songId: number;
  title: string;
  artist: string;
  artworkUri?: string | null;
}

interface PlayerState {
  isReady: boolean;
  isPlaying: boolean;
  currentTrack: Track | null;
  queue: Track[];
  position: number;
  duration: number;
  shuffleEnabled: boolean;
  repeatMode: RepeatMode;
  playbackRate: number;
  crossfadeSeconds: number;
  autoPlayOnHeadset: boolean;
  azBookmark: AzBookmark | null;
  sleepTimerMinutes: number | null;
  sleepTimerEndsAt: number | null;
  sleepAfterCurrentTrack: boolean;
  error: string | null;
  initPlayer: () => Promise<void>;
  playSong: (song: DbSongRow, contextQueue?: DbSongRow[]) => Promise<void>;
  resumeAzBookmark: () => Promise<void>;
  togglePlayPause: () => Promise<void>;
  skipNext: () => Promise<void>;
  skipPrevious: () => Promise<void>;
  seekTo: (seconds: number) => Promise<void>;
  toggleShuffle: () => Promise<void>;
  setShuffleEnabled: (enabled: boolean) => Promise<void>;
  cycleRepeatMode: () => Promise<void>;
  setRepeatMode: (mode: RepeatMode) => Promise<void>;
  setPlaybackRate: (rate: number) => Promise<void>;
  setCrossfadeSeconds: (seconds: number) => Promise<void>;
  setAutoPlayOnHeadset: (enabled: boolean) => Promise<void>;
  playNextInQueue: (song: DbSongRow) => Promise<void>;
  playNextBatch: (songs: DbSongRow[]) => Promise<void>;
  playInterruptingSong: (song: DbSongRow) => Promise<void>;
  addToQueue: (song: DbSongRow) => Promise<void>;
  skipToQueueIndex: (index: number) => Promise<void>;
  removeFromQueue: (index: number) => Promise<void>;
  moveQueueItem: (fromIndex: number, toIndex: number) => Promise<void>;
  clearQueue: () => Promise<void>;
  shuffleQueue: () => Promise<void>;
  setSleepTimer: (minutes: number | null) => void;
  setSleepAfterCurrentTrack: (enabled: boolean) => void;
  extendSleepTimer: (deltaMinutes: number) => void;
  syncTrackMetadata: (
    songId: string,
    metadata: { title: string; artist: string; album: string },
  ) => Promise<void>;
}

let listenersAttached = false;
let sleepTimeoutHandle: ReturnType<typeof setTimeout> | null = null;
let lastListeningTrackId = '';
let lastListeningSecBucket = -1;
let originalQueueTracks: Track[] = [];
let isCurrentQueueAz = false;

function isAzAlphabeticalList(list: Array<{ title?: string | null }>): boolean {
  if (list.length < 20) {
    return false;
  }
  const checks = Math.min(6, list.length - 1);
  for (let i = 0; i < checks; i++) {
    const a = (list[i]?.title ?? '').trim();
    const b = (list[i + 1]?.title ?? '').trim();
    if (a.localeCompare(b, undefined, { sensitivity: 'base' }) > 0) {
      return false;
    }
  }
  return true;
}

async function persistAzBookmark(
  db: ReturnType<typeof getDatabase>,
  bookmark: AzBookmark,
): Promise<void> {
  await setSettingInDb(db, 'az_bookmark', JSON.stringify(bookmark)).catch(
    () => {},
  );
}

let lastSavedPositionBucket = -1;
let pendingRestoreSeekPosition: number | null = null;
let appStateSubRegistered = false;

async function persistSnapshot(
  db: ReturnType<typeof getDatabase>,
  state: {
    currentTrack: Track | null;
    queue: Track[];
    position: number;
    shuffleEnabled: boolean;
    repeatMode: RepeatMode;
  },
  overridePosition?: number,
): Promise<void> {
  const trackId = Number(state.currentTrack?.id);
  if (!Number.isFinite(trackId) || trackId <= 0) {
    return;
  }
  const pos = Math.max(0, overridePosition ?? state.position);
  await savePlaybackState(db, {
    currentSongId: trackId,
    queueIds: state.queue
      .map(t => Number(t.id))
      .filter(id => Number.isFinite(id) && id > 0),
    position: pos,
    shuffleEnabled: state.shuffleEnabled,
    repeatMode: state.repeatMode,
  }).catch(() => {});
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  isReady: false,
  isPlaying: false,
  currentTrack: null,
  queue: [],
  position: 0,
  duration: 0,
  shuffleEnabled: false,
  repeatMode: 'off',
  playbackRate: 1,
  crossfadeSeconds: 0,
  autoPlayOnHeadset: false,
  azBookmark: null,
  sleepTimerMinutes: null,
  sleepTimerEndsAt: null,
  sleepAfterCurrentTrack: false,
  error: null,

  initPlayer: async () => {
    try {
      await audioService.setupPlayer();
      const db = getDatabase();
      await runMigrations(db);

      if (!listenersAttached) {
        listenersAttached = true;
        TrackPlayer.addEventListener(Event.PlaybackState, event => {
          set({ isPlaying: event.state === State.Playing });
        });

        TrackPlayer.addEventListener(
          Event.PlaybackActiveTrackChanged,
          async event => {
            const track = event.track ?? null;
            const queue = await TrackPlayer.getQueue();
            const hadLastTrack = Boolean(event.lastTrack);
            set({
              currentTrack: track,
              queue,
              duration: track?.duration ?? 0,
              position: 0,
            });
            if (hadLastTrack && get().sleepAfterCurrentTrack) {
              set({
                sleepAfterCurrentTrack: false,
                sleepTimerMinutes: null,
                sleepTimerEndsAt: null,
              });
              await audioService.pause().catch(() => {});
            }
            if (track?.id) {
              const numericId = Number(track.id);
              if (Number.isFinite(numericId)) {
                if (isCurrentQueueAz && !get().shuffleEnabled) {
                  const nextBookmark: AzBookmark = {
                    songId: numericId,
                    title: track.title ?? 'Unknown Title',
                    artist: track.artist ?? 'Unknown Artist',
                    artworkUri:
                      typeof track.artwork === 'string' ? track.artwork : null,
                  };
                  set({ azBookmark: nextBookmark });
                  await persistAzBookmark(db, nextBookmark);
                }
                await recordSongPlay(db, numericId).catch(() => {});
                await savePlaybackState(db, {
                  currentSongId: numericId,
                  position: 0,
                  queueIds: queue
                    .map(q => Number(q.id))
                    .filter(n => Number.isFinite(n)),
                  shuffleEnabled: get().shuffleEnabled,
                  repeatMode: get().repeatMode,
                }).catch(() => {});
              }
            }
          },
        );

        DeviceEventEmitter.addListener('SleepTimerExpired', () => {
          if (sleepTimeoutHandle) {
            clearTimeout(sleepTimeoutHandle);
            sleepTimeoutHandle = null;
          }
          set({
            sleepTimerMinutes: null,
            sleepTimerEndsAt: null,
            sleepAfterCurrentTrack: false,
          });
          void audioService.pause();
        });

        TrackPlayer.addEventListener(Event.PlaybackProgressUpdated, event => {
          set({
            position: event.position,
            duration: event.duration,
          });
          const sleepEndsAt = get().sleepTimerEndsAt;
          if (sleepEndsAt && Date.now() >= sleepEndsAt) {
            if (sleepTimeoutHandle) {
              clearTimeout(sleepTimeoutHandle);
              sleepTimeoutHandle = null;
            }
            const scannerMod = NativeModules.MediaScanner as
              | { cancelSleepTimer?: () => void }
              | undefined;
            scannerMod?.cancelSleepTimer?.();
            set({
              sleepTimerMinutes: null,
              sleepTimerEndsAt: null,
              sleepAfterCurrentTrack: false,
            });
            void audioService.pause();
            return;
          }
          const activeId = String(get().currentTrack?.id ?? '');
          const posBucket = Math.floor(event.position / 3);
          if (
            get().isPlaying &&
            activeId &&
            posBucket !== lastSavedPositionBucket
          ) {
            lastSavedPositionBucket = posBucket;
            void persistSnapshot(db, get(), event.position);
          }
          const bucket = Math.floor(event.position / 10);
          if (
            get().isPlaying &&
            activeId &&
            (activeId !== lastListeningTrackId ||
              bucket > lastListeningSecBucket)
          ) {
            lastListeningTrackId = activeId;
            lastListeningSecBucket = bucket;
            const numericId = Number(activeId);
            if (Number.isFinite(numericId)) {
              void recordListeningSeconds(db, numericId, 10).catch(() => {});
            }
          }
          const cf = get().crossfadeSeconds;
          if (cf > 0 && event.duration > cf + 2) {
            const remaining = event.duration - event.position;
            if (remaining > 0 && remaining <= cf) {
              const vol = Math.max(0.15, remaining / cf);
              void TrackPlayer.setVolume(vol).catch(() => {});
            } else if (event.position < cf) {
              const vol = Math.min(1, Math.max(0.25, event.position / cf));
              void TrackPlayer.setVolume(vol).catch(() => {});
            } else {
              void TrackPlayer.setVolume(1).catch(() => {});
            }
          }
        });
        if (!appStateSubRegistered) {
          appStateSubRegistered = true;
          AppState.addEventListener('change', nextState => {
            if (nextState === 'background' || nextState === 'inactive') {
              void persistSnapshot(db, get());
            }
          });
        }
        const headsetMod = NativeModules.HeadsetModule;
        if (headsetMod) {
          const headsetEmitter = new NativeEventEmitter(headsetMod);
          headsetEmitter.addListener(
            'HeadsetConnectionChanged',
            (evt: { connected?: boolean }) => {
              if (!evt.connected && get().isPlaying) {
                void audioService.pause();
              } else if (
                evt.connected &&
                get().autoPlayOnHeadset &&
                get().currentTrack &&
                !get().isPlaying
              ) {
                void audioService.resume();
              }
            },
          );
        }
      }

      const activeTrack = await audioService.getCurrentTrack();
      if (!activeTrack) {
        const saved = await loadPlaybackState(db);
        if (saved && saved.queueIds.length > 0) {
          const songs = await getSongsByIds(db, saved.queueIds);
          if (songs.length > 0) {
            await TrackPlayer.reset();
            await TrackPlayer.add(songs.map(audioService.songRowToTrack));
            const targetIdx = saved.currentSongId
              ? songs.findIndex(s => s.id === saved.currentSongId)
              : 0;
            if (targetIdx > 0) {
              await TrackPlayer.skip(targetIdx);
            }
            if (saved.position > 0) {
              pendingRestoreSeekPosition = saved.position;
              await TrackPlayer.seekTo(saved.position).catch(() => {});
            } else {
              pendingRestoreSeekPosition = null;
            }
            await audioService.setRepeatMode(saved.repeatMode);
            const restoredQueue = await TrackPlayer.getQueue();
            const restoredTrack = await audioService.getCurrentTrack();
            set({
              queue: restoredQueue,
              currentTrack: restoredTrack ?? null,
              position: saved.position,
              duration: restoredTrack?.duration ?? 0,
              shuffleEnabled: saved.shuffleEnabled,
              repeatMode: saved.repeatMode,
            });
          }
        }
      } else {
        const currentQueue = await TrackPlayer.getQueue();
        const progress = await TrackPlayer.getProgress().catch(() => null);
        set({
          currentTrack: activeTrack,
          queue: currentQueue,
          position: progress?.position ?? get().position,
          duration: progress?.duration || activeTrack.duration || 0,
        });
      }

      const savedRate = await getSettingInDb(db, 'playback_rate');
      const parsedRate = savedRate ? Number(savedRate) : 1;
      if (Number.isFinite(parsedRate) && parsedRate >= 0.5 && parsedRate <= 2) {
        await TrackPlayer.setRate(parsedRate).catch(() => {});
        set({ playbackRate: parsedRate });
      }

      const savedCrossfade = await getSettingInDb(db, 'crossfade_seconds');
      const parsedCrossfade = savedCrossfade ? Number(savedCrossfade) : 0;
      if (Number.isFinite(parsedCrossfade) && parsedCrossfade >= 0) {
        set({ crossfadeSeconds: parsedCrossfade });
      }

      const savedAutoHeadset = await getSettingInDb(db, 'auto_play_headset');
      set({ autoPlayOnHeadset: savedAutoHeadset === '1' });

      const savedAzBookmark = await getSettingInDb(db, 'az_bookmark');
      if (savedAzBookmark) {
        try {
          const parsed = JSON.parse(savedAzBookmark) as Partial<AzBookmark>;
          if (
            typeof parsed.songId === 'number' &&
            Number.isFinite(parsed.songId) &&
            typeof parsed.title === 'string'
          ) {
            set({
              azBookmark: {
                songId: parsed.songId,
                title: parsed.title,
                artist: parsed.artist ?? 'Unknown Artist',
                artworkUri: parsed.artworkUri ?? null,
              },
            });
          }
        } catch {
        }
      }

      set({ isReady: true, error: null });
    } catch (err) {
      set({
        error:
          err instanceof Error
            ? err.message
            : 'Failed to initialize audio player.',
      });
    }
  },

  resumeAzBookmark: async () => {
    const db = getDatabase();
    await runMigrations(db);
    const azSongs = await getSongsPaginated(db, {
      sort: 'title',
      limit: 5000,
      offset: 0,
    });
    if (azSongs.length === 0) {
      return;
    }
    const bookmark = get().azBookmark;
    const target =
      (bookmark
        ? azSongs.find(song => song.id === bookmark.songId)
        : undefined) ?? azSongs[0];
    if (!target) {
      return;
    }
    if (get().shuffleEnabled) {
      set({ shuffleEnabled: false });
    }
    await get().playSong(target, azSongs);
  },

  playSong: async (song: DbSongRow, contextQueue?: DbSongRow[]) => {
    try {
      pendingRestoreSeekPosition = null;
      lastSavedPositionBucket = -1;
      const baseList =
        contextQueue && contextQueue.length > 0 ? contextQueue : [song];
      const list = baseList.some(item => item.id === song.id)
        ? baseList
        : [song, ...baseList];

      originalQueueTracks = list.map(audioService.songRowToTrack);

      const { shuffleEnabled, repeatMode } = get();
      isCurrentQueueAz = !shuffleEnabled && isAzAlphabeticalList(list);
      if (isCurrentQueueAz) {
        const nextBookmark: AzBookmark = {
          songId: song.id,
          title: song.title,
          artist: song.artist,
          artworkUri: song.artworkUri,
        };
        set({ azBookmark: nextBookmark });
        void persistAzBookmark(getDatabase(), nextBookmark);
      }
      let queueToPlay = list;
      let startIndex = Math.max(
        0,
        list.findIndex(item => item.id === song.id),
      );
      if (shuffleEnabled && list.length > 1) {
        const others = list.filter(item => item.id !== song.id);
        queueToPlay = [song, ...audioService.shuffleItems(others)];
        startIndex = 0;
      }

      await audioService.playQueue(queueToPlay, startIndex);
      await audioService.setRepeatMode(repeatMode);
      const queue = await TrackPlayer.getQueue();
      const active = await audioService.getCurrentTrack();
      set({
        currentTrack: active ?? audioService.songRowToTrack(song),
        queue,
        isPlaying: true,
        position: 0,
        duration: song.duration / 1000,
        error: null,
      });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : 'Unable to play track.',
      });
    }
  },

  togglePlayPause: async () => {
    const { isPlaying } = get();
    if (isPlaying) {
      await audioService.pause();
      const db = getDatabase();
      await persistSnapshot(db, get());
    } else {
      const restorePos = pendingRestoreSeekPosition;
      pendingRestoreSeekPosition = null;
      if (restorePos != null && restorePos > 0) {
        await audioService.seekTo(restorePos).catch(() => {});
        set({ position: restorePos });
      }
      await audioService.resume();
    }
  },

  skipNext: async () => {
    try {
      const { queue, repeatMode } = get();
      const activeIndex = await TrackPlayer.getActiveTrackIndex();
      if (
        repeatMode === 'all' &&
        queue.length > 0 &&
        activeIndex !== undefined &&
        activeIndex >= queue.length - 1
      ) {
        await TrackPlayer.skip(0);
        await audioService.resume();
        return;
      }
      await audioService.next();
    } catch {
      // End of queue
    }
  },

  skipPrevious: async () => {
    try {
      const { queue, repeatMode, position } = get();
      const activeIndex = await TrackPlayer.getActiveTrackIndex();
      if (
        repeatMode === 'all' &&
        queue.length > 0 &&
        activeIndex === 0 &&
        position < 3
      ) {
        await TrackPlayer.skip(queue.length - 1);
        await audioService.resume();
        return;
      }
      await audioService.previous();
    } catch {
      // Start of queue
    }
  },

  seekTo: async (seconds: number) => {
    pendingRestoreSeekPosition = null;
    await audioService.seekTo(seconds);
    set({ position: seconds });
    const db = getDatabase();
    void persistSnapshot(db, get(), seconds);
  },

  toggleShuffle: async () => {
    const nextEnabled = !get().shuffleEnabled;
    if (originalQueueTracks.length === 0) {
      originalQueueTracks = get().queue;
    }
    const updatedQueue = await audioService.setShuffle(
      nextEnabled,
      originalQueueTracks,
    );
    set({ shuffleEnabled: nextEnabled, queue: updatedQueue });
    const db = getDatabase();
    const { currentTrack, position, repeatMode } = get();
    const currentId = currentTrack?.id ? Number(currentTrack.id) : null;
    await savePlaybackState(db, {
      currentSongId: Number.isFinite(currentId) ? currentId : null,
      position,
      queueIds: updatedQueue.map(q => Number(q.id)).filter(Number.isFinite),
      shuffleEnabled: nextEnabled,
      repeatMode,
    }).catch(() => {});
  },

  setShuffleEnabled: async (enabled: boolean) => {
    if (get().shuffleEnabled === enabled) {
      return;
    }
    await get().toggleShuffle();
  },

  cycleRepeatMode: async () => {
    const order: RepeatMode[] = ['off', 'all', 'one'];
    const current = get().repeatMode;
    const nextMode = order[(order.indexOf(current) + 1) % order.length] ?? 'off';
    await get().setRepeatMode(nextMode);
  },

  setRepeatMode: async (nextMode: RepeatMode) => {
    await audioService.setRepeatMode(nextMode);
    set({ repeatMode: nextMode });
    const db = getDatabase();
    const { currentTrack, position, queue, shuffleEnabled } = get();
    const currentId = currentTrack?.id ? Number(currentTrack.id) : null;
    await savePlaybackState(db, {
      currentSongId: Number.isFinite(currentId) ? currentId : null,
      position,
      queueIds: queue.map(q => Number(q.id)).filter(Number.isFinite),
      shuffleEnabled,
      repeatMode: nextMode,
    }).catch(() => {});
  },

  setPlaybackRate: async (rate: number) => {
    const clamped = Math.min(2, Math.max(0.5, rate));
    await TrackPlayer.setRate(clamped);
    set({ playbackRate: clamped });
    const db = getDatabase();
    await runMigrations(db);
    await setSettingInDb(db, 'playback_rate', String(clamped));
  },

  playNextInQueue: async (song: DbSongRow) => {
    await audioService.setupPlayer();
    const activeIndex = await TrackPlayer.getActiveTrackIndex();
    const insertIndex = activeIndex !== undefined ? activeIndex + 1 : 0;
    await TrackPlayer.add(audioService.songRowToTrack(song), insertIndex);
    const updatedQueue = await TrackPlayer.getQueue();
    set({ queue: updatedQueue });
  },

  playNextBatch: async (songs: DbSongRow[]) => {
    if (songs.length === 0) {
      return;
    }
    await audioService.setupPlayer();
    const existingQueue = await TrackPlayer.getQueue();
    if (existingQueue.length === 0 && songs[0]) {
      await get().playSong(songs[0], songs);
      return;
    }
    const activeIndex = await TrackPlayer.getActiveTrackIndex();
    const insertIndex = activeIndex !== undefined ? activeIndex + 1 : 0;
    const tracks = songs.map(audioService.songRowToTrack);
    await TrackPlayer.add(tracks, insertIndex);
    const updatedQueue = await TrackPlayer.getQueue();
    set({ queue: updatedQueue });
  },

  playInterruptingSong: async (song: DbSongRow) => {
    await audioService.setupPlayer();
    const existingQueue = await TrackPlayer.getQueue();
    if (existingQueue.length === 0) {
      await get().playSong(song, [song]);
      return;
    }
    const activeIndex = await TrackPlayer.getActiveTrackIndex();
    const insertIndex = activeIndex !== undefined ? activeIndex + 1 : 0;
    const track = audioService.songRowToTrack(song);
    await TrackPlayer.add(track, insertIndex);
    await TrackPlayer.skip(insertIndex);
    await audioService.resume();
    const updatedQueue = await TrackPlayer.getQueue();
    const active = await audioService.getCurrentTrack();
    set({
      currentTrack: active ?? track,
      queue: updatedQueue,
      isPlaying: true,
      position: 0,
    });
  },

  addToQueue: async (song: DbSongRow) => {
    await audioService.setupPlayer();
    await TrackPlayer.add(audioService.songRowToTrack(song));
    const updatedQueue = await TrackPlayer.getQueue();
    set({ queue: updatedQueue });
  },

  skipToQueueIndex: async (index: number) => {
    await TrackPlayer.skip(index);
    await audioService.resume();
  },

  removeFromQueue: async (index: number) => {
    await TrackPlayer.remove(index);
    const updatedQueue = await TrackPlayer.getQueue();
    set({ queue: updatedQueue });
  },

  moveQueueItem: async (fromIndex: number, toIndex: number) => {
    const { queue } = get();
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= queue.length ||
      toIndex >= queue.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    await TrackPlayer.move(fromIndex, toIndex);
    const updatedQueue = await TrackPlayer.getQueue();
    set({ queue: updatedQueue });
  },

  clearQueue: async () => {
    await TrackPlayer.reset();
    set({
      queue: [],
      currentTrack: null,
      isPlaying: false,
      position: 0,
      duration: 0,
    });
  },

  shuffleQueue: async () => {
    const updatedQueue = await audioService.setShuffle(true);
    set({ shuffleEnabled: true, queue: updatedQueue });
  },

  setSleepTimer: (minutes: number | null) => {
    const scannerMod = NativeModules.MediaScanner as
      | {
          scheduleSleepTimer?: (ms: number) => void;
          cancelSleepTimer?: () => void;
        }
      | undefined;
    if (sleepTimeoutHandle) {
      clearTimeout(sleepTimeoutHandle);
      sleepTimeoutHandle = null;
    }
    if (!minutes || minutes <= 0) {
      scannerMod?.cancelSleepTimer?.();
      set({
        sleepTimerMinutes: null,
        sleepTimerEndsAt: null,
        sleepAfterCurrentTrack: false,
      });
      return;
    }
    const cleanMinutes = Math.min(240, Math.max(1, Math.round(minutes)));
    const endsAt = Date.now() + cleanMinutes * 60_000;
    set({
      sleepTimerMinutes: cleanMinutes,
      sleepTimerEndsAt: endsAt,
      sleepAfterCurrentTrack: false,
    });
    scannerMod?.scheduleSleepTimer?.(cleanMinutes * 60_000);
    sleepTimeoutHandle = setTimeout(() => {
      sleepTimeoutHandle = null;
      set({
        sleepTimerMinutes: null,
        sleepTimerEndsAt: null,
        sleepAfterCurrentTrack: false,
      });
      void (async () => {
        try {
          for (const vol of [0.7, 0.4, 0.15]) {
            await TrackPlayer.setVolume(vol).catch(() => {});
            await new Promise<void>(r => setTimeout(r, 250));
          }
          await audioService.pause();
        } finally {
          await TrackPlayer.setVolume(1).catch(() => {});
        }
      })();
    }, cleanMinutes * 60_000);
  },

  setSleepAfterCurrentTrack: (enabled: boolean) => {
    if (sleepTimeoutHandle) {
      clearTimeout(sleepTimeoutHandle);
      sleepTimeoutHandle = null;
    }
    set({
      sleepAfterCurrentTrack: enabled,
      sleepTimerMinutes: null,
      sleepTimerEndsAt: null,
    });
  },

  extendSleepTimer: (deltaMinutes: number) => {
    const endsAt = get().sleepTimerEndsAt;
    if (!endsAt) {
      if (deltaMinutes > 0) {
        get().setSleepTimer(deltaMinutes);
      }
      return;
    }
    const remainingMin = Math.max(
      0,
      Math.ceil((endsAt - Date.now()) / 60_000) + deltaMinutes,
    );
    get().setSleepTimer(remainingMin > 0 ? remainingMin : null);
  },

  setCrossfadeSeconds: async (seconds: number) => {
    const clean = Math.max(0, Math.min(12, seconds));
    set({ crossfadeSeconds: clean });
    if (clean === 0) {
      await TrackPlayer.setVolume(1).catch(() => {});
    }
    const db = getDatabase();
    await runMigrations(db);
    await setSettingInDb(db, 'crossfade_seconds', String(clean));
  },

  setAutoPlayOnHeadset: async (enabled: boolean) => {
    set({ autoPlayOnHeadset: enabled });
    const db = getDatabase();
    await runMigrations(db);
    await setSettingInDb(db, 'auto_play_headset', enabled ? '1' : '0');
  },

  syncTrackMetadata: async (
    songId: string,
    metadata: { title: string; artist: string; album: string },
  ) => {
    const queue = await TrackPlayer.getQueue().catch(() => get().queue);
    let updatedAny = false;
    for (let i = 0; i < queue.length; i += 1) {
      const track = queue[i];
      if (track && String(track.id) === songId) {
        await TrackPlayer.updateMetadataForTrack(i, {
          ...track,
          title: metadata.title,
          artist: metadata.artist,
          album: metadata.album,
        }).catch(() => {});
        updatedAny = true;
      }
    }
    if (updatedAny) {
      const nextQueue = await TrackPlayer.getQueue().catch(() => queue);
      const { currentTrack } = get();
      const nextCurrent =
        currentTrack && String(currentTrack.id) === songId
          ? {
              ...currentTrack,
              title: metadata.title,
              artist: metadata.artist,
              album: metadata.album,
            }
          : currentTrack;
      set({ queue: nextQueue, currentTrack: nextCurrent });
    }
  },
}));

