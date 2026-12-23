import { DatabaseExecutor } from './client';
import { setSettingInDb } from './songRepository';
import { cleanMetadataTagText } from './tagCleaner';
import { normalizeForMatch } from '../features/voice/commandMatcher';

export interface DuplicateSongItem {
  id: number;
  mediaStoreId: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  uri: string;
  size: number;
}

export interface DuplicateSongGroup {
  key: string;
  displayTitle: string;
  songs: DuplicateSongItem[];
}

export async function previewOrApplyTagCleanup(
  db: DatabaseExecutor,
  apply: boolean,
): Promise<{
  affectedCount: number;
  samples: Array<{ id: number; before: string; after: string }>;
}> {
  const res = await db.execute('SELECT id, title, artist, album FROM songs;');
  const updates: Array<{
    id: number;
    title: string;
    artist: string;
    album: string;
    beforeTitle: string;
  }> = [];

  for (const row of res.rows ?? []) {
    const id = Number(row.id);
    const title = String(row.title ?? '');
    const artist = String(row.artist ?? '');
    const album = String(row.album ?? '');

    const cleanedTitle = cleanMetadataTagText(title, true);
    const cleanedArtist = cleanMetadataTagText(artist, false);
    const cleanedAlbum = cleanMetadataTagText(album, false);

    if (
      cleanedTitle !== title ||
      cleanedArtist !== artist ||
      cleanedAlbum !== album
    ) {
      updates.push({
        id,
        title: cleanedTitle,
        artist: cleanedArtist,
        album: cleanedAlbum,
        beforeTitle: title,
      });
    }
  }

  if (apply && updates.length > 0) {
    for (const u of updates) {
      await db.execute(
        'UPDATE songs SET title = ?, artist = ?, album = ? WHERE id = ?;',
        [u.title, u.artist, u.album, u.id],
      );
    }
  }
  if (apply) {
    await setSettingInDb(db, 'auto_clean_tags', '1');
  }

  return {
    affectedCount: updates.length,
    samples: updates.slice(0, 6).map(u => ({
      id: u.id,
      before: u.beforeTitle,
      after: u.title,
    })),
  };
}

export async function findDuplicateSongGroups(
  db: DatabaseExecutor,
): Promise<DuplicateSongGroup[]> {
  const res = await db.execute(
    'SELECT id, mediaStoreId, title, artist, album, duration, uri, size FROM songs ORDER BY title COLLATE NOCASE ASC;',
  );
  const buckets = new Map<string, DuplicateSongItem[]>();

  for (const row of res.rows ?? []) {
    const item: DuplicateSongItem = {
      id: Number(row.id),
      mediaStoreId: String(row.mediaStoreId ?? ''),
      title: String(row.title ?? ''),
      artist: String(row.artist ?? ''),
      album: String(row.album ?? ''),
      duration: Number(row.duration ?? 0),
      uri: String(row.uri ?? ''),
      size: Number(row.size ?? 0),
    };
    const cleanTitle = cleanMetadataTagText(item.title, true);
    const norm = normalizeForMatch(cleanTitle);
    if (!norm) {
      continue;
    }
    const list = buckets.get(norm) ?? [];
    list.push(item);
    buckets.set(norm, list);
  }

  const groups: DuplicateSongGroup[] = [];
  for (const [key, items] of buckets.entries()) {
    if (items.length < 2) {
      continue;
    }
    // Keep only items that actually match duration (within 6s) with at least one other item in the bucket
    const confirmed = items.filter((a, idxA) =>
      items.some(
        (b, idxB) =>
          idxA !== idxB &&
          (a.duration === 0 ||
            b.duration === 0 ||
            Math.abs(a.duration - b.duration) <= 6),
      ),
    );
    if (confirmed.length >= 2) {
      groups.push({
        key,
        displayTitle: cleanMetadataTagText(confirmed[0]!.title, true),
        songs: confirmed,
      });
    }
  }

  return groups;
}

