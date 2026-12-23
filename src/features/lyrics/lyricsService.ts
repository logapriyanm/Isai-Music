import { NativeModules } from 'react-native';
import { DatabaseExecutor } from '../../database/client';
import {
  DbSongLyrics,
  getLyricsStatsInDb,
  getSongLyricsInDb,
  getSongsWithoutLyricsInDb,
  saveSongLyricsInDb,
} from '../../database/songRepository';
import { cleanMetadataTagText } from '../../database/tagCleaner';

export interface LyricLine {
  timeSec: number | null;
  text: string;
}

export interface LyricsResult {
  lines: LyricLine[];
  isSynced: boolean;
  source: string;
}

const LRC_TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const GEMINI_LYRICS_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.0-flash',
];

export function parseLrc(lrcText: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const rawLine of lrcText.split(/\r?\n/)) {
    const matches = Array.from(rawLine.matchAll(LRC_TIMESTAMP_RE));
    if (matches.length === 0) {
      continue;
    }
    const text = rawLine.replace(LRC_TIMESTAMP_RE, '').trim();
    if (!text) {
      continue;
    }
    for (const m of matches) {
      const mins = Number(m[1] ?? 0);
      const secs = Number(m[2] ?? 0);
      const fracRaw = m[3] ?? '0';
      const frac =
        fracRaw.length === 3
          ? Number(fracRaw) / 1000
          : fracRaw.length === 2
            ? Number(fracRaw) / 100
            : Number(fracRaw) / 10;
      const timeSec = mins * 60 + secs + frac;
      lines.push({ timeSec, text });
    }
  }
  lines.sort((a, b) => (a.timeSec ?? 0) - (b.timeSec ?? 0));
  return lines;
}

function toLyricsResult(row: DbSongLyrics): LyricsResult | null {
  if (row.syncedLrc.trim()) {
    const parsed = parseLrc(row.syncedLrc);
    if (parsed.length > 0) {
      return { lines: parsed, isSynced: true, source: row.source || 'synced' };
    }
  }
  if (row.plainLyrics.trim()) {
    const plainLines = row.plainLyrics
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean)
      .map(text => ({ timeSec: null, text }));
    if (plainLines.length > 0) {
      return {
        lines: plainLines,
        isSynced: false,
        source: row.source || 'plain',
      };
    }
  }
  return null;
}

async function fetchFromLrcLib(options: {
  title: string;
  artist: string;
  album: string;
  durationSec?: number;
}): Promise<{ syncedLrc: string; plainLyrics: string } | null> {
  const cleanTitle = cleanMetadataTagText(options.title, true);
  const cleanArtist = cleanMetadataTagText(options.artist, false);
  const cleanAlbum = cleanMetadataTagText(options.album, false);

  const params = new URLSearchParams();
  params.set('track_name', cleanTitle);
  if (cleanArtist && cleanArtist.toLowerCase() !== 'unknown artist') {
    params.set('artist_name', cleanArtist);
  }
  if (cleanAlbum && cleanAlbum.toLowerCase() !== 'unknown album') {
    params.set('album_name', cleanAlbum);
  }
  if (options.durationSec && options.durationSec > 10) {
    params.set('duration', String(Math.round(options.durationSec)));
  }

  try {
    const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      headers: { 'User-Agent': 'IsaiMusicPlayer/1.0' },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        syncedLyrics?: string;
        plainLyrics?: string;
      };
      if (data.syncedLyrics || data.plainLyrics) {
        return {
          syncedLrc: data.syncedLyrics ?? '',
          plainLyrics: data.plainLyrics ?? '',
        };
      }
    }
    // Fallback to lrclib search endpoint by title
    const searchParams = new URLSearchParams();
    searchParams.set('q', `${cleanTitle} ${cleanArtist !== 'Unknown Artist' ? cleanArtist : ''}`.trim());
    const searchRes = await fetch(
      `https://lrclib.net/api/search?${searchParams.toString()}`,
      { headers: { 'User-Agent': 'IsaiMusicPlayer/1.0' } },
    );
    if (searchRes.ok) {
      const list = (await searchRes.json()) as Array<{
        syncedLyrics?: string;
        plainLyrics?: string;
      }>;
      const best =
        list.find(item => Boolean(item.syncedLyrics)) ??
        list.find(item => Boolean(item.plainLyrics));
      if (best) {
        return {
          syncedLrc: best.syncedLyrics ?? '',
          plainLyrics: best.plainLyrics ?? '',
        };
      }
    }
  } catch {
    // offline or network error
  }
  return null;
}

export async function getLyricsForSong(
  db: DatabaseExecutor,
  song: {
    id: number;
    title: string;
    artist: string;
    album: string;
    uri: string;
    durationSec?: number;
  },
): Promise<LyricsResult | null> {
  const cached = await getSongLyricsInDb(db, song.id);
  if (cached) {
    const res = toLyricsResult(cached);
    if (res) {
      return res;
    }
  }

  // 1. Check local .lrc file on device
  try {
    const mod = NativeModules.MediaScanner as
      | {
          readLocalLrcForAudio?: (
            uri: string,
            title: string,
          ) => Promise<string | null>;
        }
      | undefined;
    const localLrc = await mod?.readLocalLrcForAudio?.(song.uri, song.title);
    if (localLrc && localLrc.trim()) {
      const row: DbSongLyrics = {
        songId: song.id,
        syncedLrc: localLrc,
        plainLyrics: '',
        source: 'Local .lrc',
      };
      await saveSongLyricsInDb(db, row);
      const parsed = toLyricsResult(row);
      if (parsed) {
        return parsed;
      }
    }
  } catch {
    // ignore local read error
  }

  // 2. Check LRCLIB online
  const lrcLib = await fetchFromLrcLib({
    title: song.title,
    artist: song.artist,
    album: song.album,
    durationSec: song.durationSec,
  });
  if (lrcLib) {
    const row: DbSongLyrics = {
      songId: song.id,
      syncedLrc: lrcLib.syncedLrc,
      plainLyrics: lrcLib.plainLyrics,
      source: lrcLib.syncedLrc ? 'LRCLIB Synced' : 'LRCLIB',
    };
    await saveSongLyricsInDb(db, row);
    return toLyricsResult(row);
  }

  return null;
}

export async function fetchLyricsWithGemini(
  db: DatabaseExecutor,
  apiKey: string,
  song: { id: number; title: string; artist: string; album: string },
): Promise<LyricsResult | null> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return null;
  }
  const cleanTitle = cleanMetadataTagText(song.title, true);
  const cleanArtist = cleanMetadataTagText(song.artist, false);
  const cleanAlbum = cleanMetadataTagText(song.album, false);

  const prompt = [
    `Provide the accurate song lyrics for "${cleanTitle}"`,
    cleanArtist ? `by ${cleanArtist}` : '',
    cleanAlbum ? `from ${cleanAlbum}` : '',
    '(Tamil/Tanglish or English as originally sung). Return plain lyrics line by line without extra commentary. If unknown, reply ONLY: NOT_FOUND.',
  ]
    .filter(Boolean)
    .join(' ');

  for (const model of GEMINI_LYRICS_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2 },
          }),
        },
      );
      if (res.status === 404) {
        continue;
      }
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text =
        data.candidates?.[0]?.content?.parts
          ?.map(p => p.text ?? '')
          .join('')
          .trim() ?? '';
      if (!text || text === 'NOT_FOUND' || text.length < 20) {
        return null;
      }
      const row: DbSongLyrics = {
        songId: song.id,
        syncedLrc: '',
        plainLyrics: text,
        source: 'Gemini AI',
      };
      await saveSongLyricsInDb(db, row);
      return toLyricsResult(row);
    } catch {
      // try next model
    }
  }
  return null;
}

export async function runBatchLyricsDownload(options: {
  db: DatabaseExecutor;
  shouldStop?: () => boolean;
  onProgress?: (stats: { totalSongs: number; cachedCount: number; checkedCount: number }) => void;
}): Promise<{
  totalSongs: number;
  cachedCount: number;
  checkedCount: number;
  stoppedEarly: boolean;
}> {
  const { db, shouldStop, onProgress } = options;
  let checkedCount = 0;
  let stoppedEarly = false;

  while (true) {
    if (shouldStop?.()) {
      stoppedEarly = true;
      break;
    }
    const batch = await getSongsWithoutLyricsInDb(db, 15);
    if (batch.length === 0) {
      break;
    }
    for (const song of batch) {
      if (shouldStop?.()) {
        stoppedEarly = true;
        break;
      }
      const found = await getLyricsForSong(db, song);
      if (!found) {
        // Store checked marker so re-runs skip already-checked tracks
        await saveSongLyricsInDb(db, {
          songId: song.id,
          syncedLrc: '',
          plainLyrics: '',
          source: 'checked_none',
        });
      }
      checkedCount += 1;
      if (checkedCount % 5 === 0) {
        const stats = await getLyricsStatsInDb(db);
        onProgress?.({ ...stats, checkedCount });
      }
    }
    const stats = await getLyricsStatsInDb(db);
    onProgress?.({ ...stats, checkedCount });
  }

  const finalStats = await getLyricsStatsInDb(db);
  return { ...finalStats, checkedCount, stoppedEarly };
}

