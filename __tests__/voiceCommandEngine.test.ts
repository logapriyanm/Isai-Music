import { DatabaseExecutor } from '../src/database/client';
import { DbSongRow } from '../src/database/songRepository';
import {
  executeVoiceCommand,
  VoicePlaybackActions,
} from '../src/features/voice/commandExecutor';
import { parseVoiceCommand } from '../src/features/voice/intentParser';

const SONGS: DbSongRow[] = [
  {
    id: 1,
    mediaStoreId: 'ms-1',
    title: 'Why This Kolaveri Di',
    artist: 'Anirudh Ravichander',
    album: '3',
    duration: 260000,
    uri: 'content://media/external/audio/media/1',
    artworkUri: '',
    size: 5_000_000,
    dateAdded: 1_730_000_001,
    isFavorite: true,
  },
  {
    id: 2,
    mediaStoreId: 'ms-2',
    title: 'Arabic Kuthu',
    artist: 'Anirudh Ravichander',
    album: 'Beast',
    duration: 280000,
    uri: 'content://media/external/audio/media/2',
    artworkUri: '',
    size: 5_200_000,
    dateAdded: 1_730_000_002,
    isFavorite: true,
  },
  {
    id: 3,
    mediaStoreId: 'ms-3',
    title: 'Midnight Echoes',
    artist: 'LOGI Acoustic',
    album: 'AMOLED Sessions',
    duration: 214000,
    uri: 'content://media/external/audio/media/3',
    artworkUri: '',
    size: 4_100_000,
    dateAdded: 1_730_000_003,
    isFavorite: false,
  },
  {
    id: 4,
    mediaStoreId: 'ms-4',
    title: 'Midnight Rain',
    artist: 'LOGI Acoustic',
    album: 'AMOLED Sessions',
    duration: 220000,
    uri: 'content://media/external/audio/media/4',
    artworkUri: '',
    size: 4_200_000,
    dateAdded: 1_730_000_004,
    isFavorite: false,
  },
];

function createTestDb(songs: DbSongRow[] = SONGS): DatabaseExecutor {
  return {
    execute: jest.fn(async (query: string) => {
      if (query.includes('INNER JOIN favorites')) {
        return {
          rows: songs.filter(s => s.isFavorite).map(s => ({ ...s, isFavorite: 1 })),
          rowsAffected: 0,
        };
      }
      if (query.includes('FROM songs')) {
        return {
          rows: songs.map(s => ({ ...s, isFavorite: s.isFavorite ? 1 : 0 })),
          rowsAffected: 0,
        };
      }
      return { rows: [], rowsAffected: 0 };
    }),
    executeBatch: jest.fn(async () => ({ rowsAffected: 0 })),
    transaction: jest.fn(async () => {}),
  };
}

function createMockPlayer(): VoicePlaybackActions {
  return {
    playSong: jest.fn(async () => {}),
    pause: jest.fn(async () => {}),
    resume: jest.fn(async () => {}),
    next: jest.fn(async () => {}),
    previous: jest.fn(async () => {}),
    stop: jest.fn(async () => {}),
    toggleShuffle: jest.fn(async () => {}),
    cycleRepeat: jest.fn(async () => {}),
  };
}

describe('intentParser (English, Tamil & Tanglish - Phase 1)', () => {
  test.each([
    ['Hey LOGI Play Why This Kolaveri Di', 'PLAY_SONG', 'why this kolaveri di'],
    ['Play Anirudh songs', 'PLAY_ARTIST', 'anirudh'],
    ['Anirudh songs play pannu', 'PLAY_ARTIST', 'anirudh'],
    ['Play album Beast', 'PLAY_ALBUM', 'beast'],
    ['Play playlist Chill Mix', 'PLAY_PLAYLIST', 'chill mix'],
    ['Play my favourites', 'PLAY_FAVORITES', 'favourites'],
    ['En favourite songs podu', 'PLAY_FAVORITES', 'favourites'],
    ['Favourite songs play pannu', 'PLAY_FAVORITES', 'favourites'],
    ['Play recently added', 'PLAY_RECENTLY_ADDED', undefined],
    ['Play romantic songs', 'PLAY_BY_MOOD', 'romantic'],
    ['Melody songs podu', 'PLAY_BY_MOOD', 'melody'],
    ['Pause the music', 'PAUSE', undefined],
    ['Resume music', 'RESUME', undefined],
    ['Music stop pannu', 'STOP', undefined],
    ['Paata niruthu', 'STOP', undefined],
    ['Next song', 'NEXT', undefined],
    ['Adutha paatu podu', 'NEXT', undefined],
    ['Previous song', 'PREVIOUS', undefined],
    ['Play the song again', 'REPLAY', undefined],
    ['Thirumba play pannu', 'REPLAY', undefined],
    ['Shuffle my songs', 'SHUFFLE', undefined],
    ['Repeat one', 'REPEAT_ONE', undefined],
    ['Repeat all', 'REPEAT_ALL', undefined],
    ['Add this song to favourites', 'ADD_FAVORITE', undefined],
    ['Indha paata favourite-la add pannu', 'ADD_FAVORITE', undefined],
    ['Remove from favourites', 'REMOVE_FAVORITE', undefined],
    ['Increase volume', 'VOLUME_UP', undefined],
    ['Volume konjam korai', 'VOLUME_DOWN', undefined],
    ['Set volume to 65', 'SET_VOLUME', undefined],
    ['Set sleep timer for 20 minutes', 'SLEEP_TIMER', undefined],
    ['Search Kolaveri', 'SEARCH', 'kolaveri'],
    ['Indha song enna?', 'CURRENT_SONG', undefined],
    ['Help', 'HELP', undefined],
    ['Cancel', 'CANCEL', undefined],
  ])('parses "%s" -> %s', (input, expectedIntent, expectedEntity) => {
    const parsed = parseVoiceCommand(input);
    expect(parsed.intent).toBe(expectedIntent);
    expect(parsed.entity).toBe(expectedEntity);
  });

  test('extracts structured entities for volume, sleep timer, and version hint', () => {
    expect(parseVoiceCommand('Set volume to 75').volumeLevel).toBe(75);
    expect(parseVoiceCommand('Sleep timer 45 minutes').timerMinutes).toBe(45);
    expect(parseVoiceCommand('Play Kolaveri remix').versionHint).toBe('remix');
    expect(parseVoiceCommand('நிறுத்து').intent).toBe('STOP');
    expect(parseVoiceCommand('Hey Nancy next song').intent).toBe('NEXT');
    expect(parseVoiceCommand('Hey Nanc pause the music').intent).toBe('PAUSE');
    expect(parseVoiceCommand('Nancy play Arabic Kuthu').entity).toBe('arabic kuthu');
    expect(parseVoiceCommand('Nanc shuffle my songs').intent).toBe('SHUFFLE');
    expect(parseVoiceCommand('blair').intent).toBe('RESUME');
    expect(parseVoiceCommand('blair Arabic Kuthu').intent).toBe('PLAY_SONG');
  });
});

describe('commandExecutor', () => {
  test('fuzzy matches song title with misspelling and plays it', async () => {
    const db = createTestDb();
    const player = createMockPlayer();

    const result = await executeVoiceCommand('Play Kolavery', { db, player });
    expect(result.status).toBe('executed');
    expect(result.intent).toBe('PLAY_SONG');
    expect(player.playSong).toHaveBeenCalledWith(
      SONGS[0],
      expect.any(Array),
    );
  });

  test('plays artist songs for Tamil-English command', async () => {
    const db = createTestDb();
    const player = createMockPlayer();

    const result = await executeVoiceCommand('Anirudh songs play pannu', {
      db,
      player,
    });
    expect(result.status).toBe('executed');
    expect(result.matchedSongs?.length).toBe(2);
    expect(player.playSong).toHaveBeenCalled();
  });

  test('returns ambiguous result when multiple songs match closely', async () => {
    const db = createTestDb();
    const player = createMockPlayer();

    const result = await executeVoiceCommand('Play Midnight', { db, player });
    expect(result.status).toBe('ambiguous');
    expect(result.matchedSongs?.length).toBe(2);
    expect(player.playSong).not.toHaveBeenCalled();
  });

  test('executes favourites playlist and stop commands', async () => {
    const db = createTestDb();
    const player = createMockPlayer();

    const favRes = await executeVoiceCommand('Favourite songs play pannu', {
      db,
      player,
    });
    expect(favRes.status).toBe('executed');
    expect(favRes.matchedSongs?.length).toBe(2);

    const stopRes = await executeVoiceCommand('Music stop pannu', {
      db,
      player,
    });
    expect(stopRes.status).toBe('executed');
    expect(player.stop).toHaveBeenCalled();
  });

  test('prioritizes remix version when versionHint is remix', async () => {
    const versionSongs: DbSongRow[] = [
      ...SONGS,
      {
        id: 5,
        mediaStoreId: 'ms-5',
        title: 'Arabic Kuthu Remix',
        artist: 'Anirudh Ravichander',
        album: 'Beast',
        duration: 240000,
        uri: 'content://media/external/audio/media/5',
        artworkUri: '',
        size: 4_500_000,
        dateAdded: 1_730_000_005,
        isFavorite: false,
      },
    ];
    const db = createTestDb(versionSongs);
    const player = createMockPlayer();
    const result = await executeVoiceCommand('Play Arabic Kuthu remix', {
      db,
      player,
    });

    expect(result.status).toBe('executed');
    expect(result.matchedSongs?.[0]?.id).toBe(5);
  });

  test('executes Phase 4 playback, volume, sleep timer, and current song commands', async () => {
    const db = createTestDb();
    const player: VoicePlaybackActions = {
      ...createMockPlayer(),
      replay: jest.fn(async () => {}),
      setRepeatMode: jest.fn(async () => {}),
      setSleepTimer: jest.fn(),
      setVolumePercent: jest.fn(async p => p),
      adjustVolume: jest.fn(async () => 60),
      setCurrentFavorite: jest.fn(async () => ({
        title: 'Why This Kolaveri Di',
      })),
      getCurrentTrackInfo: jest.fn(() => ({
        title: 'Why This Kolaveri Di',
        artist: 'Anirudh Ravichander',
      })),
    };

    const replayRes = await executeVoiceCommand('Thirumba play pannu', {
      db,
      player,
    });
    expect(replayRes.status).toBe('executed');
    expect(player.replay).toHaveBeenCalled();

    const volRes = await executeVoiceCommand('Set volume to 70', { db, player });
    expect(volRes.status).toBe('executed');
    expect(player.setVolumePercent).toHaveBeenCalledWith(70);

    const timerRes = await executeVoiceCommand('Sleep timer 25 minutes', {
      db,
      player,
    });
    expect(timerRes.status).toBe('executed');
    expect(player.setSleepTimer).toHaveBeenCalledWith(25);

    const favRes = await executeVoiceCommand('Add this song to favourites', {
      db,
      player,
    });
    expect(favRes.status).toBe('executed');
    expect(player.setCurrentFavorite).toHaveBeenCalledWith(true);

    const infoRes = await executeVoiceCommand('Indha song enna?', {
      db,
      player,
    });
    expect(infoRes.status).toBe('executed');
    expect(infoRes.spokenFeedback).toContain('Why This Kolaveri Di');
  });

  test('resolves multi-turn context for "another song by this artist"', async () => {
    const db = createTestDb();
    const player = createMockPlayer();
    const res = await executeVoiceCommand(
      'Play another song by this artist',
      {
        db,
        player,
        context: {
          lastArtist: 'Anirudh Ravichander',
          lastAlbum: 'Beast',
          updatedAt: Date.now(),
        },
      },
    );

    expect(res.status).toBe('executed');
    expect(res.intent).toBe('PLAY_ARTIST');
    expect(res.matchedSongs?.length).toBe(2);
  });

  test('prompts for disambiguation when multiple songs match and resolves follow-up choice', async () => {
    const similarSongs: DbSongRow[] = [
      {
        id: 10,
        mediaStoreId: 'ms-10',
        title: 'Naan Ready',
        artist: 'Anirudh',
        album: 'Leo',
        duration: 210000,
        uri: 'content://media/external/audio/media/10',
        artworkUri: '',
        size: 3_000_000,
        dateAdded: 1_730_000_010,
        isFavorite: false,
      },
      {
        id: 11,
        mediaStoreId: 'ms-11',
        title: 'Naan Ready Acoustic',
        artist: 'Vijay',
        album: 'Leo',
        duration: 205000,
        uri: 'content://media/external/audio/media/11',
        artworkUri: '',
        size: 3_100_000,
        dateAdded: 1_730_000_011,
        isFavorite: false,
      },
      {
        id: 12,
        mediaStoreId: 'ms-12',
        title: 'Naan Ready LoFi',
        artist: 'DJ K',
        album: 'Leo Mix',
        duration: 195000,
        uri: 'content://media/external/audio/media/12',
        artworkUri: '',
        size: 2_900_000,
        dateAdded: 1_730_000_012,
        isFavorite: false,
      },
    ];
    const db = createTestDb(similarSongs);
    const player = createMockPlayer();

    const firstTurn = await executeVoiceCommand('Play Naan Ready', {
      db,
      player,
    });
    expect(firstTurn.status).toBe('ambiguous');
    expect(firstTurn.needsFollowUp).toBe(true);
    expect(firstTurn.followUpReason).toBe('disambiguation');
    expect(firstTurn.matchedSongs?.length).toBe(3);
    expect(firstTurn.spokenFeedback).toContain('Which one should I play?');

    const secondTurn = await executeVoiceCommand('second one', {
      db,
      player,
      context: {
        pendingDisambiguation: {
          candidates: firstTurn.matchedSongs ?? [],
          query: 'Play Naan Ready',
          createdAt: Date.now(),
        },
        updatedAt: Date.now(),
      },
    });
    expect(secondTurn.status).toBe('executed');
    expect(secondTurn.matchedSongs?.[0]?.id).toBe(11);
    expect(player.playSong).toHaveBeenCalledWith(
      similarSongs[1],
      firstTurn.matchedSongs,
    );

    const thirdTurnTanglish = await executeVoiceCommand('moonavathu', {
      db,
      player,
      context: {
        pendingDisambiguation: {
          candidates: firstTurn.matchedSongs ?? [],
          query: 'Play Naan Ready',
          createdAt: Date.now(),
        },
        updatedAt: Date.now(),
      },
    });
    expect(thirdTurnTanglish.status).toBe('executed');
    expect(thirdTurnTanglish.matchedSongs?.[0]?.id).toBe(12);
  });

  test('requests clarification follow-up when song is not found or command is unsupported', async () => {
    const db = createTestDb();
    const player = createMockPlayer();

    const notFoundRes = await executeVoiceCommand('Play Nonexistent Track XYZ', {
      db,
      player,
    });
    expect(notFoundRes.status).toBe('not_found');
    expect(notFoundRes.needsFollowUp).toBe(true);
    expect(notFoundRes.followUpReason).toBe('clarification');

    const unsupportedRes = await executeVoiceCommand('x', {
      db,
      player,
    });
    expect(unsupportedRes.status).toBe('unsupported');
    expect(unsupportedRes.needsFollowUp).toBe(true);
    expect(unsupportedRes.followUpReason).toBe('clarification');
  });

  test('plays when user says movie, album, or artist name without explicit keyword', async () => {
    const db = createTestDb();
    const player = createMockPlayer();

    const movieRes = await executeVoiceCommand('Play Beast movie', {
      db,
      player,
    });
    expect(movieRes.status).toBe('executed');
    expect(movieRes.matchedSongs?.[0]?.album).toBe('Beast');

    const artistRes = await executeVoiceCommand('Play Anirudh', {
      db,
      player,
    });
    expect(['executed', 'ambiguous']).toContain(artistRes.status);
    expect(artistRes.matchedSongs?.[0]?.artist).toContain('Anirudh');
  });

  test('executes ADD_TO_PLAYLIST and SET_SONG_ALIAS commands', async () => {
    const db = createTestDb();
    const player: VoicePlaybackActions = {
      ...createMockPlayer(),
      addCurrentToPlaylist: jest.fn(async name => ({
        songTitle: 'Arabic Kuthu',
        playlistName: name,
      })),
      setCurrentSongAlias: jest.fn(async alias => ({
        songTitle: 'Arabic Kuthu',
        alias,
      })),
    };

    const addPlRes = await executeVoiceCommand('Add this song to Gym Mix playlist', {
      db,
      player,
    });
    expect(addPlRes.status).toBe('executed');
    expect(addPlRes.intent).toBe('ADD_TO_PLAYLIST');
    expect(player.addCurrentToPlaylist).toHaveBeenCalledWith('gym mix');

    const aliasRes = await executeVoiceCommand('Call this song workout vibe', {
      db,
      player,
    });
    expect(aliasRes.status).toBe('executed');
    expect(aliasRes.intent).toBe('SET_SONG_ALIAS');
    expect(player.setCurrentSongAlias).toHaveBeenCalledWith('workout vibe');
  });

  test('executes voice queue commands, end-of-song sleep, and phonetic Tanglish match', async () => {
    const db = createTestDb();
    const player: VoicePlaybackActions = {
      ...createMockPlayer(),
      playNext: jest.fn(async () => {}),
      addToQueue: jest.fn(async () => {}),
      clearQueue: jest.fn(async () => {}),
      setSleepAfterCurrentTrack: jest.fn(),
    };

    const nextRes = await executeVoiceCommand('Play Arabic Kutu next', {
      db,
      player,
    });
    expect(nextRes.status).toBe('executed');
    expect(nextRes.intent).toBe('PLAY_NEXT');
    expect(player.playNext).toHaveBeenCalled();

    const queueRes = await executeVoiceCommand('Add Kolaveri to queue', {
      db,
      player,
    });
    expect(queueRes.status).toBe('executed');
    expect(queueRes.intent).toBe('ADD_TO_QUEUE');
    expect(player.addToQueue).toHaveBeenCalled();

    const clearRes = await executeVoiceCommand('Clear queue', {
      db,
      player,
    });
    expect(clearRes.status).toBe('executed');
    expect(clearRes.intent).toBe('CLEAR_QUEUE');
    expect(player.clearQueue).toHaveBeenCalled();

    const sleepEndRes = await executeVoiceCommand('Stop after this song', {
      db,
      player,
    });
    expect(sleepEndRes.status).toBe('executed');
    expect(sleepEndRes.intent).toBe('SLEEP_AFTER_SONG');
    expect(player.setSleepAfterCurrentTrack).toHaveBeenCalledWith(true);
  });

  test('handles skip this song, play next song, add to liked songs, and playlist la add pannu', async () => {
    const db = createTestDb();
    const player: VoicePlaybackActions = {
      ...createMockPlayer(),
      setCurrentFavorite: jest.fn(async () => ({ title: 'Arabic Kuthu' })),
      addCurrentToPlaylist: jest.fn(async name => ({
        songTitle: 'Arabic Kuthu',
        playlistName: name,
      })),
    };

    const skipRes = await executeVoiceCommand('skip this song', { db, player });
    expect(skipRes.status).toBe('executed');
    expect(skipRes.intent).toBe('NEXT');
    expect(player.next).toHaveBeenCalled();

    const playNextSongRes = await executeVoiceCommand('play next song', { db, player });
    expect(playNextSongRes.status).toBe('executed');
    expect(playNextSongRes.intent).toBe('NEXT');

    const likedRes = await executeVoiceCommand('add to liked songs', { db, player });
    expect(likedRes.status).toBe('executed');
    expect(likedRes.intent).toBe('ADD_FAVORITE');
    expect(player.setCurrentFavorite).toHaveBeenCalledWith(true);

    const askPlaylistRes = await executeVoiceCommand('playlist la add pannu', {
      db,
      player,
    });
    expect(askPlaylistRes.intent).toBe('ADD_TO_PLAYLIST');
    expect(askPlaylistRes.needsFollowUp).toBe(true);

    const replyPlaylistRes = await executeVoiceCommand('Gym Mix', {
      db,
      player,
      context: { pendingAction: 'add_to_playlist', updatedAt: Date.now() },
    });
    expect(replyPlaylistRes.status).toBe('executed');
    expect(replyPlaylistRes.intent).toBe('ADD_TO_PLAYLIST');
    expect(player.addCurrentToPlaylist).toHaveBeenCalledWith('Gym Mix');

    const sleepMock = jest.fn();
    const sleepPlayer: VoicePlaybackActions = {
      ...createMockPlayer(),
      setSleepTimer: sleepMock,
    };
    const sleepTimeRes = await executeVoiceCommand('set sleep time 30', {
      db,
      player: sleepPlayer,
    });
    expect(sleepTimeRes.status).toBe('executed');
    expect(sleepTimeRes.intent).toBe('SLEEP_TIMER');
    expect(sleepMock).toHaveBeenCalledWith(30);

    const sleepWordRes = await executeVoiceCommand('sleep fifteen minutes', {
      db,
      player: sleepPlayer,
    });
    expect(sleepWordRes.status).toBe('executed');
    expect(sleepMock).toHaveBeenCalledWith(15);
  });

  test('plays album via "play <album> songs" and handles shuffle on/off & loop on/off', async () => {
    const db = createTestDb();
    const setShuffleEnabled = jest.fn(async () => {});
    const setRepeatMode = jest.fn(async () => {});
    const player: VoicePlaybackActions = {
      ...createMockPlayer(),
      setShuffleEnabled,
      setRepeatMode,
    };

    const albumSongsRes = await executeVoiceCommand('Play Beast songs', {
      db,
      player,
    });
    expect(albumSongsRes.status).toBe('executed');
    expect(albumSongsRes.matchedSongs?.[0]?.album).toBe('Beast');

    const shuffleOnRes = await executeVoiceCommand('shuffle on', { db, player });
    expect(shuffleOnRes.status).toBe('executed');
    expect(setShuffleEnabled).toHaveBeenCalledWith(true);

    const shuffleOffRes = await executeVoiceCommand('shuffle off', { db, player });
    expect(shuffleOffRes.status).toBe('executed');
    expect(setShuffleEnabled).toHaveBeenCalledWith(false);

    const loopOnRes = await executeVoiceCommand('loop on', { db, player });
    expect(loopOnRes.status).toBe('executed');
    expect(setRepeatMode).toHaveBeenCalledWith('all');

    const loopOffRes = await executeVoiceCommand('loop off', { db, player });
    expect(loopOffRes.status).toBe('executed');
    expect(setRepeatMode).toHaveBeenCalledWith('off');
  });
});

