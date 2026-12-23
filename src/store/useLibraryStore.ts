import { create } from 'zustand';
import { getDatabase } from '../database/client';
import { runMigrations } from '../database/migrations';
import {
  addSongToPlaylistInDb,
  createPlaylistInDb,
  DbAlbumRow,
  DbArtistRow,
  DbPlaylistRow,
  DbSongRow,
  deletePlaylistInDb,
  deleteSongFromDb,
  getAlbums,
  getArtists,
  getFavoriteCount,
  getMostPlayedSongs,
  getNeverPlayedSongs,
  getPlaylists,
  getRecentlyPlayedSongs,
  getSettingInDb,
  getSongCount,
  getSongsForPlaylist,
  getSongsPaginated,
  getTopPlayedAlbums,
  removeSongFromPlaylistInDb,
  renamePlaylistInDb,
  reorderPlaylistSongsInDb,
  setSettingInDb,
  SyncSummary,
  toggleFavoriteInDb,
  updatePlaylistCoverInDb,
  updateSongMetadataInDb,
} from '../database/songRepository';
import {
  AudioFolder,
  deleteAudioFile,
  getAudioFolders,
  scanAndSyncLocalMusic,
} from '../features/scanner/mediaScannerService';
import {
  AudioPermissionStatus,
  checkAudioPermission,
  requestAudioPermission,
} from '../features/scanner/permissions';
import { Album, Artist, Song } from '../types/music';
import { usePlayerStore } from './usePlayerStore';

const PALETTE = [
  '#282218',
  '#1F1B14',
  '#241E15',
  '#1A1A1A',
  '#2A2317',
  '#202020',
];

function pickColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % PALETTE.length;
  }
  return PALETTE[Math.abs(hash) % PALETTE.length] ?? '#202020';
}

function getInitials(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return 'LM';
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

export function mapDbSongToUi(row: DbSongRow): Song {
  return {
    id: String(row.id),
    title: row.title,
    artist: row.artist,
    album: row.album,
    durationSec: Math.max(1, Math.round(row.duration / 1000)),
    artworkColor: pickColor(row.album || row.title),
    artworkInitials: getInitials(row.title),
    artworkUri: row.artworkUri || undefined,
    sizeBytes: row.size,
    uri: row.uri,
    isFavorite: row.isFavorite,
    dateAdded: new Date(row.dateAdded * 1000).toISOString().slice(0, 10),
  };
}

function mapDbAlbumToUi(row: DbAlbumRow, index: number): Album {
  return {
    id: `alb-${index}-${row.album}`,
    title: row.album,
    artist: row.artist,
    year: new Date().getFullYear(),
    songCount: row.songCount,
    artworkColor: pickColor(row.album),
    artworkInitials: getInitials(row.album),
    artworkUri: row.artworkUri || undefined,
  };
}

function mapDbArtistToUi(row: DbArtistRow, index: number): Artist {
  return {
    id: `art-${index}-${row.artist}`,
    name: row.artist,
    albumCount: row.albumCount,
    songCount: row.songCount,
    accentColor: pickColor(row.artist),
    initials: getInitials(row.artist),
  };
}

const PAGE_SIZE = 5000;

export type SongSortOrder = 'recent' | 'title' | 'artist';

interface LibraryState {
  permissionStatus: AudioPermissionStatus | 'unknown';
  isScanning: boolean;
  scanError: string | null;
  lastSyncSummary: SyncSummary | null;
  songs: Song[];
  recentlyPlayed: Song[];
  mostPlayed: Song[];
  neverPlayed: Song[];
  topPlayedAlbums: Album[];
  recentSearches: string[];
  dbSongsById: Record<string, DbSongRow>;
  albums: Album[];
  artists: Artist[];
  playlists: DbPlaylistRow[];
  searchResults: Song[];
  totalSongs: number;
  totalFavorites: number;
  hasMore: boolean;
  defaultSort: SongSortOrder;
  availableFolders: AudioFolder[];
  selectedFolders: string[];
  minDurationSec: number;
  initializeLibrary: () => Promise<void>;
  requestAndScan: () => Promise<void>;
  loadAudioFolders: () => Promise<AudioFolder[]>;
  setFolderFilter: (folders: string[], minDurationSec: number) => Promise<void>;
  loadMoreSongs: () => Promise<void>;
  searchLibrary: (query: string) => Promise<void>;
  toggleFavorite: (songId: string) => Promise<void>;
  createPlaylist: (name: string) => Promise<void>;
  deletePlaylist: (playlistId: number) => Promise<void>;
  renamePlaylist: (playlistId: number, name: string) => Promise<void>;
  updatePlaylistCover: (playlistId: number, coverUri: string) => Promise<void>;
  updateSongMetadata: (
    songId: string,
    metadata: { title: string; artist: string; album: string },
  ) => Promise<void>;
  deleteSongFromDevice: (songId: string, uri?: string) => Promise<boolean>;
  addSongToPlaylist: (playlistId: number, songId: string) => Promise<void>;
  addSongsToPlaylist: (playlistId: number, songIds: string[]) => Promise<void>;
  removeSongFromPlaylist: (playlistId: number, songId: string) => Promise<void>;
  reorderPlaylistSongs: (playlistId: number, songIds: string[]) => Promise<void>;
  fetchPlaylistSongs: (playlistId: number) => Promise<Song[]>;
  fetchFilteredSongs: (filter: {
    album?: string;
    artist?: string;
    actor?: string;
    musicDirector?: string;
    decadeStart?: number;
    decadeEnd?: number;
    favoritesOnly?: boolean;
    mode?: 'mostPlayed' | 'recentPlayed' | 'recentAdded' | 'neverPlayed';
  }) => Promise<Song[]>;
  setDefaultSort: (sort: SongSortOrder) => Promise<void>;
  addRecentSearch: (term: string) => Promise<void>;
  clearRecentSearches: () => Promise<void>;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  permissionStatus: 'unknown',
  isScanning: false,
  scanError: null,
  lastSyncSummary: null,
  songs: [],
  recentlyPlayed: [],
  mostPlayed: [],
  neverPlayed: [],
  topPlayedAlbums: [],
  recentSearches: [],
  dbSongsById: {},
  albums: [],
  artists: [],
  playlists: [],
  searchResults: [],
  totalSongs: 0,
  totalFavorites: 0,
  hasMore: false,
  defaultSort: 'recent',
  availableFolders: [],
  selectedFolders: [],
  minDurationSec: 0,

  initializeLibrary: async () => {
    try {
      const db = getDatabase();
      await runMigrations(db);
      const granted = await checkAudioPermission();
      set({ permissionStatus: granted ? 'granted' : 'denied' });

      const savedSortRow = await getSettingInDb(db, 'default_sort');
      const resolvedSort: SongSortOrder =
        savedSortRow === 'title' || savedSortRow === 'artist'
          ? savedSortRow
          : 'recent';

      const [
        rows,
        recentRows,
        mostPlayedRows,
        neverPlayedRows,
        albumRows,
        topAlbumRows,
        artistRows,
        playlistRows,
        count,
        favCount,
        savedSearches,
        savedFolders,
        savedMinDuration,
      ] = await Promise.all([
        getSongsPaginated(db, {
          limit: PAGE_SIZE,
          offset: 0,
          sort: resolvedSort,
        }),
        getRecentlyPlayedSongs(db, 10),
        getMostPlayedSongs(db, 10),
        getNeverPlayedSongs(db, 10),
        getAlbums(db),
        getTopPlayedAlbums(db, 5),
        getArtists(db),
        getPlaylists(db),
        getSongCount(db),
        getFavoriteCount(db),
        getSettingInDb(db, 'recent_searches'),
        getSettingInDb(db, 'selected_folders'),
        getSettingInDb(db, 'min_duration_sec'),
      ]);

      let parsedSearches: string[] = [];
      if (savedSearches) {
        try {
          const arr = JSON.parse(savedSearches);
          if (Array.isArray(arr)) {
            parsedSearches = arr.map(String).slice(0, 8);
          }
        } catch {
          parsedSearches = [];
        }
      }

      let parsedFolders: string[] = [];
      if (savedFolders) {
        try {
          const arr = JSON.parse(savedFolders);
          if (Array.isArray(arr)) {
            parsedFolders = arr.map(String);
          }
        } catch {
          parsedFolders = [];
        }
      }

      const parsedMinDuration = savedMinDuration
        ? Math.max(0, Number(savedMinDuration) || 0)
        : 0;

      const dbMap: Record<string, DbSongRow> = {};
      for (const r of [
        ...rows,
        ...recentRows,
        ...mostPlayedRows,
        ...neverPlayedRows,
      ]) {
        dbMap[String(r.id)] = r;
      }

      set({
        songs: rows.map(mapDbSongToUi),
        recentlyPlayed: recentRows.map(mapDbSongToUi),
        mostPlayed: mostPlayedRows.map(mapDbSongToUi),
        neverPlayed: neverPlayedRows.map(mapDbSongToUi),
        recentSearches: parsedSearches,
        dbSongsById: dbMap,
        albums: albumRows.map(mapDbAlbumToUi),
        topPlayedAlbums: topAlbumRows.map(mapDbAlbumToUi),
        artists: artistRows.map(mapDbArtistToUi),
        playlists: playlistRows,
        totalSongs: count,
        totalFavorites: favCount,
        hasMore: rows.length < count,
        defaultSort: resolvedSort,
        selectedFolders: parsedFolders,
        minDurationSec: parsedMinDuration,
      });
    } catch (err) {
      set({
        scanError:
          err instanceof Error ? err.message : 'Failed to initialize library.',
      });
    }
  },

  requestAndScan: async () => {
    if (get().isScanning) {
      return;
    }
    set({ isScanning: true, scanError: null });
    try {
      const status = await requestAudioPermission();
      set({ permissionStatus: status });
      if (status !== 'granted') {
        set({
          isScanning: false,
          scanError:
            status === 'blocked'
              ? 'Audio permission is blocked. Enable it in Android Settings.'
              : 'Audio permission is required to scan local music.',
        });
        return;
      }

      const { selectedFolders, minDurationSec } = get();
      const summary = await scanAndSyncLocalMusic({
        folders: selectedFolders,
        minDurationSec,
      });
      const db = getDatabase();
      const currentSort = get().defaultSort;
      const [rows, albumRows, artistRows, count, favCount] = await Promise.all([
        getSongsPaginated(db, { limit: PAGE_SIZE, offset: 0, sort: currentSort }),
        getAlbums(db),
        getArtists(db),
        getSongCount(db),
        getFavoriteCount(db),
      ]);

      const dbMap: Record<string, DbSongRow> = {};
      for (const r of rows) {
        dbMap[String(r.id)] = r;
      }

      set({
        isScanning: false,
        lastSyncSummary: summary,
        songs: rows.map(mapDbSongToUi),
        dbSongsById: dbMap,
        albums: albumRows.map(mapDbAlbumToUi),
        artists: artistRows.map(mapDbArtistToUi),
        totalSongs: count,
        totalFavorites: favCount,
        hasMore: rows.length < count,
      });
    } catch (err) {
      set({
        isScanning: false,
        scanError:
          err instanceof Error ? err.message : 'Local music scan failed.',
      });
    }
  },

  loadMoreSongs: async () => {
    const { hasMore, songs, totalSongs } = get();
    if (!hasMore || songs.length >= totalSongs) {
      return;
    }
    const db = getDatabase();
    const nextRows = await getSongsPaginated(db, {
      limit: PAGE_SIZE,
      offset: songs.length,
    });
    if (nextRows.length === 0) {
      set({ hasMore: false });
      return;
    }
    const merged = [...songs, ...nextRows.map(mapDbSongToUi)];
    const nextMap = { ...get().dbSongsById };
    for (const r of nextRows) {
      nextMap[String(r.id)] = r;
    }
    set({
      songs: merged,
      dbSongsById: nextMap,
      hasMore: merged.length < totalSongs,
    });
  },

  searchLibrary: async (query: string) => {
    const db = getDatabase();
    await runMigrations(db);
    const rows = await getSongsPaginated(db, {
      limit: 500,
      offset: 0,
      search: query,
    });
    set({ searchResults: rows.map(mapDbSongToUi) });
  },

  toggleFavorite: async (songId: string) => {
    const numericId = Number(songId);
    if (!Number.isFinite(numericId)) {
      return;
    }
    const db = getDatabase();
    const nextFav = await toggleFavoriteInDb(db, numericId);
    set(state => ({
      songs: state.songs.map(s =>
        s.id === songId ? { ...s, isFavorite: nextFav } : s,
      ),
      recentlyPlayed: state.recentlyPlayed.map(s =>
        s.id === songId ? { ...s, isFavorite: nextFav } : s,
      ),
      searchResults: state.searchResults.map(s =>
        s.id === songId ? { ...s, isFavorite: nextFav } : s,
      ),
      totalFavorites: Math.max(
        0,
        state.totalFavorites + (nextFav ? 1 : -1),
      ),
    }));
  },

  createPlaylist: async (name: string) => {
    if (!name.trim()) {
      return;
    }
    const db = getDatabase();
    await runMigrations(db);
    await createPlaylistInDb(db, name);
    const playlistRows = await getPlaylists(db);
    set({ playlists: playlistRows });
  },

  deletePlaylist: async (playlistId: number) => {
    const db = getDatabase();
    await deletePlaylistInDb(db, playlistId);
    const playlistRows = await getPlaylists(db);
    set({ playlists: playlistRows });
  },

  renamePlaylist: async (playlistId: number, name: string) => {
    if (!name.trim()) {
      return;
    }
    const db = getDatabase();
    await renamePlaylistInDb(db, playlistId, name);
    const playlistRows = await getPlaylists(db);
    set({ playlists: playlistRows });
  },

  updatePlaylistCover: async (playlistId: number, coverUri: string) => {
    const db = getDatabase();
    await runMigrations(db);
    await updatePlaylistCoverInDb(db, playlistId, coverUri);
    const playlistRows = await getPlaylists(db);
    set({ playlists: playlistRows });
  },

  updateSongMetadata: async (
    songId: string,
    metadata: { title: string; artist: string; album: string },
  ) => {
    const numericId = Number(songId);
    if (!Number.isFinite(numericId)) {
      return;
    }
    const db = getDatabase();
    await updateSongMetadataInDb(db, numericId, metadata);
    await usePlayerStore.getState().syncTrackMetadata(songId, metadata);
    await get().initializeLibrary();
  },

  deleteSongFromDevice: async (songId: string, uri?: string) => {
    const numericId = Number(songId);
    if (!Number.isFinite(numericId)) {
      return false;
    }
    if (uri) {
      const deleted = await deleteAudioFile(uri);
      if (!deleted) {
        return false;
      }
    }
    const db = getDatabase();
    await deleteSongFromDb(db, numericId);
    await get().initializeLibrary();
    return true;
  },

  addSongToPlaylist: async (playlistId: number, songId: string) => {
    const numericId = Number(songId);
    if (!Number.isFinite(numericId)) {
      return;
    }
    const db = getDatabase();
    await addSongToPlaylistInDb(db, playlistId, numericId);
    const playlistRows = await getPlaylists(db);
    set({ playlists: playlistRows });
  },

  addSongsToPlaylist: async (playlistId: number, songIds: string[]) => {
    const db = getDatabase();
    for (const id of songIds) {
      const numericId = Number(id);
      if (Number.isFinite(numericId)) {
        await addSongToPlaylistInDb(db, playlistId, numericId);
      }
    }
    const playlistRows = await getPlaylists(db);
    set({ playlists: playlistRows });
  },

  removeSongFromPlaylist: async (playlistId: number, songId: string) => {
    const numericId = Number(songId);
    if (!Number.isFinite(numericId)) {
      return;
    }
    const db = getDatabase();
    await removeSongFromPlaylistInDb(db, playlistId, numericId);
    const playlistRows = await getPlaylists(db);
    set({ playlists: playlistRows });
  },

  reorderPlaylistSongs: async (playlistId: number, songIds: string[]) => {
    const numericIds = songIds
      .map(id => Number(id))
      .filter(n => Number.isFinite(n));
    const db = getDatabase();
    await reorderPlaylistSongsInDb(db, playlistId, numericIds);
  },

  fetchPlaylistSongs: async (playlistId: number) => {
    const db = getDatabase();
    const rows = await getSongsForPlaylist(db, playlistId);
    const nextMap = { ...get().dbSongsById };
    for (const r of rows) {
      nextMap[String(r.id)] = r;
    }
    set({ dbSongsById: nextMap });
    return rows.map(mapDbSongToUi);
  },

  fetchFilteredSongs: async filter => {
    const db = getDatabase();
    await runMigrations(db);
    let rows: DbSongRow[];
    if (filter.mode === 'mostPlayed') {
      rows = await getMostPlayedSongs(db, 500);
    } else if (filter.mode === 'recentPlayed') {
      rows = await getRecentlyPlayedSongs(db, 500);
    } else if (filter.mode === 'neverPlayed') {
      rows = await getNeverPlayedSongs(db, 500);
    } else {
      rows = await getSongsPaginated(db, {
        limit: 5000,
        offset: 0,
        sort: get().defaultSort,
        album: filter.album,
        artist: filter.artist,
        actor: filter.actor,
        musicDirector: filter.musicDirector,
        decadeStart: filter.decadeStart,
        decadeEnd: filter.decadeEnd,
        favoritesOnly: filter.favoritesOnly,
      });
    }
    const nextMap = { ...get().dbSongsById };
    for (const r of rows) {
      nextMap[String(r.id)] = r;
    }
    set({ dbSongsById: nextMap });
    return rows.map(mapDbSongToUi);
  },

  setDefaultSort: async (sort: SongSortOrder) => {
    set({ defaultSort: sort });
    const db = getDatabase();
    await runMigrations(db);
    await setSettingInDb(db, 'default_sort', sort);
    const rows = await getSongsPaginated(db, {
      limit: PAGE_SIZE,
      offset: 0,
      sort,
    });
    set(state => {
      const nextMap = { ...state.dbSongsById };
      for (const r of rows) {
        nextMap[String(r.id)] = r;
      }
      return {
        songs: rows.map(mapDbSongToUi),
        dbSongsById: nextMap,
        hasMore: rows.length < state.totalSongs,
      };
    });
  },

  addRecentSearch: async (term: string) => {
    const clean = term.trim();
    if (!clean) {
      return;
    }
    const next = [
      clean,
      ...get().recentSearches.filter(item => item !== clean),
    ].slice(0, 8);
    set({ recentSearches: next });
    const db = getDatabase();
    await runMigrations(db);
    await setSettingInDb(db, 'recent_searches', JSON.stringify(next));
  },

  clearRecentSearches: async () => {
    set({ recentSearches: [] });
    const db = getDatabase();
    await runMigrations(db);
    await setSettingInDb(db, 'recent_searches', '[]');
  },

  loadAudioFolders: async () => {
    const folders = await getAudioFolders();
    set({ availableFolders: folders });
    return folders;
  },

  setFolderFilter: async (folders: string[], minDurationSec: number) => {
    const cleanMin = Math.max(0, minDurationSec);
    set({ selectedFolders: folders, minDurationSec: cleanMin });
    const db = getDatabase();
    await runMigrations(db);
    await Promise.all([
      setSettingInDb(db, 'selected_folders', JSON.stringify(folders)),
      setSettingInDb(db, 'min_duration_sec', String(cleanMin)),
    ]);
    await get().requestAndScan();
  },
}));

