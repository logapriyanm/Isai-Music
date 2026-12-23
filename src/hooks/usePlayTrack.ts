import { useCallback } from 'react';
import { getDatabase } from '../database/client';
import { DbSongRow, getSongById } from '../database/songRepository';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';

export interface PlayTrackOptions {
  insertIntoCurrentQueue?: boolean;
}

export function usePlayTrack(): (
  songId: string,
  contextSongIds?: string[],
  options?: PlayTrackOptions,
) => void {
  const dbSongsById = useLibraryStore(state => state.dbSongsById);
  const songs = useLibraryStore(state => state.songs);
  const playSong = usePlayerStore(state => state.playSong);
  const playInterruptingSong = usePlayerStore(
    state => state.playInterruptingSong,
  );

  return useCallback(
    (
      songId: string,
      contextSongIds?: string[],
      options?: PlayTrackOptions,
    ) => {
      void (async () => {
        let target: DbSongRow | null = dbSongsById[songId] ?? null;
        if (!target) {
          try {
            target = await getSongById(getDatabase(), Number(songId));
          } catch {
            target = null;
          }
        }
        if (!target) {
          return;
        }
        if (
          options?.insertIntoCurrentQueue &&
          usePlayerStore.getState().queue.length > 0 &&
          usePlayerStore.getState().currentTrack
        ) {
          await playInterruptingSong(target);
          return;
        }

        const sourceIds =
          contextSongIds && contextSongIds.length > 0
            ? contextSongIds
            : songs.map(item => item.id);
        const baseQueue = sourceIds
          .map(id => dbSongsById[id])
          .filter((item): item is NonNullable<typeof item> => Boolean(item));
        const hasTarget = baseQueue.some(item => item.id === target.id);
        const contextQueue = hasTarget ? baseQueue : [target, ...baseQueue];
        await playSong(target, contextQueue);
      })();
    },
    [dbSongsById, playInterruptingSong, playSong, songs],
  );
}
