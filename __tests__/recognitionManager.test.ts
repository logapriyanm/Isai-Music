import { NativeModules } from 'react-native';
import { RecognitionManager } from '../src/features/voice/recognitionManager';

describe('RecognitionManager', () => {
  afterEach(() => {
    delete NativeModules.SpeechRecognition;
    jest.restoreAllMocks();
  });

  test('reports clear error when on-device recognition is unavailable', async () => {
    NativeModules.SpeechRecognition = {
      checkAvailability: jest.fn(async () => ({
        onDeviceAvailable: false,
        standardAvailable: true,
        apiLevel: 35,
        reason: 'Offline language pack is not installed.',
      })),
      startListening: jest.fn(),
      stopListening: jest.fn(),
      cancelListening: jest.fn(),
      addListener: jest.fn(),
      removeListeners: jest.fn(),
    };

    const manager = new RecognitionManager();
    const onError = jest.fn();
    const onStatusChange = jest.fn();

    await manager.startSingleShot({ onError, onStatusChange });

    expect(onStatusChange).toHaveBeenCalledWith('error');
    expect(onError).toHaveBeenCalledWith({
      code: 'ON_DEVICE_UNAVAILABLE',
      message: 'Offline language pack is not installed.',
    });
    expect(NativeModules.SpeechRecognition.startListening).not.toHaveBeenCalled();
  });

  test('starts single-shot offline recognition with configured language', async () => {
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

    const manager = new RecognitionManager();
    manager.setLanguage('ta-IN');
    await manager.startSingleShot();

    expect(NativeModules.SpeechRecognition.startListening).toHaveBeenCalledWith({
      language: 'ta-IN',
      silenceTimeoutMs: 1500,
      maxDurationMs: 10_000,
    });
  });

  test('cancels cleanly and resets status to idle', async () => {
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

    const manager = new RecognitionManager();
    await manager.startSingleShot();
    await manager.cancel();

    expect(manager.getStatus()).toBe('idle');
    expect(NativeModules.SpeechRecognition.cancelListening).toHaveBeenCalled();
  });

  test('warms up offline Vosk model when native method is available', async () => {
    NativeModules.SpeechRecognition = {
      checkAvailability: jest.fn(),
      warmUpOfflineModel: jest.fn(async () => true),
      startListening: jest.fn(),
      stopListening: jest.fn(),
      cancelListening: jest.fn(),
      addListener: jest.fn(),
      removeListeners: jest.fn(),
    };

    const manager = new RecognitionManager();
    const warmed = await manager.warmUpModel();
    expect(warmed).toBe(true);
    expect(
      NativeModules.SpeechRecognition.warmUpOfflineModel,
    ).toHaveBeenCalled();
  });
});

