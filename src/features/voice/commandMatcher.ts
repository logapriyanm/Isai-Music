import { DatabaseExecutor } from '../../database/client';
import { DbSongRow } from '../../database/songRepository';
import { cleanMetadataTagText } from '../../database/tagCleaner';
import { MatchedSongCandidate, TrackVersionHint } from './voiceTypes';

const TAMIL_INDEPENDENT_VOWELS: Record<string, string> = {
  '\u0B85': 'a', '\u0B86': 'aa', '\u0B87': 'i', '\u0B88': 'ee',
  '\u0B89': 'u', '\u0B8A': 'oo', '\u0B8E': 'e', '\u0B8F': 'ae',
  '\u0B90': 'ai', '\u0B92': 'o', '\u0B93': 'oo', '\u0B94': 'au',
};

const TAMIL_CONSONANTS: Record<string, string> = {
  '\u0B95': 'k', '\u0B99': 'ng', '\u0B9A': 'ch', '\u0B9C': 'j',
  '\u0B9E': 'nj', '\u0B9F': 't', '\u0BA3': 'n', '\u0BA4': 'th',
  '\u0BA8': 'n', '\u0BA9': 'n', '\u0BAA': 'p', '\u0BAE': 'm',
  '\u0BAF': 'y', '\u0BB0': 'r', '\u0BB1': 'r', '\u0BB2': 'l',
  '\u0BB3': 'l', '\u0BB4': 'zh', '\u0BB5': 'v', '\u0BB6': 'sh',
  '\u0BB7': 'sh', '\u0BB8': 's', '\u0BB9': 'h',
};

const TAMIL_VOWEL_SIGNS: Record<string, string> = {
  '\u0BBE': 'aa', '\u0BBF': 'i', '\u0BC0': 'ee', '\u0BC1': 'u',
  '\u0BC2': 'oo', '\u0BC6': 'e', '\u0BC7': 'ae', '\u0BC8': 'ai',
  '\u0BCA': 'o', '\u0BCB': 'oo', '\u0BCC': 'au',
};

function transliterateTamilToLatin(input: string): string {
  if (!/[\u0B80-\u0BFF]/.test(input)) {
    return input;
  }
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] ?? '';
    if (TAMIL_INDEPENDENT_VOWELS[ch]) {
      out += TAMIL_INDEPENDENT_VOWELS[ch];
      continue;
    }
    const cons = TAMIL_CONSONANTS[ch];
    if (cons) {
      const next = input[i + 1] ?? '';
      if (next === '\u0BCD') {
        out += cons;
        i += 1;
      } else if (TAMIL_VOWEL_SIGNS[next]) {
        out += cons + TAMIL_VOWEL_SIGNS[next];
        i += 1;
      } else {
        out += `${cons}a`;
      }
      continue;
    }
    if (ch !== '\u0BCD' && ch !== '\u0B82' && ch !== '\u0B83') {
      out += ch;
    }
  }
  return out;
}

export function normalizeForMatch(text: string): string {
  return transliterateTamilToLatin(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) {
    return n;
  }
  if (n === 0) {
    return m;
  }

  const dp: number[] = Array.from({ length: n + 1 }, (_, idx) => idx);

  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0] ?? 0;
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j] ?? 0;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(
        (dp[j] ?? 0) + 1,
        (dp[j - 1] ?? 0) + 1,
        prev + cost,
      );
      prev = temp;
    }
  }

  return dp[n] ?? 0;
}

export function phoneticNormalize(text: string): string {
  return normalizeForMatch(text)
    .replace(/aa+/g, 'a')
    .replace(/ee+/g, 'i')
    .replace(/ii+/g, 'i')
    .replace(/oo+/g, 'u')
    .replace(/uu+/g, 'u')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/bh/g, 'b')
    .replace(/kh/g, 'k')
    .replace(/ph/g, 'f')
    .replace(/zh/g, 'l')
    .replace(/sh/g, 's');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function similarityScore(query: string, target: string): number {
  const q = normalizeForMatch(query);
  const t = normalizeForMatch(target);

  if (!q || !t) {
    return 0;
  }
  if (q === t) {
    return 1;
  }
  if (q.length >= 3 && new RegExp(`\\b${escapeRegex(q)}\\b`).test(t)) {
    return 0.93;
  }
  if (q.length >= 5 && t.includes(q)) {
    return 0.85;
  }

  const pq = phoneticNormalize(query);
  const pt = phoneticNormalize(target);
  if (pq.length >= 3 && pt === pq) {
    return 0.94;
  }
  if (pq.length >= 4 && new RegExp(`\\b${escapeRegex(pq)}\\b`).test(pt)) {
    return 0.89;
  }
  if (pq.length >= 5 && pt.includes(pq)) {
    return 0.82;
  }

  const qTokens = q.split(' ').filter(Boolean);
  const tTokens = t.split(' ').filter(Boolean);
  const pqTokens = pq.split(' ').filter(Boolean);
  const ptTokens = pt.split(' ').filter(Boolean);
  const matchedTokens = qTokens.filter((tok, idx) => {
    const pTok = pqTokens[idx] ?? tok;
    return (
      tTokens.some(
        tt =>
          tt === tok ||
          (tok.length >= 4 && tt.includes(tok)) ||
          (tok.length >= 4 && levenshteinDistance(tok, tt) <= 1),
      ) ||
      ptTokens.some(
        ptt =>
          ptt === pTok ||
          (pTok.length >= 4 && levenshteinDistance(pTok, ptt) <= 1),
      )
    );
  }).length;
  const tokenScore = qTokens.length > 0 ? matchedTokens / qTokens.length : 0;

  const maxLen = Math.max(q.length, t.length);
  const dist = levenshteinDistance(q, t);
  const editScore = q.length >= 5 ? Math.max(0, 1 - dist / maxLen) : 0;

  return Math.max(tokenScore * 0.9, editScore);
}

interface SongRowWithContext extends DbSongRow {
  playCount: number;
}

function mapRow(row: Record<string, unknown>): DbSongRow {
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
    isFavorite: Number(row.isFavorite ?? 0) === 1,
  };
}

export async function loadAllSongsForMatching(
  db: DatabaseExecutor,
): Promise<SongRowWithContext[]> {
  const res = await db.execute(
    `SELECT
      s.id, s.mediaStoreId, s.title, s.artist, s.album,
      s.duration, s.uri, s.artworkUri, s.size, s.dateAdded,
      CASE WHEN f.songId IS NOT NULL THEN 1 ELSE 0 END AS isFavorite,
      COALESCE(rp.playCount, 0) AS playCount
    FROM songs s
    LEFT JOIN favorites f ON f.songId = s.id
    LEFT JOIN recently_played rp ON rp.songId = s.id;`,
  );
  return (res.rows ?? []).map(row => ({
    ...mapRow(row),
    playCount: Number(row.playCount ?? 0),
  }));
}

async function findAliasMatches(
  db: DatabaseExecutor,
  normalizedQuery: string,
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (!normalizedQuery) {
    return map;
  }
  try {
    const res = await db.execute(
      'SELECT songId, normalizedAlias FROM song_aliases WHERE normalizedAlias LIKE ?;',
      [`%${normalizedQuery}%`],
    );
    for (const row of res.rows ?? []) {
      const songId = Number(row.songId);
      const alias = String(row.normalizedAlias ?? '');
      const score = alias === normalizedQuery ? 1 : 0.9;
      const prev = map.get(songId) ?? 0;
      if (score > prev) {
        map.set(songId, score);
      }
    }
  } catch {
    // song_aliases may not exist in older mocked DBs
  }
  return map;
}

function applyVersionAndContextBoost(
  baseScore: number,
  song: SongRowWithContext,
  versionHint?: TrackVersionHint,
): number {
  let adjusted = baseScore;
  const titleNorm = normalizeForMatch(song.title);

  if (versionHint === 'remix') {
    adjusted += titleNorm.includes('remix') ? 0.08 : -0.12;
  } else if (versionHint === 'instrumental') {
    const isInst =
      titleNorm.includes('instrumental') ||
      titleNorm.includes('karaoke') ||
      titleNorm.includes('bgm');
    adjusted += isInst ? 0.08 : -0.12;
  } else if (versionHint === 'original') {
    const isAlt =
      titleNorm.includes('remix') ||
      titleNorm.includes('instrumental') ||
      titleNorm.includes('karaoke');
    adjusted += isAlt ? -0.12 : 0.05;
  }

  if (song.isFavorite) {
    adjusted += 0.03;
  }
  if (song.playCount > 0) {
    adjusted += Math.min(0.015, song.playCount * 0.002);
  }
  return Math.min(1.15, Math.max(0, adjusted));
}

export async function findMatchingSongs(
  db: DatabaseExecutor,
  query: string,
  field: 'title' | 'artist' | 'album' | 'any' = 'any',
  minScore = 0.48,
  versionHint?: TrackVersionHint,
): Promise<MatchedSongCandidate[]> {
  const normalizedQuery = normalizeForMatch(query);
  const [allSongs, aliasScores] = await Promise.all([
    loadAllSongsForMatching(db),
    findAliasMatches(db, normalizedQuery),
  ]);

  const scored: MatchedSongCandidate[] = [];

  for (const song of allSongs) {
    const cleanTitle = cleanMetadataTagText(song.title, false);
    const cleanArtist = cleanMetadataTagText(song.artist, false);
    const cleanAlbum = cleanMetadataTagText(song.album, false);
    let baseScore = 0;
    if (field === 'title') {
      baseScore = Math.max(
        similarityScore(query, cleanTitle),
        aliasScores.get(song.id) ?? 0,
      );
    } else if (field === 'artist') {
      baseScore = similarityScore(query, cleanArtist);
    } else if (field === 'album') {
      baseScore = similarityScore(query, cleanAlbum);
    } else {
      baseScore = Math.max(
        similarityScore(query, cleanTitle),
        aliasScores.get(song.id) ?? 0,
        similarityScore(query, cleanArtist) * 0.95,
        similarityScore(query, cleanAlbum) * 0.9,
      );
    }

    if (baseScore >= minScore) {
      const finalScore = applyVersionAndContextBoost(
        baseScore,
        song,
        versionHint,
      );
      const cleanSong: DbSongRow = {
        id: song.id,
        mediaStoreId: song.mediaStoreId,
        title: song.title,
        artist: song.artist,
        album: song.album,
        duration: song.duration,
        uri: song.uri,
        artworkUri: song.artworkUri,
        size: song.size,
        dateAdded: song.dateAdded,
        isFavorite: song.isFavorite,
      };
      scored.push({ song: cleanSong, score: finalScore });
    }
  }

  return scored.sort((a, b) => b.score - a.score);
}

export function isAmbiguousSongMatch(
  candidates: MatchedSongCandidate[],
): boolean {
  if (candidates.length < 2) {
    return false;
  }
  const first = candidates[0];
  const second = candidates[1];
  if (!first || !second) {
    return false;
  }
  if (first.score >= 0.95 && first.score - second.score >= 0.08) {
    return false;
  }
  return Math.abs(first.score - second.score) < 0.12;
}

export async function findFavoriteSongs(
  db: DatabaseExecutor,
): Promise<DbSongRow[]> {
  const res = await db.execute(
    `SELECT
      s.id, s.mediaStoreId, s.title, s.artist, s.album,
      s.duration, s.uri, s.artworkUri, s.size, s.dateAdded,
      1 AS isFavorite
    FROM songs s
    INNER JOIN favorites f ON f.songId = s.id
    ORDER BY f.createdAt DESC;`,
  );
  return (res.rows ?? []).map(row => mapRow(row));
}

const PLAYLIST_ALIASES: Record<string, string> = {
  iravu: 'இரவு',
  night: 'இரவு',
  sad: '🥹💔',
  broken: '🥹💔',
  love: '🤍😻',
};

export async function findPlaylistSongs(
  db: DatabaseExecutor,
  playlistNameQuery: string,
  minScore = 0.5,
): Promise<{ name: string; songs: DbSongRow[] } | null> {
  const plRes = await db.execute('SELECT id, name FROM playlists;');
  const playlists = (plRes.rows ?? []).map(row => ({
    id: Number(row.id),
    name: String(row.name),
  }));
  if (playlists.length === 0) {
    return null;
  }

  const normQuery = normalizeForMatch(playlistNameQuery);
  const aliasTarget = PLAYLIST_ALIASES[normQuery];
  const effectiveQuery = aliasTarget ?? playlistNameQuery;

  const ranked = playlists
    .map(pl => {
      if (aliasTarget && pl.name.includes(aliasTarget)) {
        return { ...pl, score: 1 };
      }
      return { ...pl, score: similarityScore(effectiveQuery, pl.name) };
    })
    .sort((a, b) => b.score - a.score);

  const best = ranked[0];
  if (!best || best.score < minScore) {
    return null;
  }

  const songsRes = await db.execute(
    `SELECT
      s.id, s.mediaStoreId, s.title, s.artist, s.album,
      s.duration, s.uri, s.artworkUri, s.size, s.dateAdded,
      CASE WHEN f.songId IS NOT NULL THEN 1 ELSE 0 END AS isFavorite
    FROM playlist_songs ps
    INNER JOIN songs s ON s.id = ps.songId
    LEFT JOIN favorites f ON f.songId = s.id
    WHERE ps.playlistId = ?
    ORDER BY ps.position ASC;`,
    [best.id],
  );

  return {
    name: best.name,
    songs: (songsRes.rows ?? []).map(row => mapRow(row)),
  };
}

export async function logVoiceCommandHistory(
  db: DatabaseExecutor,
  entry: {
    recognizedText: string;
    detectedIntent: string;
    matchedSongId?: number | null;
    executionStatus: string;
  },
): Promise<void> {
  try {
    await db.execute(
      `INSERT INTO voice_command_history (recognizedText, detectedIntent, matchedSongId, executionStatus, createdAt)
      VALUES (?, ?, ?, ?, ?);`,
      [
        entry.recognizedText,
        entry.detectedIntent,
        entry.matchedSongId ?? null,
        entry.executionStatus,
        Date.now(),
      ],
    );
  } catch {
    // Ignore logging errors on mocked DBs
  }
}

export async function addSongAlias(
  db: DatabaseExecutor,
  songId: number,
  alias: string,
): Promise<void> {
  const normalizedAlias = normalizeForMatch(alias);
  if (!normalizedAlias) {
    return;
  }
  const existing = await db.execute(
    'SELECT id FROM song_aliases WHERE songId = ? AND normalizedAlias = ? LIMIT 1;',
    [songId, normalizedAlias],
  );
  if (existing.rows.length > 0) {
    return;
  }
  await db.execute(
    'INSERT INTO song_aliases (songId, alias, normalizedAlias) VALUES (?, ?, ?);',
    [songId, alias.trim(), normalizedAlias],
  );
}

export async function getSongAliases(
  db: DatabaseExecutor,
  songId: number,
): Promise<Array<{ id: number; alias: string }>> {
  try {
    const res = await db.execute(
      'SELECT id, alias FROM song_aliases WHERE songId = ? ORDER BY id DESC;',
      [songId],
    );
    return res.rows.map(row => ({
      id: Number(row.id),
      alias: String(row.alias),
    }));
  } catch {
    return [];
  }
}

export async function removeSongAlias(
  db: DatabaseExecutor,
  aliasId: number,
): Promise<void> {
  await db.execute('DELETE FROM song_aliases WHERE id = ?;', [aliasId]);
}

export async function getAssistantPreference(
  db: DatabaseExecutor,
  key: string,
): Promise<string | null> {
  try {
    const res = await db.execute(
      'SELECT value FROM assistant_preferences WHERE key = ? LIMIT 1;',
      [key],
    );
    if (res.rows.length === 0) {
      return null;
    }
    return String(res.rows[0]?.value ?? '');
  } catch {
    return null;
  }
}

export async function setAssistantPreference(
  db: DatabaseExecutor,
  key: string,
  value: string,
): Promise<void> {
  await db.execute(
    'INSERT OR REPLACE INTO assistant_preferences (key, value) VALUES (?, ?);',
    [key, value],
  );
}

export async function addSongToNamedPlaylist(
  db: DatabaseExecutor,
  songId: number,
  playlistQuery: string,
): Promise<{ playlistId: number; playlistName: string; created: boolean } | null> {
  const cleanQuery = playlistQuery.trim();
  if (!cleanQuery) {
    return null;
  }
  const res = await db.execute('SELECT id, name FROM playlists;');
  let bestId = -1;
  let bestName = '';
  let bestScore = 0;

  for (const row of res.rows) {
    const score = similarityScore(cleanQuery, String(row.name));
    if (score > bestScore && score >= 0.5) {
      bestScore = score;
      bestId = Number(row.id);
      bestName = String(row.name);
    }
  }

  let created = false;
  if (bestId < 0) {
    const formattedName = cleanQuery
      .split(/\s+/)
      .map(w => (w[0] ? w[0].toUpperCase() + w.slice(1) : w))
      .join(' ');
    const insertRes = await db.execute(
      'INSERT INTO playlists (name, createdAt) VALUES (?, ?);',
      [formattedName, Date.now()],
    );
    bestId = Number(insertRes.insertId ?? -1);
    bestName = formattedName;
    created = true;
    if (bestId < 0) {
      return null;
    }
  }

  const existing = await db.execute(
    'SELECT 1 FROM playlist_songs WHERE playlistId = ? AND songId = ? LIMIT 1;',
    [bestId, songId],
  );
  if (existing.rows.length === 0) {
    const maxRes = await db.execute(
      'SELECT COALESCE(MAX(position), -1) AS maxPos FROM playlist_songs WHERE playlistId = ?;',
      [bestId],
    );
    const nextPos = Number(maxRes.rows[0]?.maxPos ?? -1) + 1;
    await db.execute(
      'INSERT INTO playlist_songs (playlistId, songId, position) VALUES (?, ?, ?);',
      [bestId, songId, nextPos],
    );
  }
  return { playlistId: bestId, playlistName: bestName, created };
}

export async function removeSongFromNamedPlaylist(
  db: DatabaseExecutor,
  songId: number,
  playlistQuery: string,
): Promise<{ playlistId: number; playlistName: string; removed: boolean } | null> {
  const cleanQuery = playlistQuery.trim();
  if (!cleanQuery) {
    return null;
  }
  const normQuery = normalizeForMatch(cleanQuery);
  const aliasTarget = PLAYLIST_ALIASES[normQuery];
  const effectiveQuery = aliasTarget ?? cleanQuery;

  const res = await db.execute('SELECT id, name FROM playlists;');
  let bestId = -1;
  let bestName = '';
  let bestScore = 0;

  for (const row of res.rows) {
    const name = String(row.name);
    const score =
      aliasTarget && name.includes(aliasTarget)
        ? 1
        : similarityScore(effectiveQuery, name);
    if (score > bestScore && score >= 0.5) {
      bestScore = score;
      bestId = Number(row.id);
      bestName = name;
    }
  }

  if (bestId < 0) {
    return null;
  }

  const existing = await db.execute(
    'SELECT 1 FROM playlist_songs WHERE playlistId = ? AND songId = ? LIMIT 1;',
    [bestId, songId],
  );
  if (existing.rows.length === 0) {
    return { playlistId: bestId, playlistName: bestName, removed: false };
  }

  await db.execute(
    'DELETE FROM playlist_songs WHERE playlistId = ? AND songId = ?;',
    [bestId, songId],
  );
  return { playlistId: bestId, playlistName: bestName, removed: true };
}

export async function createNamedPlaylist(
  db: DatabaseExecutor,
  playlistQuery: string,
): Promise<{ playlistId: number; playlistName: string; created: boolean } | null> {
  const cleanQuery = playlistQuery.trim();
  if (!cleanQuery) {
    return null;
  }
  const res = await db.execute('SELECT id, name FROM playlists;');
  for (const row of res.rows) {
    const name = String(row.name);
    if (normalizeForMatch(name) === normalizeForMatch(cleanQuery)) {
      return { playlistId: Number(row.id), playlistName: name, created: false };
    }
  }
  const formattedName = cleanQuery
    .split(/\s+/)
    .map(w => (w[0] ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
  const insertRes = await db.execute(
    'INSERT INTO playlists (name, createdAt) VALUES (?, ?);',
    [formattedName, Date.now()],
  );
  const id = Number(insertRes.insertId ?? -1);
  if (id < 0) {
    return null;
  }
  return { playlistId: id, playlistName: formattedName, created: true };
}

export async function findSimilarSongs(
  db: DatabaseExecutor,
  currentSongId: number,
  limit = 25,
): Promise<DbSongRow[]> {
  const curRes = await db.execute(
    'SELECT id, artist, album FROM songs WHERE id = ? LIMIT 1;',
    [currentSongId],
  );
  if (curRes.rows.length === 0) {
    return [];
  }
  const curArtist = String(curRes.rows[0]?.artist ?? '').trim();
  const curAlbum = String(curRes.rows[0]?.album ?? '').trim();
  const normArtist = normalizeForMatch(curArtist);
  const normAlbum = normalizeForMatch(curAlbum);

  const sharedPlRes = await db.execute(
    `SELECT DISTINCT ps2.songId
     FROM playlist_songs ps1
     INNER JOIN playlist_songs ps2 ON ps2.playlistId = ps1.playlistId
     WHERE ps1.songId = ? AND ps2.songId != ?;`,
    [currentSongId, currentSongId],
  );
  const sharedIds = new Set<number>(
    (sharedPlRes.rows ?? []).map(r => Number(r.songId)),
  );

  const allRes = await db.execute(
    `SELECT
      s.id, s.mediaStoreId, s.title, s.artist, s.album,
      s.duration, s.uri, s.artworkUri, s.size, s.dateAdded,
      CASE WHEN f.songId IS NOT NULL THEN 1 ELSE 0 END AS isFavorite
    FROM songs s
    LEFT JOIN favorites f ON f.songId = s.id
    WHERE s.id != ?;`,
    [currentSongId],
  );

  const scored: Array<{ song: DbSongRow; score: number }> = [];
  for (const row of allRes.rows ?? []) {
    const song = mapRow(row);
    let score = 0;
    if (sharedIds.has(song.id)) {
      score += 3;
    }
    const sArtist = normalizeForMatch(song.artist);
    const sAlbum = normalizeForMatch(song.album);
    if (
      normArtist &&
      normArtist !== 'unknown artist' &&
      sArtist &&
      (sArtist.includes(normArtist) || normArtist.includes(sArtist))
    ) {
      score += 2;
    }
    if (
      normAlbum &&
      normAlbum !== 'unknown album' &&
      sAlbum &&
      sAlbum === normAlbum
    ) {
      score += 2;
    }
    if (score > 0) {
      scored.push({ song, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(item => item.song);
}
