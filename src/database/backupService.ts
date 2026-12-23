import { DatabaseExecutor } from './client';
import {
  normalizeForMatch,
  similarityScore,
} from '../features/voice/commandMatcher';

export interface BackupSongRef {
  mediaStoreId?: string;
  title: string;
  artist?: string;
}

export interface BackupPlaylist {
  name: string;
  songs: BackupSongRef[];
}

export interface BackupAlias {
  song: BackupSongRef;
  alias: string;
}

export interface BackupSongMetadata {
  song: BackupSongRef;
  actor: string;
  movie: string;
  musicDirector: string;
  releaseYear: number;
  moodTags: string;
}

export interface BackupSongLyrics {
  song: BackupSongRef;
  syncedLrc: string;
  plainLyrics: string;
  source: string;
}

export interface IsaiBackupPayload {
  version: number;
  exportedAt: number;
  favorites: BackupSongRef[];
  playlists: BackupPlaylist[];
  aliases: BackupAlias[];
  assistantPreferences: Array<{ key: string; value: string }>;
  songMetadata?: BackupSongMetadata[];
  songLyrics?: BackupSongLyrics[];
}

interface SongIndexEntry {
  id: number;
  mediaStoreId: string;
  title: string;
  artist: string;
  normTitle: string;
  normArtist: string;
}

export async function exportLibraryBackup(
  db: DatabaseExecutor,
): Promise<IsaiBackupPayload> {
  const [favRes, plRes, plSongsRes, aliasRes, prefRes, metaRes, lyricsRes] =
    await Promise.all([
      db.execute(
        `SELECT s.mediaStoreId, s.title, s.artist
         FROM favorites f
         INNER JOIN songs s ON s.id = f.songId
         ORDER BY f.createdAt DESC;`,
      ),
      db.execute('SELECT id, name FROM playlists ORDER BY createdAt ASC;'),
      db.execute(
        `SELECT ps.playlistId, s.mediaStoreId, s.title, s.artist
         FROM playlist_songs ps
         INNER JOIN songs s ON s.id = ps.songId
         ORDER BY ps.playlistId ASC, ps.position ASC;`,
      ),
      db.execute(
        `SELECT sa.alias, s.mediaStoreId, s.title, s.artist
         FROM song_aliases sa
         INNER JOIN songs s ON s.id = sa.songId;`,
      ),
      db.execute('SELECT key, value FROM assistant_preferences;'),
      db.execute(
        `SELECT sm.actor, sm.movie, sm.musicDirector, sm.releaseYear, sm.moodTags,
                s.mediaStoreId, s.title, s.artist
         FROM song_metadata sm
         INNER JOIN songs s ON s.id = sm.songId;`,
      ),
      db.execute(
        `SELECT sl.syncedLrc, sl.plainLyrics, sl.source,
                s.mediaStoreId, s.title, s.artist
         FROM song_lyrics sl
         INNER JOIN songs s ON s.id = sl.songId;`,
      ),
    ]);

  const favorites: BackupSongRef[] = (favRes.rows ?? []).map(r => ({
    mediaStoreId: String(r.mediaStoreId),
    title: String(r.title),
    artist: String(r.artist),
  }));

  const songsByPlId = new Map<number, BackupSongRef[]>();
  for (const r of plSongsRes.rows ?? []) {
    const pid = Number(r.playlistId);
    const list = songsByPlId.get(pid) ?? [];
    list.push({
      mediaStoreId: String(r.mediaStoreId),
      title: String(r.title),
      artist: String(r.artist),
    });
    songsByPlId.set(pid, list);
  }

  const playlists: BackupPlaylist[] = (plRes.rows ?? []).map(r => ({
    name: String(r.name),
    songs: songsByPlId.get(Number(r.id)) ?? [],
  }));

  const aliases: BackupAlias[] = (aliasRes.rows ?? []).map(r => ({
    alias: String(r.alias),
    song: {
      mediaStoreId: String(r.mediaStoreId),
      title: String(r.title),
      artist: String(r.artist),
    },
  }));

  const assistantPreferences = (prefRes.rows ?? []).map(r => ({
    key: String(r.key),
    value: String(r.value),
  }));

  const songMetadata: BackupSongMetadata[] = (metaRes.rows ?? []).map(r => ({
    song: {
      mediaStoreId: String(r.mediaStoreId),
      title: String(r.title),
      artist: String(r.artist),
    },
    actor: String(r.actor ?? ''),
    movie: String(r.movie ?? ''),
    musicDirector: String(r.musicDirector ?? ''),
    releaseYear: Number(r.releaseYear ?? 0),
    moodTags: String(r.moodTags ?? ''),
  }));

  const songLyrics: BackupSongLyrics[] = (lyricsRes.rows ?? []).map(r => ({
    song: {
      mediaStoreId: String(r.mediaStoreId),
      title: String(r.title),
      artist: String(r.artist),
    },
    syncedLrc: String(r.syncedLrc ?? ''),
    plainLyrics: String(r.plainLyrics ?? ''),
    source: String(r.source ?? ''),
  }));

  return {
    version: 2,
    exportedAt: Date.now(),
    favorites,
    playlists,
    aliases,
    assistantPreferences,
    songMetadata,
    songLyrics,
  };
}

function resolveSongId(
  ref: BackupSongRef,
  songs: SongIndexEntry[],
  byMediaId: Map<string, number>,
): number | null {
  if (ref.mediaStoreId && byMediaId.has(ref.mediaStoreId)) {
    return byMediaId.get(ref.mediaStoreId) ?? null;
  }
  const refTitle = normalizeForMatch(ref.title);
  if (!refTitle) {
    return null;
  }
  const refArtist = ref.artist ? normalizeForMatch(ref.artist) : '';

  if (refArtist) {
    const exactBoth = songs.find(
      s => s.normTitle === refTitle && s.normArtist === refArtist,
    );
    if (exactBoth) {
      return exactBoth.id;
    }
  }

  const exactTitle = songs.find(s => s.normTitle === refTitle);
  if (exactTitle) {
    return exactTitle.id;
  }

  let bestId: number | null = null;
  let bestScore = 0;
  for (const s of songs) {
    const score = similarityScore(ref.title, s.title);
    if (score >= 0.8 && score > bestScore) {
      bestScore = score;
      bestId = s.id;
    }
  }
  return bestId;
}

export async function importLibraryBackup(
  db: DatabaseExecutor,
  rawJson: string,
): Promise<{
  favoritesAdded: number;
  playlistsImported: number;
  aliasesAdded: number;
}> {
  const parsed = JSON.parse(rawJson) as Partial<IsaiBackupPayload>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup JSON format.');
  }

  const songRows = await db.execute(
    'SELECT id, mediaStoreId, title, artist FROM songs;',
  );
  const indexEntries: SongIndexEntry[] = [];
  const byMediaId = new Map<string, number>();

  for (const r of songRows.rows ?? []) {
    const id = Number(r.id);
    const mediaStoreId = String(r.mediaStoreId);
    const title = String(r.title);
    const artist = String(r.artist);
    byMediaId.set(mediaStoreId, id);
    indexEntries.push({
      id,
      mediaStoreId,
      title,
      artist,
      normTitle: normalizeForMatch(title),
      normArtist: normalizeForMatch(artist),
    });
  }

  let favoritesAdded = 0;
  const favs = Array.isArray(parsed.favorites) ? parsed.favorites : [];
  for (const ref of favs) {
    const songId = resolveSongId(ref, indexEntries, byMediaId);
    if (songId === null) {
      continue;
    }
    const exists = await db.execute(
      'SELECT 1 FROM favorites WHERE songId = ? LIMIT 1;',
      [songId],
    );
    if (exists.rows.length === 0) {
      await db.execute(
        'INSERT INTO favorites (songId, createdAt) VALUES (?, ?);',
        [songId, Date.now()],
      );
      favoritesAdded += 1;
    }
  }

  let playlistsImported = 0;
  const playlists = Array.isArray(parsed.playlists) ? parsed.playlists : [];
  for (const pl of playlists) {
    const name = String(pl.name ?? '').trim();
    if (!name) {
      continue;
    }
    const existingPl = await db.execute(
      'SELECT id FROM playlists WHERE LOWER(name) = LOWER(?) LIMIT 1;',
      [name],
    );
    let playlistId =
      existingPl.rows.length > 0 ? Number(existingPl.rows[0]?.id) : -1;
    if (playlistId < 0) {
      const insertRes = await db.execute(
        'INSERT INTO playlists (name, createdAt) VALUES (?, ?);',
        [name, Date.now()],
      );
      playlistId = Number(insertRes.insertId ?? -1);
    }
    if (playlistId < 0) {
      continue;
    }

    const maxPosRes = await db.execute(
      'SELECT COALESCE(MAX(position), -1) AS maxPos FROM playlist_songs WHERE playlistId = ?;',
      [playlistId],
    );
    let nextPos = Number(maxPosRes.rows[0]?.maxPos ?? -1) + 1;

    for (const ref of pl.songs ?? []) {
      const songId = resolveSongId(ref, indexEntries, byMediaId);
      if (songId === null) {
        continue;
      }
      const hasSong = await db.execute(
        'SELECT 1 FROM playlist_songs WHERE playlistId = ? AND songId = ? LIMIT 1;',
        [playlistId, songId],
      );
      if (hasSong.rows.length === 0) {
        await db.execute(
          'INSERT INTO playlist_songs (playlistId, songId, position) VALUES (?, ?, ?);',
          [playlistId, songId, nextPos],
        );
        nextPos += 1;
      }
    }
    playlistsImported += 1;
  }

  let aliasesAdded = 0;
  const aliases = Array.isArray(parsed.aliases) ? parsed.aliases : [];
  for (const entry of aliases) {
    const aliasText = String(entry.alias ?? '').trim();
    const normAlias = normalizeForMatch(aliasText);
    if (!normAlias || !entry.song) {
      continue;
    }
    const songId = resolveSongId(entry.song, indexEntries, byMediaId);
    if (songId === null) {
      continue;
    }
    const exists = await db.execute(
      'SELECT 1 FROM song_aliases WHERE songId = ? AND normalizedAlias = ? LIMIT 1;',
      [songId, normAlias],
    );
    if (exists.rows.length === 0) {
      await db.execute(
        'INSERT INTO song_aliases (songId, alias, normalizedAlias) VALUES (?, ?, ?);',
        [songId, aliasText, normAlias],
      );
      aliasesAdded += 1;
    }
  }

  const prefs = Array.isArray(parsed.assistantPreferences)
    ? parsed.assistantPreferences
    : [];
  for (const pref of prefs) {
    if (pref.key) {
      await db.execute(
        'INSERT OR REPLACE INTO assistant_preferences (key, value) VALUES (?, ?);',
        [String(pref.key), String(pref.value ?? '')],
      );
    }
  }

  const metadataList = Array.isArray(parsed.songMetadata)
    ? parsed.songMetadata
    : [];
  const now = Date.now();
  for (const entry of metadataList) {
    if (!entry?.song) {
      continue;
    }
    const songId = resolveSongId(entry.song, indexEntries, byMediaId);
    if (songId === null) {
      continue;
    }
    await db.execute(
      `INSERT INTO song_metadata (songId, actor, movie, musicDirector, releaseYear, moodTags, enrichedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(songId) DO UPDATE SET
         actor = excluded.actor,
         movie = excluded.movie,
         musicDirector = excluded.musicDirector,
         releaseYear = excluded.releaseYear,
         moodTags = excluded.moodTags,
         enrichedAt = excluded.enrichedAt;`,
      [
        songId,
        String(entry.actor ?? ''),
        String(entry.movie ?? ''),
        String(entry.musicDirector ?? ''),
        Number(entry.releaseYear ?? 0),
        String(entry.moodTags ?? ''),
        now,
      ],
    );
  }

  const lyricsList = Array.isArray(parsed.songLyrics) ? parsed.songLyrics : [];
  for (const entry of lyricsList) {
    if (!entry?.song) {
      continue;
    }
    const songId = resolveSongId(entry.song, indexEntries, byMediaId);
    if (songId === null) {
      continue;
    }
    await db.execute(
      `INSERT INTO song_lyrics (songId, syncedLrc, plainLyrics, source, updatedAt)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(songId) DO UPDATE SET
         syncedLrc = excluded.syncedLrc,
         plainLyrics = excluded.plainLyrics,
         source = excluded.source,
         updatedAt = excluded.updatedAt;`,
      [
        songId,
        String(entry.syncedLrc ?? ''),
        String(entry.plainLyrics ?? ''),
        String(entry.source ?? ''),
        now,
      ],
    );
  }

  return { favoritesAdded, playlistsImported, aliasesAdded };
}

