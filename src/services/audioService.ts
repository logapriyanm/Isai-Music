import TrackPlayer, {
  AppKilledPlaybackBehavior,
  Capability,
  RepeatMode as RNTPRepeatMode,
  Track,
} from 'react-native-track-player';
import { DbSongRow } from '../database/songRepository';
import { RepeatMode } from '../types/music';

let isInitialized = false;

function mapRepeatMode(mode: RepeatMode): RNTPRepeatMode {
  switch (mode) {
    case 'one':
      return RNTPRepeatMode.Track;
    case 'all':
      return RNTPRepeatMode.Queue;
    case 'off':
    default:
      return RNTPRepeatMode.Off;
  }
}

export function songRowToTrack(song: DbSongRow): Track {
  return {
    id: String(song.id),
    url: song.uri,
    title: song.title,
    artist: song.artist,
    album: song.album,
    duration: Math.max(0, song.duration / 1000),
    artwork: song.artworkUri ? song.artworkUri : undefined,
  };
}

export async function setupPlayer(): Promise<boolean> {
  if (isInitialized) {
    return true;
  }

  try {
    await TrackPlayer.setupPlayer({
      autoHandleInterruptions: true,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (!message.includes('already been initialized')) {
      throw err;
    }
  }

  await TrackPlayer.updateOptions({
    android: {
      appKilledPlaybackBehavior:
        AppKilledPlaybackBehavior.StopPlaybackAndRemoveNotification,
      alwaysPauseOnInterruption: true,
    },
    capabilities: [
      Capability.Play,
      Capability.Pause,
      Capability.SkipToNext,
      Capability.SkipToPrevious,
      Capability.SeekTo,
      Capability.Stop,
    ],
    notificationCapabilities: [
      Capability.Play,
      Capability.Pause,
      Capability.SkipToNext,
      Capability.SkipToPrevious,
      Capability.SeekTo,
    ],
    compactCapabilities: [
      Capability.Play,
      Capability.Pause,
      Capability.SkipToNext,
    ],
    progressUpdateEventInterval: 1,
  });

  isInitialized = true;
  return true;
}

export async function playSong(song: DbSongRow): Promise<void> {
  await setupPlayer();
  await TrackPlayer.reset();
  await TrackPlayer.add(songRowToTrack(song));
  await TrackPlayer.play();
}

export async function playQueue(
  songs: DbSongRow[],
  startIndex = 0,
): Promise<void> {
  if (songs.length === 0) {
    return;
  }
  await setupPlayer();
  await TrackPlayer.reset();
  await TrackPlayer.add(songs.map(songRowToTrack));
  const safeIndex = Math.max(0, Math.min(startIndex, songs.length - 1));
  if (safeIndex > 0) {
    await TrackPlayer.skip(safeIndex);
  }
  await TrackPlayer.play();
}

export async function pause(): Promise<void> {
  await TrackPlayer.pause();
}

export async function resume(): Promise<void> {
  await TrackPlayer.play();
}

export async function next(): Promise<void> {
  await TrackPlayer.skipToNext();
}

export async function previous(): Promise<void> {
  await TrackPlayer.skipToPrevious();
}

export async function seekTo(seconds: number): Promise<void> {
  await TrackPlayer.seekTo(Math.max(0, seconds));
}

export function shuffleItems<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = copy[i];
    const swap = copy[j];
    if (temp !== undefined && swap !== undefined) {
      copy[i] = swap;
      copy[j] = temp;
    }
  }
  return copy;
}

export async function setShuffle(
  enabled: boolean,
  originalTracks?: Track[],
): Promise<Track[]> {
  const queue = await TrackPlayer.getQueue();
  if (queue.length <= 1) {
    return queue;
  }

  const activeIndex = await TrackPlayer.getActiveTrackIndex();
  const safeActiveIndex =
    activeIndex !== undefined && activeIndex >= 0 && activeIndex < queue.length
      ? activeIndex
      : 0;
  const currentTrack = queue[safeActiveIndex];
  const currentId = currentTrack ? String(currentTrack.id) : '';

  let nextUpcoming: Track[];
  if (enabled) {
    const remaining = queue.filter((_, idx) => idx !== safeActiveIndex);
    nextUpcoming = shuffleItems(remaining);
  } else if (originalTracks && originalTracks.length > 0) {
    const origIdx = originalTracks.findIndex(t => String(t.id) === currentId);
    if (origIdx >= 0) {
      nextUpcoming = [
        ...originalTracks.slice(origIdx + 1),
        ...originalTracks.slice(0, origIdx),
      ];
    } else {
      nextUpcoming = originalTracks.filter(t => String(t.id) !== currentId);
    }
  } else {
    return queue;
  }

  const removeIndices: number[] = [];
  for (let i = 0; i < queue.length; i += 1) {
    if (i !== safeActiveIndex) {
      removeIndices.push(i);
    }
  }
  if (removeIndices.length > 0) {
    await TrackPlayer.remove(removeIndices);
  }
  if (nextUpcoming.length > 0) {
    await TrackPlayer.add(nextUpcoming);
  }
  return TrackPlayer.getQueue();
}

export async function setRepeatMode(mode: RepeatMode): Promise<void> {
  await TrackPlayer.setRepeatMode(mapRepeatMode(mode));
}

export async function getCurrentTrack(): Promise<Track | undefined> {
  return TrackPlayer.getActiveTrack();
}

export function resetPlayerSetupForTests(): void {
  isInitialized = false;
}

