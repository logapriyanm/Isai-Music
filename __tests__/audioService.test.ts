import TrackPlayer, { RepeatMode as RNTPRepeatMode } from 'react-native-track-player';
import { DbSongRow } from '../src/database/songRepository';
import {
  playQueue,
  playSong,
  resetPlayerSetupForTests,
  seekTo,
  setRepeatMode,
  setupPlayer,
  shuffleItems,
  songRowToTrack,
} from '../src/services/audioService';

const SAMPLE_DB_SONG: DbSongRow = {
  id: 42,
  mediaStoreId: 'ms-42',
  title: 'Munbe Vaa',
  artist: 'A. R. Rahman',
  album: 'Sillunu Oru Kaadhal',
  duration: 358000,
  uri: 'content://media/external/audio/media/42',
  artworkUri: 'content://media/external/audio/albumart/9',
  size: 8_400_000,
  dateAdded: 1_730_000_000,
  isFavorite: true,
};

describe('audioService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetPlayerSetupForTests();
  });

  test('maps DbSongRow to TrackPlayer Track with seconds duration', () => {
    const track = songRowToTrack(SAMPLE_DB_SONG);
    expect(track).toEqual({
      id: '42',
      url: 'content://media/external/audio/media/42',
      title: 'Munbe Vaa',
      artist: 'A. R. Rahman',
      album: 'Sillunu Oru Kaadhal',
      duration: 358,
      artwork: 'content://media/external/audio/albumart/9',
    });
  });

  test('setupPlayer initializes once and configures media capabilities', async () => {
    await setupPlayer();
    await setupPlayer();
    expect(TrackPlayer.setupPlayer).toHaveBeenCalledTimes(1);
    expect(TrackPlayer.updateOptions).toHaveBeenCalledTimes(1);
  });

  test('playSong resets queue, adds track, and plays', async () => {
    await playSong(SAMPLE_DB_SONG);
    expect(TrackPlayer.reset).toHaveBeenCalledTimes(1);
    expect(TrackPlayer.add).toHaveBeenCalledTimes(1);
    expect(TrackPlayer.play).toHaveBeenCalledTimes(1);
  });

  test('playQueue skips to startIndex when > 0', async () => {
    const second: DbSongRow = { ...SAMPLE_DB_SONG, id: 43, mediaStoreId: 'ms-43' };
    await playQueue([SAMPLE_DB_SONG, second], 1);
    expect(TrackPlayer.skip).toHaveBeenCalledWith(1);
    expect(TrackPlayer.play).toHaveBeenCalledTimes(1);
  });

  test('setRepeatMode maps off, all, one to TrackPlayer RepeatMode', async () => {
    await setRepeatMode('off');
    expect(TrackPlayer.setRepeatMode).toHaveBeenLastCalledWith(RNTPRepeatMode.Off);

    await setRepeatMode('all');
    expect(TrackPlayer.setRepeatMode).toHaveBeenLastCalledWith(RNTPRepeatMode.Queue);

    await setRepeatMode('one');
    expect(TrackPlayer.setRepeatMode).toHaveBeenLastCalledWith(RNTPRepeatMode.Track);
  });

  test('seekTo clamps negative values to 0', async () => {
    await seekTo(-12);
    expect(TrackPlayer.seekTo).toHaveBeenCalledWith(0);
  });

  test('shuffleItems preserves all elements without mutation', () => {
    const input = [1, 2, 3, 4, 5];
    const shuffled = shuffleItems(input);
    expect(shuffled).toHaveLength(input.length);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5]);
  });
});

