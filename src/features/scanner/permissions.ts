import { Linking, Permission, PermissionsAndroid, Platform } from 'react-native';

export type AudioPermissionStatus = 'granted' | 'denied' | 'blocked';

export function getRequiredAudioPermission(): Permission {
  const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 33;
  if (apiLevel >= 33) {
    return PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO;
  }
  return PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;
}

export async function checkAudioPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }
  const permission = getRequiredAudioPermission();
  return PermissionsAndroid.check(permission);
}

export async function requestAudioPermission(): Promise<AudioPermissionStatus> {
  if (Platform.OS !== 'android') {
    return 'denied';
  }
  const permission = getRequiredAudioPermission();
  const alreadyGranted = await PermissionsAndroid.check(permission);
  if (alreadyGranted) {
    return 'granted';
  }

  const result = await PermissionsAndroid.request(permission, {
    title: 'Audio Library Access',
    message:
      'LOGI MUSIC needs access to your local audio files to scan and play your offline music.',
    buttonPositive: 'Allow',
    buttonNegative: 'Deny',
  });

  if (result === PermissionsAndroid.RESULTS.GRANTED) {
    return 'granted';
  }
  if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
    return 'blocked';
  }
  return 'denied';
}

export async function openAppPermissionSettings(): Promise<void> {
  await Linking.openSettings();
}

