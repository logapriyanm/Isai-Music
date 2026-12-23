import { PermissionsAndroid, Platform } from 'react-native';
import {
  getRequiredAudioPermission,
  requestAudioPermission,
} from '../src/features/scanner/permissions';

describe('audio permissions', () => {
  const originalOs = Platform.OS;
  const originalVersion = Platform.Version;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', {
      value: 'android',
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', {
      value: originalOs,
      configurable: true,
    });
    Object.defineProperty(Platform, 'Version', {
      value: originalVersion,
      configurable: true,
    });
    jest.restoreAllMocks();
  });

  test('uses READ_MEDIA_AUDIO on Android 13+ (API >= 33)', () => {
    Object.defineProperty(Platform, 'Version', {
      value: 35,
      configurable: true,
    });
    expect(getRequiredAudioPermission()).toBe(
      PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO,
    );
  });

  test('uses READ_EXTERNAL_STORAGE on Android 12 and below (API < 33)', () => {
    Object.defineProperty(Platform, 'Version', {
      value: 31,
      configurable: true,
    });
    expect(getRequiredAudioPermission()).toBe(
      PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE,
    );
  });

  test('returns blocked when user selects never_ask_again', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);

    const status = await requestAudioPermission();
    expect(status).toBe('blocked');
  });
});
