import { DatabaseExecutor } from '../src/database/client';
import {
  resetMigrationStateForTests,
  runMigrations,
} from '../src/database/migrations';
import {
  deduplicateScannedRecords,
  ScannedAudioRecord,
  syncScannedSongs,
} from '../src/database/songRepository';

function makeSong(index: number): ScannedAudioRecord {
  return {
    mediaStoreId: `ms-${index}`,
    title: `Song ${index}`,
    artist: `Artist ${index % 25}`,
    album: `Album ${index % 10}`,
    duration: 210_000 + index,
    uri: `content://media/external/audio/media/${index}`,
    artworkUri: `content://media/external/audio/albumart/${index % 10}`,
    size: 4_500_000,
    dateAdded: 1_730_000_000 + index,
  };
}

function createMockDb(existingIds: string[] = []): {
  db: DatabaseExecutor;
  txQueries: Array<{ query: string; paramCount: number }>;
} {
  const txQueries: Array<{ query: string; paramCount: number }> = [];
  const db: DatabaseExecutor = {
    execute: jest.fn(async (query: string) => {
      if (query.includes('PRAGMA user_version')) {
        return { rows: [{ user_version: 0 }], rowsAffected: 0 };
      }
      if (query.includes('SELECT mediaStoreId FROM songs')) {
        return {
          rows: existingIds.map(id => ({ mediaStoreId: id })),
          rowsAffected: 0,
        };
      }
      return { rows: [], rowsAffected: 0 };
    }),
    executeBatch: jest.fn(async () => ({ rowsAffected: 0 })),
    transaction: jest.fn(async fn => {
      await fn({
        execute: async (query, params = []) => {
          txQueries.push({ query, paramCount: params.length });
          return { rows: [], rowsAffected: 0 };
        },
      });
    }),
  };
  return { db, txQueries };
}

describe('songRepository & migrations', () => {
  beforeEach(() => {
    resetMigrationStateForTests();
  });

  test('deduplicates mediaStoreId and excludes invalid audio records', () => {
    const records: ScannedAudioRecord[] = [
      makeSong(1),
      makeSong(1), // duplicate
      { ...makeSong(2), duration: 0 }, // invalid duration
      { ...makeSong(3), size: 0 }, // invalid size
      { ...makeSong(4), uri: '' }, // missing uri
      makeSong(5),
    ];

    const cleaned = deduplicateScannedRecords(records);
    expect(cleaned.map(item => item.mediaStoreId)).toEqual(['ms-1', 'ms-5']);
  });

  test('runs initial migration and skips when already migrated', async () => {
    const { db, txQueries } = createMockDb();
    const version = await runMigrations(db);
    expect(version).toBe(6);
    expect(txQueries.length).toBeGreaterThan(10);

    const beforeCount = txQueries.length;
    await runMigrations(db);
    expect(txQueries.length).toBe(beforeCount);
  });

  test.each([100, 1000, 5200])(
    'syncs %i songs in chunked transactions and removes stale records',
    async count => {
      const scanned = Array.from({ length: count }, (_, i) => makeSong(i + 1));
      const { db, txQueries } = createMockDb(['ms-deleted-1', 'ms-deleted-2']);

      const summary = await syncScannedSongs(db, scanned);
      expect(summary.totalScanned).toBe(count);
      expect(summary.upserted).toBe(count);
      expect(summary.removed).toBe(2);

      const upsertQueries = txQueries.filter(q =>
        q.query.includes('INSERT INTO songs'),
      );
      const deleteQueries = txQueries.filter(q =>
        q.query.includes('DELETE FROM songs'),
      );

      expect(upsertQueries.length).toBe(Math.ceil(count / 80));
      expect(deleteQueries.length).toBe(1);
      for (const q of upsertQueries) {
        expect(q.paramCount).toBeLessThanOrEqual(80 * 9);
      }
    },
  );
});

