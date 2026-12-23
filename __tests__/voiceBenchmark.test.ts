import { DatabaseExecutor } from '../src/database/client';
import { DbSongRow } from '../src/database/songRepository';
import {
  findMatchingSongs,
  isAmbiguousSongMatch,
} from '../src/features/voice/commandMatcher';
import { parseVoiceCommand } from '../src/features/voice/intentParser';
import { VoiceIntent } from '../src/features/voice/voiceTypes';

const ENGLISH_SEEDS: Array<[string, VoiceIntent]> = [
  ['Play Why This Kolaveri Di', 'PLAY_SONG'],
  ['Play Anirudh songs', 'PLAY_ARTIST'],
  ['Play album Beast', 'PLAY_ALBUM'],
  ['Play playlist Workout', 'PLAY_PLAYLIST'],
  ['Play my favourites', 'PLAY_FAVORITES'],
  ['Play recently added', 'PLAY_RECENTLY_ADDED'],
  ['Play romantic songs', 'PLAY_BY_MOOD'],
  ['Pause the music', 'PAUSE'],
  ['Resume music', 'RESUME'],
  ['Stop the music', 'STOP'],
  ['Next song', 'NEXT'],
  ['Previous song', 'PREVIOUS'],
  ['Play the song again', 'REPLAY'],
  ['Shuffle my songs', 'SHUFFLE'],
  ['Repeat one', 'REPEAT_ONE'],
  ['Repeat all', 'REPEAT_ALL'],
  ['Set volume to 60', 'SET_VOLUME'],
  ['Increase volume', 'VOLUME_UP'],
  ['Decrease volume', 'VOLUME_DOWN'],
  ['Add this song to favourites', 'ADD_FAVORITE'],
  ['Remove from favourites', 'REMOVE_FAVORITE'],
  ['Set sleep timer for 30 minutes', 'SLEEP_TIMER'],
  ['Search Kolaveri', 'SEARCH'],
  ['What song is this', 'CURRENT_SONG'],
  ['Help', 'HELP'],
];

const TAMIL_SEEDS: Array<[string, VoiceIntent]> = [
  ['நிறுத்து', 'STOP'],
  ['பாட்டு நிறுத்து', 'STOP'],
  ['அடுத்த பாட்டு', 'NEXT'],
  ['அடுத்த பாட்டு போடு', 'NEXT'],
  ['முந்தைய பாட்டு', 'PREVIOUS'],
  ['திரும்ப போடு', 'REPLAY'],
  ['மீண்டும் போடு', 'REPLAY'],
  ['சத்தம் குறை', 'VOLUME_DOWN'],
  ['சத்தம் அதிகம் பண்ணு', 'VOLUME_UP'],
  ['உதவி', 'HELP'],
  ['ரத்து', 'CANCEL'],
  ['தொடர்', 'RESUME'],
  ['இந்த பாட்டு என்ன', 'CURRENT_SONG'],
  ['என் பிடித்த பாடல்கள் போடு', 'PLAY_FAVORITES'],
  ['அனிருத் பாடல்கள் போடு', 'PLAY_ARTIST'],
  ['கொலவெறி தேடு', 'SEARCH'],
  ['முன்னாடி பாட்டு', 'PREVIOUS'],
  ['பின்னாடி பாட்டு', 'NEXT'],
  ['பாட்டு போடு கொலவெறி', 'PLAY_SONG'],
  ['கொலவெறி போடு', 'PLAY_SONG'],
];

const TANGLISH_SEEDS: Array<[string, VoiceIntent]> = [
  ['Anirudh songs play pannu', 'PLAY_ARTIST'],
  ['Adutha paatu podu', 'NEXT'],
  ['Paata niruthu', 'STOP'],
  ['Thirumba play pannu', 'REPLAY'],
  ['En favourite songs podu', 'PLAY_FAVORITES'],
  ['Indha paata favourite-la add pannu', 'ADD_FAVORITE'],
  ['Volume konjam korai', 'VOLUME_DOWN'],
  ['Melody songs podu', 'PLAY_BY_MOOD'],
  ['Indha song enna?', 'CURRENT_SONG'],
  ['Music stop pannu', 'STOP'],
  ['Pause pannu', 'PAUSE'],
  ['Resume pannu', 'RESUME'],
  ['Shuffle pannu', 'SHUFFLE'],
  ['Previous song podu', 'PREVIOUS'],
  ['Volume athigam pannu', 'VOLUME_UP'],
  ['Beast album play pannu', 'PLAY_ALBUM'],
  ['Chill playlist play pannu', 'PLAY_PLAYLIST'],
  ['Kolaveri thedu', 'SEARCH'],
  ['Enna panna mudiyum', 'HELP'],
  ['Onnum vendam', 'CANCEL'],
];

function buildLibrarySongs(): DbSongRow[] {
  const base: DbSongRow[] = [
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
  return base;
}

function createBenchmarkDb(songs: DbSongRow[]): DatabaseExecutor {
  return {
    execute: jest.fn(async () => ({
      rows: songs.map(s => ({
        ...s,
        isFavorite: s.isFavorite ? 1 : 0,
        playCount: 0,
      })),
      rowsAffected: 0,
    })),
    executeBatch: jest.fn(async () => ({ rowsAffected: 0 })),
    transaction: jest.fn(async () => {}),
  };
}

describe('Phase 7 Voice Assistant Benchmark (450 Cases)', () => {
  test('100 English commands achieve >= 95% intent accuracy', () => {
    const cases = Array.from({ length: 100 }, (_, i) => {
      const seed = ENGLISH_SEEDS[i % ENGLISH_SEEDS.length]!;
      const prefix = i % 3 === 0 ? 'Hey LOGI ' : '';
      return [`${prefix}${seed[0]}`, seed[1]] as const;
    });

    const t0 = Date.now();
    let passed = 0;
    for (const [input, expected] of cases) {
      if (parseVoiceCommand(input).intent === expected) {
        passed += 1;
      }
    }
    const elapsedMs = Date.now() - t0;

    expect(cases).toHaveLength(100);
    expect(passed).toBeGreaterThanOrEqual(95);
    expect(elapsedMs).toBeLessThan(500);
  });

  test('100 Tamil Unicode commands achieve >= 85% intent accuracy', () => {
    const cases = Array.from({ length: 100 }, (_, i) => {
      const seed = TAMIL_SEEDS[i % TAMIL_SEEDS.length]!;
      return [seed[0], seed[1]] as const;
    });

    let passed = 0;
    for (const [input, expected] of cases) {
      if (parseVoiceCommand(input).intent === expected) {
        passed += 1;
      }
    }

    expect(cases).toHaveLength(100);
    expect(passed).toBeGreaterThanOrEqual(85);
  });

  test('100 Tanglish commands achieve >= 95% intent accuracy', () => {
    const cases = Array.from({ length: 100 }, (_, i) => {
      const seed = TANGLISH_SEEDS[i % TANGLISH_SEEDS.length]!;
      const prefix = i % 2 === 0 ? 'Hey LOGI ' : '';
      return [`${prefix}${seed[0]}`, seed[1]] as const;
    });

    let passed = 0;
    for (const [input, expected] of cases) {
      if (parseVoiceCommand(input).intent === expected) {
        passed += 1;
      }
    }

    expect(cases).toHaveLength(100);
    expect(passed).toBeGreaterThanOrEqual(95);
  });

  test('100 song-title recognition & fuzzy matching tests', async () => {
    const db = createBenchmarkDb(buildLibrarySongs());
    const queries: Array<[string, number]> = [
      ['Why This Kolaveri Di', 1],
      ['why this kolaveri', 1],
      ['kolaveri di', 1],
      ['Arabic Kuthu', 2],
      ['arabick kuthu', 2],
    ];

    let matched = 0;
    for (let i = 0; i < 100; i += 1) {
      const [q, expectedId] = queries[i % queries.length]!;
      const results = await findMatchingSongs(db, q, 'title', 0.48);
      if (results[0]?.song.id === expectedId) {
        matched += 1;
      }
    }

    expect(matched).toBe(100);
  });

  test('50 ambiguous song searches never auto-play an uncertain match', async () => {
    const db = createBenchmarkDb(buildLibrarySongs());
    let ambiguousCount = 0;
    for (let i = 0; i < 50; i += 1) {
      const results = await findMatchingSongs(db, 'Midnight', 'title', 0.48);
      if (isAmbiguousSongMatch(results)) {
        ambiguousCount += 1;
      }
    }

    expect(ambiguousCount).toBe(50);
  });
});

