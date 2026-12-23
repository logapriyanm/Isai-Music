import { DatabaseExecutor } from './client';

export interface Migration {
  version: number;
  statements: string[];
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    statements: [
      'PRAGMA foreign_keys = ON;',
      `CREATE TABLE IF NOT EXISTS songs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        mediaStoreId TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        artist TEXT NOT NULL,
        album TEXT NOT NULL,
        duration REAL NOT NULL,
        uri TEXT NOT NULL,
        artworkUri TEXT NOT NULL DEFAULT '',
        size INTEGER NOT NULL DEFAULT 0,
        dateAdded INTEGER NOT NULL DEFAULT 0
      );`,
      `CREATE TABLE IF NOT EXISTS playlists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        createdAt INTEGER NOT NULL
      );`,
      `CREATE TABLE IF NOT EXISTS playlist_songs (
        playlistId INTEGER NOT NULL,
        songId INTEGER NOT NULL,
        position INTEGER NOT NULL,
        PRIMARY KEY (playlistId, songId),
        FOREIGN KEY (playlistId) REFERENCES playlists(id) ON DELETE CASCADE,
        FOREIGN KEY (songId) REFERENCES songs(id) ON DELETE CASCADE
      );`,
      `CREATE TABLE IF NOT EXISTS favorites (
        songId INTEGER PRIMARY KEY,
        createdAt INTEGER NOT NULL,
        FOREIGN KEY (songId) REFERENCES songs(id) ON DELETE CASCADE
      );`,
      `CREATE TABLE IF NOT EXISTS recently_played (
        songId INTEGER PRIMARY KEY,
        playedAt INTEGER NOT NULL,
        playCount INTEGER NOT NULL DEFAULT 1,
        FOREIGN KEY (songId) REFERENCES songs(id) ON DELETE CASCADE
      );`,
      `CREATE TABLE IF NOT EXISTS playback_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        currentSongId INTEGER,
        position REAL NOT NULL DEFAULT 0,
        queue TEXT NOT NULL DEFAULT '[]',
        shuffleEnabled INTEGER NOT NULL DEFAULT 0,
        repeatMode TEXT NOT NULL DEFAULT 'off'
      );`,
      `CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );`,
      'CREATE INDEX IF NOT EXISTS idx_songs_media_store_id ON songs(mediaStoreId);',
      'CREATE INDEX IF NOT EXISTS idx_songs_title ON songs(title COLLATE NOCASE);',
      'CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist COLLATE NOCASE);',
      'CREATE INDEX IF NOT EXISTS idx_songs_album ON songs(album COLLATE NOCASE);',
      'CREATE INDEX IF NOT EXISTS idx_songs_date_added ON songs(dateAdded DESC);',
      'CREATE INDEX IF NOT EXISTS idx_playlist_songs_order ON playlist_songs(playlistId, position);',
      'CREATE INDEX IF NOT EXISTS idx_recently_played_at ON recently_played(playedAt DESC);',
    ],
  },
  {
    version: 2,
    statements: [
      "ALTER TABLE playlists ADD COLUMN coverUri TEXT NOT NULL DEFAULT '';",
    ],
  },
  {
    version: 3,
    statements: [
      `CREATE TABLE IF NOT EXISTS listening_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        songId INTEGER NOT NULL,
        durationSec INTEGER NOT NULL,
        playedAt INTEGER NOT NULL,
        FOREIGN KEY (songId) REFERENCES songs(id) ON DELETE CASCADE
      );`,
      'CREATE INDEX IF NOT EXISTS idx_listening_events_played_at ON listening_events(playedAt DESC);',
    ],
  },
  {
    version: 4,
    statements: [
      `CREATE TABLE IF NOT EXISTS voice_command_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recognizedText TEXT NOT NULL,
        detectedIntent TEXT NOT NULL,
        matchedSongId INTEGER,
        executionStatus TEXT NOT NULL,
        createdAt INTEGER NOT NULL
      );`,
      'CREATE INDEX IF NOT EXISTS idx_voice_history_created ON voice_command_history(createdAt DESC);',
      `CREATE TABLE IF NOT EXISTS assistant_preferences (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );`,
      `CREATE TABLE IF NOT EXISTS song_aliases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        songId INTEGER NOT NULL,
        alias TEXT NOT NULL,
        normalizedAlias TEXT NOT NULL,
        FOREIGN KEY (songId) REFERENCES songs(id) ON DELETE CASCADE
      );`,
      'CREATE INDEX IF NOT EXISTS idx_song_aliases_norm ON song_aliases(normalizedAlias);',
    ],
  },
  {
    version: 5,
    statements: [
      `CREATE TABLE IF NOT EXISTS song_metadata (
        songId INTEGER PRIMARY KEY,
        actor TEXT NOT NULL DEFAULT '',
        movie TEXT NOT NULL DEFAULT '',
        musicDirector TEXT NOT NULL DEFAULT '',
        releaseYear INTEGER NOT NULL DEFAULT 0,
        moodTags TEXT NOT NULL DEFAULT '',
        enrichedAt INTEGER NOT NULL,
        FOREIGN KEY (songId) REFERENCES songs(id) ON DELETE CASCADE
      );`,
      'CREATE INDEX IF NOT EXISTS idx_song_metadata_actor ON song_metadata(actor COLLATE NOCASE);',
      'CREATE INDEX IF NOT EXISTS idx_song_metadata_movie ON song_metadata(movie COLLATE NOCASE);',
      'CREATE INDEX IF NOT EXISTS idx_song_metadata_director ON song_metadata(musicDirector COLLATE NOCASE);',
    ],
  },
  {
    version: 6,
    statements: [
      `CREATE TABLE IF NOT EXISTS song_lyrics (
        songId INTEGER PRIMARY KEY,
        syncedLrc TEXT NOT NULL DEFAULT '',
        plainLyrics TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT '',
        updatedAt INTEGER NOT NULL,
        FOREIGN KEY (songId) REFERENCES songs(id) ON DELETE CASCADE
      );`,
    ],
  },
];

let migrated = false;

export async function runMigrations(
  db: DatabaseExecutor,
  force = false,
): Promise<number> {
  if (migrated && !force) {
    return MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0;
  }

  const versionRes = await db.execute('PRAGMA user_version;');
  const currentVersion = Number(versionRes.rows?.[0]?.user_version ?? 0);

  let appliedVersion = currentVersion;
  for (const migration of MIGRATIONS) {
    if (migration.version > currentVersion) {
      await db.transaction(async tx => {
        for (const stmt of migration.statements) {
          await tx.execute(stmt);
        }
        await tx.execute(`PRAGMA user_version = ${migration.version};`);
      });
      appliedVersion = migration.version;
    }
  }

  migrated = true;
  return appliedVersion;
}

export function resetMigrationStateForTests(): void {
  migrated = false;
}

