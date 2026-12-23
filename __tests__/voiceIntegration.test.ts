import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { usePlayerStore } from '../src/store/usePlayerStore';
import { useVoiceStore } from '../src/store/useVoiceStore';

describe('Phase 7 voice assistant integration', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', {
      value: 'android',
      configurable: true,
    });

    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);

    NativeModules.VoiceWakeWord = {
      startWakeWordService: jest.fn(async () => true),
      stopWakeWordService: jest.fn(async () => true),
      getStatus: jest.fn(async () => ({
        isRunning: true,
        hasKeywordModel: true,
        hasBuildConfigKey: true,
        lastError: null,
      })),
      addListener: jest.fn(),
      removeListeners: jest.fn(),
    };

    NativeModules.SpeechRecognition = {
      checkAvailability: jest.fn(async () => ({
        onDeviceAvailable: true,
        standardAvailable: true,
        apiLevel: 35,
        reason: null,
      })),
      startListening: jest.fn(async () => true),
      stopListening: jest.fn(async () => true),
      cancelListening: jest.fn(async () => true),
      addListener: jest.fn(),
      removeListeners: jest.fn(),
    };

    NativeModules.VoiceTts = {
      speak: jest.fn(async () => true),
      stop: jest.fn(async () => true),
    };
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', {
      value: originalOs,
      configurable: true,
    });
    delete NativeModules.VoiceWakeWord;
    delete NativeModules.SpeechRecognition;
    delete NativeModules.VoiceTts;
    jest.restoreAllMocks();
  });

  test('enables wake word, triggers manual speech capture, and stops cleanly', async () => {
    const store = useVoiceStore.getState();
    await store.setEnabled(true);
    expect(useVoiceStore.getState().isEnabled).toBe(true);
    expect(useVoiceStore.getState().phase).toBe('wake_word_listening');

    await store.triggerManualCommand();
    expect(
      NativeModules.VoiceWakeWord.stopWakeWordService,
    ).toHaveBeenCalled();
    expect(NativeModules.SpeechRecognition.startListening).toHaveBeenCalled();

    await store.stopAllListening();
    expect(useVoiceStore.getState().isEnabled).toBe(false);
    expect(useVoiceStore.getState().phase).toBe('idle');
  });

  test('selectAmbiguousSong plays selected candidate and records executed result', async () => {
    const playSpy = jest
      .spyOn(usePlayerStore.getState(), 'playSong')
      .mockResolvedValue();

    await useVoiceStore.getState().selectAmbiguousSong({
      id: 9,
      mediaStoreId: 'ms-9',
      title: 'Midnight Echoes',
      artist: 'LOGI Acoustic',
      album: 'AMOLED Sessions',
      duration: 214000,
      uri: 'content://media/external/audio/media/9',
      artworkUri: '',
      size: 4_000_000,
      dateAdded: 1_730_000_000,
      isFavorite: false,
    });

    expect(playSpy).toHaveBeenCalled();
    expect(useVoiceStore.getState().executionResult?.status).toBe('executed');
  });
});

