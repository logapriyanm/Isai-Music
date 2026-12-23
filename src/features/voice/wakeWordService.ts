
import {
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';

export interface WakeWordStatus {
  isRunning: boolean;
  hasKeywordModel: boolean;
  hasBuildConfigKey: boolean;
  lastError: string | null;
}

export interface WakeWordDetectionEvent {
  keywordIndex: number;
  keyword: string;
  timestamp: number;
}

interface NativeVoiceWakeWord {
  startWakeWordService: (accessKeyOverride: string | null) => Promise<boolean>;
  pauseWakeWordService?: () => Promise<boolean>;
  resumeWakeWordService?: () => Promise<boolean>;
  stopWakeWordService: () => Promise<boolean>;
  getStatus: () => Promise<WakeWordStatus>;
  setWidgetVoiceActive?: (active: boolean) => void;
  isNetworkAvailable?: () => Promise<boolean>;
  addListener: (eventName: string) => void;
  removeListeners: (count: number) => void;
}

function getNativeVoiceModule(): NativeVoiceWakeWord | null {
  const mod = NativeModules.VoiceWakeWord as NativeVoiceWakeWord | undefined;
  return mod ?? null;
}

export async function requestMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }
  const granted = await PermissionsAndroid.check(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  );
  if (granted) {
    return true;
  }
  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    {
      title: 'Microphone Access for Hey LOGI',
      message:
        'LOGI MUSIC uses the microphone only when you enable Hey LOGI wake-word listening.',
      buttonPositive: 'Allow',
      buttonNegative: 'Deny',
    },
  );
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export async function startWakeWordListening(
  accessKeyOverride: string | null = null,
): Promise<boolean> {
  const mod = getNativeVoiceModule();
  if (!mod) {
    throw new Error('VoiceWakeWord native module is not available.');
  }
  const hasMic = await requestMicrophonePermission();
  if (!hasMic) {
    throw new Error('Microphone permission (RECORD_AUDIO) is required.');
  }
  return mod.startWakeWordService(accessKeyOverride);
}

export async function stopWakeWordListening(): Promise<boolean> {
  const mod = getNativeVoiceModule();
  if (!mod) {
    return false;
  }
  return mod.stopWakeWordService();
}

export async function pauseWakeWordListening(): Promise<boolean> {
  const mod = getNativeVoiceModule();
  if (!mod) {
    return false;
  }
  if (mod.pauseWakeWordService) {
    return mod.pauseWakeWordService();
  }
  return mod.stopWakeWordService();
}

export async function resumeWakeWordListening(): Promise<boolean> {
  const mod = getNativeVoiceModule();
  if (!mod) {
    return false;
  }
  if (mod.resumeWakeWordService) {
    return mod.resumeWakeWordService();
  }
  return startWakeWordListening();
}

export function setWidgetVoiceActive(active: boolean): void {
  const mod = getNativeVoiceModule();
  mod?.setWidgetVoiceActive?.(active);
}

export async function isVoiceNetworkAvailable(): Promise<boolean> {
  const mod = getNativeVoiceModule();
  if (!mod?.isNetworkAvailable) {
    return true;
  }
  try {
    return await mod.isNetworkAvailable();
  } catch {
    return false;
  }
}

export async function getWakeWordStatus(): Promise<WakeWordStatus> {
  const mod = getNativeVoiceModule();
  if (!mod) {
    return {
      isRunning: false,
      hasKeywordModel: false,
      hasBuildConfigKey: false,
      lastError: 'VoiceWakeWord native module unavailable.',
    };
  }
  return mod.getStatus();
}

export function subscribeWakeWordEvents(handlers: {
  onDetected?: (event: WakeWordDetectionEvent) => void;
  onStatusChanged?: (isRunning: boolean) => void;
  onError?: (error: { code: string; message: string }) => void;
}): () => void {
  const mod = getNativeVoiceModule();
  if (!mod) {
    return () => { };
  }
  const emitter = new NativeEventEmitter(mod);
  const subs = [
    emitter.addListener('VoiceWakeWordDetected', (raw: unknown) => {
      handlers.onDetected?.(raw as WakeWordDetectionEvent);
    }),
    emitter.addListener('VoiceServiceStatusChanged', (raw: unknown) => {
      const event = raw as { isRunning: boolean };
      handlers.onStatusChanged?.(event.isRunning);
    }),
    emitter.addListener('VoiceServiceError', (raw: unknown) => {
      const event = raw as { code: string; message: string };
      handlers.onError?.(event);
    }),
  ];

  return () => {
    subs.forEach(s => s.remove());
  };
}
