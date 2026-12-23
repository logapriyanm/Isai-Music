import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import {
  getWakeWordStatus,
  startWakeWordListening,
  stopWakeWordListening,
} from '../src/features/voice/wakeWordService';

describe('wakeWordService', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', {
      value: 'android',
      configurable: true,
    });
    NativeModules.VoiceWakeWord = {
      startWakeWordService: jest.fn(async () => true),
      stopWakeWordService: jest.fn(async () => true),
      getStatus: jest.fn(async () => ({
        isRunning: false,
        hasKeywordModel: false,
        hasBuildConfigKey: false,
        lastError: null,
      })),
      addListener: jest.fn(),
      removeListeners: jest.fn(),
    };
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', {
      value: originalOs,
      configurable: true,
    });
    delete NativeModules.VoiceWakeWord;
    jest.restoreAllMocks();
  });

  test('throws when RECORD_AUDIO permission is denied', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);

    await expect(startWakeWordListening()).rejects.toThrow(
      'Microphone permission (RECORD_AUDIO) is required.',
    );
  });

  test('starts and stops native VoiceWakeWord service when permitted', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);

    await expect(startWakeWordListening()).resolves.toBe(true);
    expect(
      NativeModules.VoiceWakeWord.startWakeWordService,
    ).toHaveBeenCalledWith(null);

    await expect(stopWakeWordListening()).resolves.toBe(true);
    expect(NativeModules.VoiceWakeWord.stopWakeWordService).toHaveBeenCalled();
  });

  test('returns native status diagnostics', async () => {
    const status = await getWakeWordStatus();
    expect(status).toEqual({
      isRunning: false,
      hasKeywordModel: false,
      hasBuildConfigKey: false,
      lastError: null,
    });
  });
});
