import { DatabaseExecutor } from './client';
import { RepeatMode } from '../types/music';
import { DbSongRow } from './songRepository';

export interface PersistedPlaybackState {
  currentSongId: number | null;
  position: number;
  queueIds: number[];
  shuffleEnabled: boolean;
  repeatMode: RepeatMode;
}

export async function savePlaybackState(
  db: DatabaseExecutor,
  state: PersistedPlaybackState,
): Promise<void> {
  await db.execute(
    `INSERT INTO playback_state (
      id, currentSongId, position, queue, shuffleEnabled, repeatMode
    ) VALUES (1, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      currentSongId = excluded.currentSongId,
      position = excluded.position,
      queue = excluded.queue,
      shuffleEnabled = excluded.shuffleEnabled,
      repeatMode = excluded.repeatMode;`,
    [
      state.currentSongId,
      state.position,
      JSON.stringify(state.queueIds),
      state.shuffleEnabled ? 1 : 0,
      state.repeatMode,
    ],
  );
}

export async function loadPlaybackState(
  db: DatabaseExecutor,
): Promise<PersistedPlaybackState | null> {
  const res = await db.execute(
    'SELECT currentSongId, position, queue, shuffleEnabled, repeatMode FROM playback_state WHERE id = 1;',
  );
  const row = res.rows?.[0];
  if (!row) {
    return null;
  }

  let queueIds: number[] = [];
  try {
    const parsed = JSON.parse(String(row.queue ?? '[]'));
    if (Array.isArray(parsed)) {
      queueIds = parsed
        .map(v => Number(v))
        .filter(n => Number.isFinite(n) && n > 0);
    }
  } catch {
    queueIds = [];
  }

  const rawRepeat = String(row.repeatMode ?? 'off');
  const repeatMode: RepeatMode =
    rawRepeat === 'all' || rawRepeat === 'one' ? rawRepeat : 'off';

  return {
    currentSongId:
      row.currentSongId !== null && row.currentSongId !== undefined
        ? Number(row.currentSongId)
        : null,
    position: Number(row.position ?? 0),
    queueIds,
    shuffleEnabled: Number(row.shuffleEnabled ?? 0) === 1,
    repeatMode,
  };
}

export async function recordSongPlay(
  db: DatabaseExecutor,
  songId: number,
): Promise<void> {
  await db.execute(
    `INSERT INTO recently_played (songId, playedAt, playCount)
    VALUES (?, ?, 1)
    ON CONFLICT(songId) DO UPDATE SET
      playedAt = excluded.playedAt,
      playCount = recently_played.playCount + 1;`,
    [songId, Date.now()],
  );
}

export async function getSongsByIds(
  db: DatabaseExecutor,
  ids: number[],
): Promise<DbSongRow[]> {
  if (ids.length === 0) {
    return [];
  }
  const placeholders = ids.map(() => '?').join(', ');
  const res = await db.execute(
    `SELECT
      s.id,
      s.mediaStoreId,
      s.title,
      s.artist,
      s.album,
      s.duration,
      s.uri,
      s.artworkUri,
      s.size,
      s.dateAdded,
      CASE WHEN f.songId IS NOT NULL THEN 1 ELSE 0 END AS isFavorite
    FROM songs s
    LEFT JOIN favorites f ON f.songId = s.id
    WHERE s.id IN (${placeholders});`,
    ids,
  );

  const byId = new Map<number, DbSongRow>();
  for (const row of res.rows ?? []) {
    const id = Number(row.id);
    byId.set(id, {
      id,
      mediaStoreId: String(row.mediaStoreId),
      title: String(row.title),
      artist: String(row.artist),
      album: String(row.album),
      duration: Number(row.duration),
      uri: String(row.uri),
      artworkUri: String(row.artworkUri ?? ''),
      size: Number(row.size),
      dateAdded: Number(row.dateAdded),
      isFavorite: Number(row.isFavorite) === 1,
    });
  }

  return ids
    .map(id => byId.get(id))
    .filter((item): item is DbSongRow => Boolean(item));
}

