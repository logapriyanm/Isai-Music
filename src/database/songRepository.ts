import { Scalar } from '@op-engineering/op-sqlite';
import { DatabaseExecutor } from './client';
import { cleanMetadataTagText } from './tagCleaner';

export interface ScannedAudioRecord {
  mediaStoreId: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  uri: string;
  artworkUri: string;
  size: number;
  dateAdded: number;
}

export interface DbSongRow {
  id: number;
  mediaStoreId: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  uri: string;
  artworkUri: string;
  size: number;
  dateAdded: number;
  isFavorite: boolean;
}

export interface DbAlbumRow {
  album: string;
  artist: string;
  artworkUri: string;
  songCount: number;
}

export interface DbArtistRow {
  artist: string;
  albumCount: number;
  songCount: number;
}

export interface DbPlaylistRow {
  id: number;
  name: string;
  createdAt: number;
  songCount: number;
  coverUri?: string;
  collageArtworks?: string[];
}

export interface SyncSummary {
  totalScanned: number;
  upserted: number;
  removed: number;
}

const UPSERT_CHUNK_SIZE = 80;
const DELETE_CHUNK_SIZE = 400;

export function deduplicateScannedRecords(
  records: ScannedAudioRecord[],
): ScannedAudioRecord[] {
  const map = new Map<string, ScannedAudioRecord>();
  for (const rec of records) {
    if (!rec.mediaStoreId || !rec.uri || rec.duration <= 0 || rec.size <= 0) {
      continue;
    }
    if (!map.has(rec.mediaStoreId)) {
      map.set(rec.mediaStoreId, rec);
    }
  }
  return Array.from(map.values());
}

export async function syncScannedSongs(
  db: DatabaseExecutor,
  rawRecords: ScannedAudioRecord[],
): Promise<SyncSummary> {
  const autoClean = (await getSettingInDb(db, 'auto_clean_tags')) === '1';
  const uniqueRecords = deduplicateScannedRecords(rawRecords);
  const scannedIds = new Set(uniqueRecords.map(item => item.mediaStoreId));

  const existingRes = await db.execute('SELECT mediaStoreId FROM songs;');
  const staleIds: string[] = [];
  for (const row of existingRes.rows ?? []) {
    const id = String(row.mediaStoreId ?? '');
    if (id && !scannedIds.has(id)) {
      staleIds.push(id);
    }
  }

  await db.transaction(async tx => {
    for (let i = 0; i < uniqueRecords.length; i += UPSERT_CHUNK_SIZE) {
      const chunk = uniqueRecords.slice(i, i + UPSERT_CHUNK_SIZE);
      const placeholders = chunk
        .map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .join(', ');
      const params: Scalar[] = [];
      for (const item of chunk) {
        const title = autoClean
          ? cleanMetadataTagText(item.title, true)
          : item.title;
        const artist = autoClean
          ? cleanMetadataTagText(item.artist, false)
          : item.artist;
        const album = autoClean
          ? cleanMetadataTagText(item.album, false)
          : item.album;
        params.push(
          item.mediaStoreId,
          title,
          artist,
          album,
          item.duration,
          item.uri,
          item.artworkUri,
          item.size,
          item.dateAdded,
        );
      }

      await tx.execute(
        `INSERT INTO songs (
          mediaStoreId, title, artist, album, duration, uri, artworkUri, size, dateAdded
        ) VALUES ${placeholders}
        ON CONFLICT(mediaStoreId) DO UPDATE SET
          title = excluded.title,
          artist = excluded.artist,
          album = excluded.album,
          duration = excluded.duration,
          uri = excluded.uri,
          artworkUri = excluded.artworkUri,
          size = excluded.size,
          dateAdded = excluded.dateAdded;`,
        params,
      );
    }

    for (let i = 0; i < staleIds.length; i += DELETE_CHUNK_SIZE) {
      const chunk = staleIds.slice(i, i + DELETE_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      await tx.execute(
        `DELETE FROM songs WHERE mediaStoreId IN (${placeholders});`,
        chunk,
      );
    }
  });

  return {
    totalScanned: uniqueRecords.length,
    upserted: uniqueRecords.length,
    removed: staleIds.length,
  };
}

export async function getSongsPaginated(
  db: DatabaseExecutor,
  options: {
    limit?: number;
    offset?: number;
    search?: string;
    album?: string;
    artist?: string;
    actor?: string;
    musicDirector?: string;
    decadeStart?: number;
    decadeEnd?: number;
    favoritesOnly?: boolean;
    sort?: 'recent' | 'title' | 'artist';
  } = {},
): Promise<DbSongRow[]> {
  const limit = options.limit ?? 100;
  const offset = options.offset ?? 0;
  const search = options.search?.trim() ?? '';

  const conditions: string[] = [];
  const filterParams: Scalar[] = [];
  if (search) {
    conditions.push(
      '(s.title LIKE ? OR s.artist LIKE ? OR s.album LIKE ? OR COALESCE(sm.actor, \'\') LIKE ? OR COALESCE(sm.movie, \'\') LIKE ? OR COALESCE(sm.musicDirector, \'\') LIKE ? OR COALESCE(sm.moodTags, \'\') LIKE ?)',
    );
    const searchPattern = `%${search}%`;
    filterParams.push(
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
    );
  }
  if (options.album) {
    conditions.push('LOWER(s.album) = LOWER(?)');
    filterParams.push(options.album);
  }
  if (options.artist) {
    conditions.push('LOWER(s.artist) = LOWER(?)');
    filterParams.push(options.artist);
  }
  if (options.actor) {
    conditions.push('LOWER(sm.actor) LIKE ?');
    filterParams.push(`%${options.actor.toLowerCase()}%`);
  }
  if (options.musicDirector) {
    const dirPattern = `%${options.musicDirector.toLowerCase()}%`;
    conditions.push('(LOWER(sm.musicDirector) LIKE ? OR LOWER(s.artist) LIKE ?)');
    filterParams.push(dirPattern, dirPattern);
  }
  if (
    typeof options.decadeStart === 'number' &&
    typeof options.decadeEnd === 'number'
  ) {
    conditions.push('sm.releaseYear BETWEEN ? AND ?');
    filterParams.push(options.decadeStart, options.decadeEnd);
  }
  if (options.favoritesOnly) {
    conditions.push('f.songId IS NOT NULL');
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const params: Scalar[] = [...filterParams, limit, offset];

  const orderClause =
    options.sort === 'title'
      ? 'ORDER BY s.title COLLATE NOCASE ASC'
      : options.sort === 'artist'
        ? 'ORDER BY s.artist COLLATE NOCASE ASC, s.title COLLATE NOCASE ASC'
        : 'ORDER BY s.dateAdded DESC, s.title COLLATE NOCASE ASC';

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
    LEFT JOIN song_metadata sm ON sm.songId = s.id
    ${whereClause}
    ${orderClause}
    LIMIT ? OFFSET ?;`,
    params,
  );

  return (res.rows ?? []).map(row => ({
    id: Number(row.id),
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
  }));
}



export async function getSongById(
  db: DatabaseExecutor,
  songId: number,
): Promise<DbSongRow | null> {
  if (!Number.isFinite(songId)) {
    return null;
  }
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
    LEFT JOIN song_metadata sm ON sm.songId = s.id
    WHERE s.id = ?
    LIMIT 1;`,
    [songId],
  );
  const row = res.rows?.[0];
  if (!row) {
    return null;
  }
  return {
    id: Number(row.id),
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
  };
}

export async function getSongCount(db: DatabaseExecutor): Promise<number> {
  const res = await db.execute('SELECT COUNT(*) AS count FROM songs;');
  return Number(res.rows?.[0]?.count ?? 0);
}

export async function getFavoriteCount(db: DatabaseExecutor): Promise<number> {
  const res = await db.execute(
    'SELECT COUNT(*) AS count FROM favorites f INNER JOIN songs s ON s.id = f.songId;',
  );
  return Number(res.rows?.[0]?.count ?? 0);
}

export async function getPlaylistsForSong(
  db: DatabaseExecutor,
  songId: number,
): Promise<Array<{ id: number; name: string }>> {
  const res = await db.execute(
    `SELECT p.id, p.name
     FROM playlist_songs ps
     INNER JOIN playlists p ON p.id = ps.playlistId
     WHERE ps.songId = ?
     ORDER BY p.name COLLATE NOCASE ASC;`,
    [songId],
  );
  return (res.rows ?? []).map(r => ({
    id: Number(r.id),
    name: String(r.name ?? ''),
  }));
}

export async function getAlbums(db: DatabaseExecutor): Promise<DbAlbumRow[]> {
  const res = await db.execute(
    `SELECT
      album,
      MIN(artist) AS artist,
      MAX(artworkUri) AS artworkUri,
      COUNT(*) AS songCount
    FROM songs
    GROUP BY album
    ORDER BY album COLLATE NOCASE ASC;`,
  );

  return (res.rows ?? []).map(row => ({
    album: String(row.album),
    artist: String(row.artist),
    artworkUri: String(row.artworkUri ?? ''),
    songCount: Number(row.songCount),
  }));
}

export async function getArtists(db: DatabaseExecutor): Promise<DbArtistRow[]> {
  const res = await db.execute(
    `SELECT
      artist,
      COUNT(DISTINCT album) AS albumCount,
      COUNT(*) AS songCount
    FROM songs
    GROUP BY artist
    ORDER BY artist COLLATE NOCASE ASC;`,
  );

  return (res.rows ?? []).map(row => ({
    artist: String(row.artist),
    albumCount: Number(row.albumCount),
    songCount: Number(row.songCount),
  }));
}

export async function toggleFavoriteInDb(
  db: DatabaseExecutor,
  songId: number,
): Promise<boolean> {
  const existing = await db.execute(
    'SELECT songId FROM favorites WHERE songId = ?;',
    [songId],
  );
  if ((existing.rows?.length ?? 0) > 0) {
    await db.execute('DELETE FROM favorites WHERE songId = ?;', [songId]);
    return false;
  }
  await db.execute(
    'INSERT INTO favorites (songId, createdAt) VALUES (?, ?);',
    [songId, Date.now()],
  );
  return true;
}

export async function getPlaylists(
  db: DatabaseExecutor,
): Promise<DbPlaylistRow[]> {
  const [res, artRes] = await Promise.all([
    db.execute(
      `SELECT
        p.id,
        p.name,
        p.createdAt,
        p.coverUri,
        COUNT(ps.songId) AS songCount
      FROM playlists p
      LEFT JOIN playlist_songs ps ON ps.playlistId = p.id
      GROUP BY p.id
      ORDER BY p.createdAt DESC;`,
    ),
    db.execute(
      `SELECT ps.playlistId, s.artworkUri
       FROM playlist_songs ps
       INNER JOIN songs s ON s.id = ps.songId
       WHERE TRIM(s.artworkUri) != ''
       ORDER BY ps.playlistId ASC, ps.position ASC;`,
    ).catch(() => ({ rows: [] })),
  ]);

  const collageMap = new Map<number, string[]>();
  for (const row of artRes.rows ?? []) {
    const pid = Number(row.playlistId);
    const uri = String(row.artworkUri ?? '').trim();
    if (!uri) {
      continue;
    }
    const list = collageMap.get(pid) ?? [];
    if (list.length < 4 && !list.includes(uri)) {
      list.push(uri);
      collageMap.set(pid, list);
    }
  }

  return (res.rows ?? []).map(row => {
    const id = Number(row.id);
    const collage = collageMap.get(id);
    return {
      id,
      name: String(row.name),
      createdAt: Number(row.createdAt),
      songCount: Number(row.songCount),
      coverUri: String(row.coverUri ?? '') || undefined,
      ...(collage && collage.length > 0 ? { collageArtworks: collage } : {}),
    };
  });
}

export async function updatePlaylistCoverInDb(
  db: DatabaseExecutor,
  playlistId: number,
  coverUri: string,
): Promise<void> {
  await db.execute('UPDATE playlists SET coverUri = ? WHERE id = ?;', [
    coverUri,
    playlistId,
  ]);
}

export async function updateSongMetadataInDb(
  db: DatabaseExecutor,
  songId: number,
  metadata: { title: string; artist: string; album: string },
): Promise<void> {
  await db.execute(
    'UPDATE songs SET title = ?, artist = ?, album = ? WHERE id = ?;',
    [metadata.title.trim(), metadata.artist.trim(), metadata.album.trim(), songId],
  );
}

export async function deleteSongFromDb(
  db: DatabaseExecutor,
  songId: number,
): Promise<void> {
  await db.execute('DELETE FROM songs WHERE id = ?;', [songId]);
}

export async function createPlaylistInDb(
  db: DatabaseExecutor,
  name: string,
): Promise<DbPlaylistRow> {
  const createdAt = Date.now();
  const res = await db.execute(
    'INSERT INTO playlists (name, createdAt) VALUES (?, ?);',
    [name.trim(), createdAt],
  );
  return {
    id: Number(res.insertId ?? createdAt),
    name: name.trim(),
    createdAt,
    songCount: 0,
  };
}

export async function deletePlaylistInDb(
  db: DatabaseExecutor,
  playlistId: number,
): Promise<void> {
  await db.execute('DELETE FROM playlists WHERE id = ?;', [playlistId]);
}

export async function renamePlaylistInDb(
  db: DatabaseExecutor,
  playlistId: number,
  name: string,
): Promise<void> {
  await db.execute('UPDATE playlists SET name = ? WHERE id = ?;', [
    name.trim(),
    playlistId,
  ]);
}

export async function reorderPlaylistSongsInDb(
  db: DatabaseExecutor,
  playlistId: number,
  orderedSongIds: number[],
): Promise<void> {
  await db.transaction(async tx => {
    for (let i = 0; i < orderedSongIds.length; i += 1) {
      const songId = orderedSongIds[i];
      if (songId !== undefined) {
        await tx.execute(
          'UPDATE playlist_songs SET position = ? WHERE playlistId = ? AND songId = ?;',
          [i, playlistId, songId],
        );
      }
    }
  });
}

export async function getSettingInDb(
  db: DatabaseExecutor,
  key: string,
): Promise<string | null> {
  const res = await db.execute('SELECT value FROM settings WHERE key = ?;', [
    key,
  ]);
  const val = res.rows?.[0]?.value;
  return val !== undefined && val !== null ? String(val) : null;
}

export async function setSettingInDb(
  db: DatabaseExecutor,
  key: string,
  value: string,
): Promise<void> {
  await db.execute(
    `INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
    [key, value],
  );
}

export async function addSongToPlaylistInDb(
  db: DatabaseExecutor,
  playlistId: number,
  songId: number,
): Promise<void> {
  const posRes = await db.execute(
    'SELECT COALESCE(MAX(position), -1) + 1 AS nextPos FROM playlist_songs WHERE playlistId = ?;',
    [playlistId],
  );
  const nextPos = Number(posRes.rows?.[0]?.nextPos ?? 0);
  await db.execute(
    'INSERT OR IGNORE INTO playlist_songs (playlistId, songId, position) VALUES (?, ?, ?);',
    [playlistId, songId, nextPos],
  );
}

export async function removeSongFromPlaylistInDb(
  db: DatabaseExecutor,
  playlistId: number,
  songId: number,
): Promise<void> {
  await db.execute(
    'DELETE FROM playlist_songs WHERE playlistId = ? AND songId = ?;',
    [playlistId, songId],
  );
}

export async function getSongsForPlaylist(
  db: DatabaseExecutor,
  playlistId: number,
): Promise<DbSongRow[]> {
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
    FROM playlist_songs ps
    INNER JOIN songs s ON s.id = ps.songId
    LEFT JOIN favorites f ON f.songId = s.id
    WHERE ps.playlistId = ?
    ORDER BY ps.position ASC;`,
    [playlistId],
  );

  return (res.rows ?? []).map(row => ({
    id: Number(row.id),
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
  }));
}



export async function getRecentlyPlayedSongs(
  db: DatabaseExecutor,
  limit = 10,
): Promise<DbSongRow[]> {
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
    FROM recently_played rp
    INNER JOIN songs s ON s.id = rp.songId
    LEFT JOIN favorites f ON f.songId = s.id
    ORDER BY rp.playedAt DESC
    LIMIT ?;`,
    [limit],
  );

  return (res.rows ?? []).map(row => ({
    id: Number(row.id),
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
  }));
}



export async function getMostPlayedSongs(
  db: DatabaseExecutor,
  limit = 6,
): Promise<DbSongRow[]> {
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
    FROM recently_played rp
    INNER JOIN songs s ON s.id = rp.songId
    LEFT JOIN favorites f ON f.songId = s.id
    ORDER BY rp.playCount DESC, rp.playedAt DESC
    LIMIT ?;`,
    [limit],
  );

  return (res.rows ?? []).map(row => ({
    id: Number(row.id),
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
  }));
}



export async function getNeverPlayedSongs(
  db: DatabaseExecutor,
  limit = 100,
): Promise<DbSongRow[]> {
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
    LEFT JOIN recently_played rp ON rp.songId = s.id
    LEFT JOIN favorites f ON f.songId = s.id
    WHERE rp.songId IS NULL
    ORDER BY s.dateAdded DESC, s.title COLLATE NOCASE ASC
    LIMIT ?;`,
    [limit],
  );

  return (res.rows ?? []).map(row => ({
    id: Number(row.id),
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
  }));
}



export async function getTopPlayedAlbums(
  db: DatabaseExecutor,
  limit = 5,
): Promise<DbAlbumRow[]> {
  const res = await db.execute(
    `SELECT
      s.album AS album,
      MIN(s.artist) AS artist,
      MAX(s.artworkUri) AS artworkUri,
      COUNT(s.id) AS songCount,
      SUM(COALESCE(rp.playCount, 0)) AS totalPlays
    FROM songs s
    LEFT JOIN recently_played rp ON rp.songId = s.id
    GROUP BY s.album
    ORDER BY totalPlays DESC, songCount DESC, s.album COLLATE NOCASE ASC
    LIMIT ?;`,
    [limit],
  );

  return (res.rows ?? []).map(row => ({
    album: String(row.album),
    artist: String(row.artist),
    artworkUri: String(row.artworkUri ?? ''),
    songCount: Number(row.songCount),
  }));
}

export interface DbSongMetadataInput {
  songId: number;
  actor: string;
  movie: string;
  musicDirector: string;
  releaseYear: number;
  moodTags: string;
}

export async function getMetadataEnrichmentStatsInDb(
  db: DatabaseExecutor,
): Promise<{ totalSongs: number; enrichedCount: number }> {
  const totalRes = await db.execute('SELECT COUNT(*) AS cnt FROM songs;');
  const enrichedRes = await db.execute(
    'SELECT COUNT(*) AS cnt FROM song_metadata;',
  );
  return {
    totalSongs: Number(totalRes.rows?.[0]?.cnt ?? 0),
    enrichedCount: Number(enrichedRes.rows?.[0]?.cnt ?? 0),
  };
}

export async function getUnenrichedSongsInDb(
  db: DatabaseExecutor,
  limit = 40,
): Promise<Array<{ id: number; title: string; artist: string; album: string }>> {
  const res = await db.execute(
    `SELECT s.id, s.title, s.artist, s.album
     FROM songs s
     LEFT JOIN song_metadata sm ON sm.songId = s.id
     WHERE sm.songId IS NULL
     ORDER BY s.id ASC
     LIMIT ?;`,
    [limit],
  );
  return (res.rows ?? []).map(row => ({
    id: Number(row.id),
    title: String(row.title ?? ''),
    artist: String(row.artist ?? ''),
    album: String(row.album ?? ''),
  }));
}

export async function upsertSongMetadataBatchInDb(
  db: DatabaseExecutor,
  entries: DbSongMetadataInput[],
): Promise<void> {
  if (entries.length === 0) {
    return;
  }
  const now = Date.now();
  await db.transaction(async tx => {
    for (const item of entries) {
      await tx.execute(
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
          item.songId,
          item.actor.trim(),
          item.movie.trim(),
          item.musicDirector.trim(),
          Number.isFinite(item.releaseYear) ? Math.round(item.releaseYear) : 0,
          item.moodTags.trim(),
          now,
        ],
      );
    }
  });
}

export async function clearSongMetadataInDb(
  db: DatabaseExecutor,
): Promise<void> {
  await db.execute('DELETE FROM song_metadata;');
}

function expandActorSearchTerms(raw: string): string[] {
  const clean = raw
    .toLowerCase()
    .replace(/\b(movie|movies|film|films|songs|song|hits|hit|hero|actor)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const terms = new Set<string>();
  if (clean) {
    terms.add(clean);
  }
  if (/\b(ajith|ajithkumar|ajith kumar|thala|ak)\b/.test(clean)) {
    terms.add('ajith');
  }
  if (/\b(vijay|thalapathy|ilayathalapathy|joseph vijay)\b/.test(clean)) {
    terms.add('vijay');
  }
  if (/\b(rajini|rajinikanth|superstar)\b/.test(clean)) {
    terms.add('rajini');
  }
  if (/\b(kamal|kamalhaasan|kamal haasan|ulaganayagan)\b/.test(clean)) {
    terms.add('kamal');
  }
  if (/\b(suriya|surya)\b/.test(clean)) {
    terms.add('suriya');
  }
  if (/\b(simbu|silambarasan|str)\b/.test(clean)) {
    terms.add('silambarasan');
    terms.add('simbu');
  }
  if (/\b(sivakarthikeyan|sk)\b/.test(clean)) {
    terms.add('sivakarthikeyan');
  }
  return Array.from(terms).filter(Boolean);
}

export async function getSongsByActorOrMovieInDb(
  db: DatabaseExecutor,
  rawQuery: string,
  limit = 150,
): Promise<DbSongRow[]> {
  const terms = expandActorSearchTerms(rawQuery);
  if (terms.length === 0) {
    return [];
  }

  const conditions: string[] = [];
  const params: Scalar[] = [];
  for (const term of terms) {
    const like = `%${term}%`;
    conditions.push(
      '(LOWER(sm.actor) LIKE ? OR LOWER(sm.movie) LIKE ? OR LOWER(sm.musicDirector) LIKE ? OR LOWER(sm.moodTags) LIKE ? OR LOWER(s.album) LIKE ? OR LOWER(s.artist) LIKE ?)',
    );
    params.push(like, like, like, like, like, like);
  }
  params.push(limit);

  const res = await db.execute(
    `SELECT
      s.id, s.mediaStoreId, s.title, s.artist, s.album, s.duration,
      s.uri, s.artworkUri, s.size, s.dateAdded,
      CASE WHEN f.songId IS NOT NULL THEN 1 ELSE 0 END AS isFavorite
    FROM songs s
    LEFT JOIN song_metadata sm ON sm.songId = s.id
    LEFT JOIN favorites f ON f.songId = s.id
    WHERE ${conditions.join(' OR ')}
    ORDER BY s.title COLLATE NOCASE ASC
    LIMIT ?;`,
    params,
  );

  return (res.rows ?? []).map(row => ({
    id: Number(row.id),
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
  }));
}

export interface DbActorRow {
  actor: string;
  songCount: number;
  artworkUri: string;
}

export interface DbDecadeRow {
  label: string;
  startYear: number;
  endYear: number;
  songCount: number;
}

export async function getSongMetadataByIdInDb(
  db: DatabaseExecutor,
  songId: number,
): Promise<DbSongMetadataInput | null> {
  const res = await db.execute(
    `SELECT songId, actor, movie, musicDirector, releaseYear, moodTags
     FROM song_metadata
     WHERE songId = ?
     LIMIT 1;`,
    [songId],
  );
  const row = res.rows?.[0];
  if (!row) {
    return null;
  }
  return {
    songId: Number(row.songId),
    actor: String(row.actor ?? ''),
    movie: String(row.movie ?? ''),
    musicDirector: String(row.musicDirector ?? ''),
    releaseYear: Number(row.releaseYear ?? 0),
    moodTags: String(row.moodTags ?? ''),
  };
}

export async function getActorsSummaryInDb(
  db: DatabaseExecutor,
  limit = 25,
): Promise<DbActorRow[]> {
  const res = await db.execute(
    `SELECT
      sm.actor AS actor,
      COUNT(*) AS songCount,
      MAX(s.artworkUri) AS artworkUri
    FROM song_metadata sm
    INNER JOIN songs s ON s.id = sm.songId
    WHERE TRIM(sm.actor) != ''
    GROUP BY LOWER(TRIM(sm.actor))
    ORDER BY songCount DESC, actor COLLATE NOCASE ASC
    LIMIT ?;`,
    [limit],
  );
  return (res.rows ?? []).map(row => ({
    actor: String(row.actor),
    songCount: Number(row.songCount),
    artworkUri: String(row.artworkUri ?? ''),
  }));
}

export interface DbMusicDirectorRow {
  musicDirector: string;
  songCount: number;
  artworkUri: string;
}

export async function getMusicDirectorsSummaryInDb(
  db: DatabaseExecutor,
  limit = 25,
): Promise<DbMusicDirectorRow[]> {
  const res = await db.execute(
    `SELECT
      sm.musicDirector AS musicDirector,
      COUNT(*) AS songCount,
      MAX(s.artworkUri) AS artworkUri
    FROM song_metadata sm
    INNER JOIN songs s ON s.id = sm.songId
    WHERE TRIM(sm.musicDirector) != ''
    GROUP BY LOWER(TRIM(sm.musicDirector))
    ORDER BY songCount DESC, musicDirector COLLATE NOCASE ASC
    LIMIT ?;`,
    [limit],
  );
  return (res.rows ?? []).map(row => ({
    musicDirector: String(row.musicDirector),
    songCount: Number(row.songCount),
    artworkUri: String(row.artworkUri ?? ''),
  }));
}

export async function getDecadesSummaryInDb(
  db: DatabaseExecutor,
): Promise<DbDecadeRow[]> {
  const res = await db.execute(
    `SELECT
      SUM(CASE WHEN releaseYear BETWEEN 2020 AND 2029 THEN 1 ELSE 0 END) AS d2020s,
      SUM(CASE WHEN releaseYear BETWEEN 2010 AND 2019 THEN 1 ELSE 0 END) AS d2010s,
      SUM(CASE WHEN releaseYear BETWEEN 2000 AND 2009 THEN 1 ELSE 0 END) AS d2000s,
      SUM(CASE WHEN releaseYear BETWEEN 1990 AND 1999 THEN 1 ELSE 0 END) AS d90s,
      SUM(CASE WHEN releaseYear BETWEEN 1900 AND 1989 THEN 1 ELSE 0 END) AS d80s
     FROM song_metadata;`,
  );
  const row = res.rows?.[0] ?? {};
  const candidates: Array<{
    label: string;
    startYear: number;
    endYear: number;
    songCount: number;
  }> = [
    { label: '2020s', startYear: 2020, endYear: 2029, songCount: Number(row.d2020s ?? 0) },
    { label: '2010s', startYear: 2010, endYear: 2019, songCount: Number(row.d2010s ?? 0) },
    { label: '2000s', startYear: 2000, endYear: 2009, songCount: Number(row.d2000s ?? 0) },
    { label: '90s', startYear: 1990, endYear: 1999, songCount: Number(row.d90s ?? 0) },
    { label: '80s & Older', startYear: 1900, endYear: 1989, songCount: Number(row.d80s ?? 0) },
  ];
  return candidates.filter(c => c.songCount > 0);
}

export interface DbSongLyrics {
  songId: number;
  syncedLrc: string;
  plainLyrics: string;
  source: string;
}

export async function getSongLyricsInDb(
  db: DatabaseExecutor,
  songId: number,
): Promise<DbSongLyrics | null> {
  const res = await db.execute(
    `SELECT songId, syncedLrc, plainLyrics, source
     FROM song_lyrics
     WHERE songId = ?
     LIMIT 1;`,
    [songId],
  );
  const row = res.rows?.[0];
  if (!row) {
    return null;
  }
  return {
    songId: Number(row.songId),
    syncedLrc: String(row.syncedLrc ?? ''),
    plainLyrics: String(row.plainLyrics ?? ''),
    source: String(row.source ?? ''),
  };
}

export async function saveSongLyricsInDb(
  db: DatabaseExecutor,
  input: DbSongLyrics,
): Promise<void> {
  await db.execute(
    `INSERT INTO song_lyrics (songId, syncedLrc, plainLyrics, source, updatedAt)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(songId) DO UPDATE SET
       syncedLrc = excluded.syncedLrc,
       plainLyrics = excluded.plainLyrics,
       source = excluded.source,
       updatedAt = excluded.updatedAt;`,
    [
      input.songId,
      input.syncedLrc.trim(),
      input.plainLyrics.trim(),
      input.source.trim(),
      Date.now(),
    ],
  );
}

export async function getLyricsStatsInDb(
  db: DatabaseExecutor,
): Promise<{ totalSongs: number; cachedCount: number }> {
  const res = await db.execute(
    `SELECT
      (SELECT COUNT(*) FROM songs) AS totalSongs,
      (SELECT COUNT(*) FROM song_lyrics WHERE TRIM(syncedLrc) != '' OR TRIM(plainLyrics) != '') AS cachedCount;`,
  );
  const row = res.rows?.[0];
  return {
    totalSongs: Number(row?.totalSongs ?? 0),
    cachedCount: Number(row?.cachedCount ?? 0),
  };
}

export async function getSongsWithoutLyricsInDb(
  db: DatabaseExecutor,
  limit = 20,
): Promise<
  Array<{
    id: number;
    title: string;
    artist: string;
    album: string;
    uri: string;
    durationSec: number;
  }>
> {
  const res = await db.execute(
    `SELECT s.id, s.title, s.artist, s.album, s.uri, s.duration
     FROM songs s
     LEFT JOIN song_lyrics sl ON sl.songId = s.id
     WHERE sl.songId IS NULL
     ORDER BY s.id ASC
     LIMIT ?;`,
    [limit],
  );
  return (res.rows ?? []).map(row => ({
    id: Number(row.id),
    title: String(row.title ?? ''),
    artist: String(row.artist ?? ''),
    album: String(row.album ?? ''),
    uri: String(row.uri ?? ''),
    durationSec: Number(row.duration ?? 0),
  }));
}

export async function getSongPlayCountInDb(
  db: DatabaseExecutor,
  songId: number,
): Promise<number> {
  const res = await db.execute(
    'SELECT playCount FROM recently_played WHERE songId = ? LIMIT 1;',
    [songId],
  );
  return Number(res.rows?.[0]?.playCount ?? 0);
}

export async function getFilteredSongsByMetadataInDb(
  db: DatabaseExecutor,
  filter: {
    actor?: string;
    musicDirector?: string;
    decadeStart?: number;
    decadeEnd?: number;
    mood?: string;
    limit?: number;
  },
): Promise<DbSongRow[]> {
  const conditions: string[] = [];
  const params: Scalar[] = [];

  if (filter.actor?.trim()) {
    const terms = expandActorSearchTerms(filter.actor.trim());
    if (terms.length > 0) {
      const actorClauses = terms.map(() => 'LOWER(COALESCE(sm.actor, \'\')) LIKE ?');
      conditions.push(`(${actorClauses.join(' OR ')})`);
      for (const t of terms) {
        params.push(`%${t}%`);
      }
    }
  }

  if (filter.musicDirector?.trim()) {
    const dir = `%${filter.musicDirector.trim().toLowerCase()}%`;
    conditions.push(
      '(LOWER(COALESCE(sm.musicDirector, \'\')) LIKE ? OR LOWER(s.artist) LIKE ?)',
    );
    params.push(dir, dir);
  }

  if (
    typeof filter.decadeStart === 'number' &&
    typeof filter.decadeEnd === 'number'
  ) {
    conditions.push('sm.releaseYear BETWEEN ? AND ?');
    params.push(filter.decadeStart, filter.decadeEnd);
  }

  if (filter.mood?.trim()) {
    const moodLike = `%${filter.mood.trim().toLowerCase()}%`;
    conditions.push(
      '(LOWER(COALESCE(sm.moodTags, \'\')) LIKE ? OR LOWER(s.title) LIKE ? OR LOWER(s.album) LIKE ?)',
    );
    params.push(moodLike, moodLike, moodLike);
  }

  if (conditions.length === 0) {
    return [];
  }

  params.push(filter.limit ?? 100);

  const res = await db.execute(
    `SELECT
      s.id, s.mediaStoreId, s.title, s.artist, s.album, s.duration,
      s.uri, s.artworkUri, s.size, s.dateAdded,
      CASE WHEN f.songId IS NOT NULL THEN 1 ELSE 0 END AS isFavorite
    FROM songs s
    LEFT JOIN song_metadata sm ON sm.songId = s.id
    LEFT JOIN favorites f ON f.songId = s.id
    WHERE ${conditions.join(' AND ')}
    ORDER BY s.title COLLATE NOCASE ASC
    LIMIT ?;`,
    params,
  );

  return (res.rows ?? []).map(row => ({
    id: Number(row.id),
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
  }));
}

