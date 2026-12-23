/* eslint-env jest */

jest.mock('react-native-worklets', () =>
  require('react-native-worklets/src/mock'),
);

jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: {
      View,
      createAnimatedComponent: (Component: unknown) => Component,
      call: () => {},
    },
    View,
    createAnimatedComponent: (Component: unknown) => Component,
    useSharedValue: (initial: unknown) => ({ value: initial }),
    useAnimatedStyle: (updater: () => Record<string, unknown>) => updater(),
    withTiming: (toValue: unknown) => toValue,
    withSpring: (toValue: unknown) => toValue,
    withRepeat: (animation: unknown) => animation,
    Easing: {
      inOut: () => () => 0,
      ease: () => 0,
    },
  };
});

jest.mock('@op-engineering/op-sqlite', () => ({
  open: jest.fn(() => ({
    execute: jest.fn(async () => ({ rows: [], rowsAffected: 0 })),
    executeBatch: jest.fn(async () => ({ rowsAffected: 0 })),
    transaction: jest.fn(async (fn: (tx: unknown) => Promise<void>) => {
      await fn({
        execute: jest.fn(async () => ({ rows: [], rowsAffected: 0 })),
      });
    }),
  })),
}));

jest.mock('react-native-track-player', () => ({
  __esModule: true,
  default: {
    setupPlayer: jest.fn(async () => {}),
    updateOptions: jest.fn(async () => {}),
    registerPlaybackService: jest.fn(),
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    reset: jest.fn(async () => {}),
    add: jest.fn(async () => {}),
    play: jest.fn(async () => {}),
    pause: jest.fn(async () => {}),
    stop: jest.fn(async () => {}),
    skip: jest.fn(async () => {}),
    remove: jest.fn(async () => {}),
    move: jest.fn(async () => {}),
    skipToNext: jest.fn(async () => {}),
    skipToPrevious: jest.fn(async () => {}),
    seekTo: jest.fn(async () => {}),
    setRate: jest.fn(async () => {}),
    setRepeatMode: jest.fn(async () => {}),
    setQueue: jest.fn(async () => {}),
    getQueue: jest.fn(async () => []),
    getActiveTrack: jest.fn(async () => undefined),
    getActiveTrackIndex: jest.fn(async () => 0),
  },
  AppKilledPlaybackBehavior: {
    ContinuePlayback: 'continue-playback',
  },
  Capability: {
    Play: 'play',
    Pause: 'pause',
    SkipToNext: 'skip-to-next',
    SkipToPrevious: 'skip-to-previous',
    SeekTo: 'seek-to',
    Stop: 'stop',
  },
  Event: {
    RemotePlay: 'remote-play',
    RemotePause: 'remote-pause',
    RemoteStop: 'remote-stop',
    RemoteNext: 'remote-next',
    RemotePrevious: 'remote-previous',
    RemoteSeek: 'remote-seek',
    RemoteDuck: 'remote-duck',
    PlaybackState: 'playback-state',
    PlaybackActiveTrackChanged: 'playback-active-track-changed',
    PlaybackProgressUpdated: 'playback-progress-updated',
  },
  RepeatMode: {
    Off: 0,
    Track: 1,
    Queue: 2,
  },
  State: {
    Playing: 'playing',
    Paused: 'paused',
  },
}));
