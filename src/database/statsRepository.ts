import { DatabaseExecutor } from './client';

export interface TopArtistStat {
  artist: string;
  playCount: number;
  listeningSec: number;
}

export interface TopSongStat {
  id: number;
  title: string;
  artist: string;
  album: string;
  artworkUri: string;
  playCount: number;
}

export interface MostPlayedAlbumStat {
  album: string;
  artist: string;
  artworkUri: string;
  playCount: number;
}

export interface ListeningHistoryItem {
  id: number;
  songId: number;
  title: string;
  artist: string;
  artworkUri: string;
  playedAt: number;
}

export interface DailyListeningPoint {
  dateLabel: string;
  durationSec: number;
}

export interface ListeningStats {
  totalListeningSec: number;
  totalSongsPlayed: number;
  topArtists: TopArtistStat[];
  topSongs: TopSongStat[];
  mostPlayedAlbum: MostPlayedAlbumStat | null;
  history: ListeningHistoryItem[];
  dailyDurations: DailyListeningPoint[];
  todayListeningSec: number;
  weeklyListeningSec: number;
  weeklyPlays: number;
  monthlyListeningSec: number;
  monthlyPlays: number;
  discovery: {
    uniqueSongsPlayed: number;
    totalSongs: number;
    discoveryPct: number;
    neverPlayedCount: number;
    uniqueArtistsPlayed: number;
    uniqueAlbumsPlayed: number;
  };
  wrapped: {
    topActor: string | null;
    topDirector: string | null;
    topDecade: string | null;
  };
}

export async function recordListeningSeconds(
  db: DatabaseExecutor,
  songId: number,
  durationSec: number,
): Promise<void> {
  const cleanSec = Math.max(1, Math.round(durationSec));
  await db.execute(
    'INSERT INTO listening_events (songId, durationSec, playedAt) VALUES (?, ?, ?);',
    [songId, cleanSec, Date.now()],
  );
}

function formatDayLabel(ts: number): string {
  const d = new Date(ts);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return days[d.getDay()] ?? '';
}

function startOfDayMs(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export async function getListeningStats(
  db: DatabaseExecutor,
): Promise<ListeningStats> {
  const now = Date.now();
  const todayStart = startOfDayMs(now);
  const weekStart = todayStart - 6 * 24 * 60 * 60 * 1000;
  const monthStart = todayStart - 29 * 24 * 60 * 60 * 1000;

  const [
    totalsRes,
    playsRes,
    topArtistsRes,
    topSongsRes,
    topAlbumRes,
    historyRes,
    eventsWeekRes,
    weekStatsRes,
    monthStatsRes,
    discoveryRes,
  ] = await Promise.all([
    db.execute(
      'SELECT COALESCE(SUM(durationSec), 0) AS totalSec FROM listening_events;',
    ),
    db.execute(
      'SELECT COALESCE(SUM(playCount), 0) AS totalPlays, COUNT(*) AS uniqueSongs FROM recently_played;',
    ),
    db.execute(
      `SELECT
        s.artist AS artist,
        SUM(rp.playCount) AS playCount
      FROM recently_played rp
      INNER JOIN songs s ON s.id = rp.songId
      GROUP BY s.artist
      ORDER BY playCount DESC
      LIMIT 10;`,
    ),
    db.execute(
      `SELECT
        s.id AS id,
        s.title AS title,
        s.artist AS artist,
        s.album AS album,
        s.artworkUri AS artworkUri,
        rp.playCount AS playCount
      FROM recently_played rp
      INNER JOIN songs s ON s.id = rp.songId
      ORDER BY rp.playCount DESC, rp.playedAt DESC
      LIMIT 10;`,
    ),
    db.execute(
      `SELECT
        s.album AS album,
        MIN(s.artist) AS artist,
        MAX(s.artworkUri) AS artworkUri,
        SUM(rp.playCount) AS playCount
      FROM recently_played rp
      INNER JOIN songs s ON s.id = rp.songId
      GROUP BY s.album
      ORDER BY playCount DESC
      LIMIT 1;`,
    ),
    db.execute(
      `SELECT
        rp.songId AS songId,
        s.title AS title,
        s.artist AS artist,
        s.artworkUri AS artworkUri,
        rp.playedAt AS playedAt
      FROM recently_played rp
      INNER JOIN songs s ON s.id = rp.songId
      ORDER BY rp.playedAt DESC
      LIMIT 20;`,
    ),
    db.execute(
      'SELECT durationSec, playedAt FROM listening_events WHERE playedAt >= ?;',
      [weekStart],
    ),
    db.execute(
      `SELECT
        COALESCE(SUM(durationSec), 0) AS sec,
        COUNT(*) AS plays
      FROM listening_events
      WHERE playedAt >= ?;`,
      [weekStart],
    ),
    db.execute(
      `SELECT
        COALESCE(SUM(durationSec), 0) AS sec,
        COUNT(*) AS plays
      FROM listening_events
      WHERE playedAt >= ?;`,
      [monthStart],
    ),
    db.execute(
      `SELECT
        (SELECT COUNT(*) FROM songs) AS totalSongs,
        (SELECT COUNT(DISTINCT s.artist) FROM recently_played rp INNER JOIN songs s ON s.id = rp.songId) AS uniqueArtists,
        (SELECT COUNT(DISTINCT s.album) FROM recently_played rp INNER JOIN songs s ON s.id = rp.songId) AS uniqueAlbums;`,
    ),
  ]);

  const dayBuckets = new Map<number, number>();
  for (let i = 0; i < 7; i += 1) {
    dayBuckets.set(weekStart + i * 24 * 60 * 60 * 1000, 0);
  }
  for (const row of eventsWeekRes.rows ?? []) {
    const dayKey = startOfDayMs(Number(row.playedAt ?? 0));
    if (dayBuckets.has(dayKey)) {
      dayBuckets.set(
        dayKey,
        (dayBuckets.get(dayKey) ?? 0) + Number(row.durationSec ?? 0),
      );
    }
  }

  const dailyDurations: DailyListeningPoint[] = Array.from(
    dayBuckets.entries(),
  ).map(([ts, sec]) => ({
    dateLabel: formatDayLabel(ts),
    durationSec: sec,
  }));

  const todayListeningSec = dayBuckets.get(todayStart) ?? 0;
  const totalListeningSec = Number(totalsRes.rows?.[0]?.totalSec ?? 0);
  const totalSongsPlayed = Number(playsRes.rows?.[0]?.totalPlays ?? 0);
  const uniqueSongsPlayed = Number(playsRes.rows?.[0]?.uniqueSongs ?? 0);
  const totalSongs = Number(discoveryRes.rows?.[0]?.totalSongs ?? 0);
  const uniqueArtistsPlayed = Number(
    discoveryRes.rows?.[0]?.uniqueArtists ?? 0,
  );
  const uniqueAlbumsPlayed = Number(discoveryRes.rows?.[0]?.uniqueAlbums ?? 0);

  const [topActorRes, topDirectorRes, topDecadeRes] = await Promise.all([
    db.execute(
      `SELECT sm.actor AS name, SUM(rp.playCount) AS plays
       FROM recently_played rp
       INNER JOIN song_metadata sm ON sm.songId = rp.songId
       WHERE TRIM(sm.actor) != ''
       GROUP BY LOWER(TRIM(sm.actor))
       ORDER BY plays DESC
       LIMIT 1;`,
    ).catch(() => ({ rows: [] })),
    db.execute(
      `SELECT sm.musicDirector AS name, SUM(rp.playCount) AS plays
       FROM recently_played rp
       INNER JOIN song_metadata sm ON sm.songId = rp.songId
       WHERE TRIM(sm.musicDirector) != ''
       GROUP BY LOWER(TRIM(sm.musicDirector))
       ORDER BY plays DESC
       LIMIT 1;`,
    ).catch(() => ({ rows: [] })),
    db.execute(
      `SELECT (sm.releaseYear / 10) * 10 AS decadeStart, SUM(rp.playCount) AS plays
       FROM recently_played rp
       INNER JOIN song_metadata sm ON sm.songId = rp.songId
       WHERE sm.releaseYear >= 1950
       GROUP BY decadeStart
       ORDER BY plays DESC
       LIMIT 1;`,
    ).catch(() => ({ rows: [] })),
  ]);

  const rawDecade = Number(topDecadeRes.rows?.[0]?.decadeStart ?? 0);
  const topDecadeLabel =
    rawDecade >= 2000
      ? `${rawDecade}s`
      : rawDecade >= 1950
        ? `${String(rawDecade).slice(2)}s`
        : null;

  const albumRow = topAlbumRes.rows?.[0];

  return {
    totalListeningSec,
    totalSongsPlayed,
    topArtists: (topArtistsRes.rows ?? []).map(r => ({
      artist: String(r.artist),
      playCount: Number(r.playCount),
      listeningSec: 0,
    })),
    topSongs: (topSongsRes.rows ?? []).map(r => ({
      id: Number(r.id),
      title: String(r.title),
      artist: String(r.artist),
      album: String(r.album),
      artworkUri: String(r.artworkUri ?? ''),
      playCount: Number(r.playCount),
    })),
    mostPlayedAlbum: albumRow
      ? {
          album: String(albumRow.album),
          artist: String(albumRow.artist),
          artworkUri: String(albumRow.artworkUri ?? ''),
          playCount: Number(albumRow.playCount),
        }
      : null,
    history: (historyRes.rows ?? []).map((r, idx) => ({
      id: idx,
      songId: Number(r.songId),
      title: String(r.title),
      artist: String(r.artist),
      artworkUri: String(r.artworkUri ?? ''),
      playedAt: Number(r.playedAt),
    })),
    dailyDurations,
    todayListeningSec,
    weeklyListeningSec: Number(weekStatsRes.rows?.[0]?.sec ?? 0),
    weeklyPlays: Number(weekStatsRes.rows?.[0]?.plays ?? 0),
    monthlyListeningSec: Number(monthStatsRes.rows?.[0]?.sec ?? 0),
    monthlyPlays: Number(monthStatsRes.rows?.[0]?.plays ?? 0),
    discovery: {
      uniqueSongsPlayed,
      totalSongs,
      discoveryPct:
        totalSongs > 0 ? Math.round((uniqueSongsPlayed / totalSongs) * 100) : 0,
      neverPlayedCount: Math.max(0, totalSongs - uniqueSongsPlayed),
      uniqueArtistsPlayed,
      uniqueAlbumsPlayed,
    },
    wrapped: {
      topActor: topActorRes.rows?.[0]?.name
        ? String(topActorRes.rows[0].name)
        : null,
      topDirector: topDirectorRes.rows?.[0]?.name
        ? String(topDirectorRes.rows[0].name)
        : null,
      topDecade: topDecadeLabel,
    },
  };
}

