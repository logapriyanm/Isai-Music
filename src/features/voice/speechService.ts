import { NativeEventEmitter, NativeModules } from 'react-native';
import {
  RecognitionStatus,
  SpeechAvailability,
  SpeechRecognitionError,
  SpeechRecognitionOptions,
  SpeechRecognitionResult,
} from './speechTypes';

interface NativeSpeechRecognition {
  checkAvailability: () => Promise<SpeechAvailability>;
  warmUpOfflineModel?: () => Promise<boolean>;
  startListening: (options?: SpeechRecognitionOptions) => Promise<boolean>;
  stopListening: () => Promise<boolean>;
  cancelListening: () => Promise<boolean>;
  addListener: (eventName: string) => void;
  removeListeners: (count: number) => void;
}

function getNativeSpeechModule(): NativeSpeechRecognition | null {
  const mod = NativeModules.SpeechRecognition as
    | NativeSpeechRecognition
    | undefined;
  return mod ?? null;
}

export async function checkOfflineSpeechAvailability(): Promise<SpeechAvailability> {
  const mod = getNativeSpeechModule();
  if (!mod) {
    return {
      onDeviceAvailable: false,
      standardAvailable: false,
      apiLevel: 0,
      reason: 'SpeechRecognition native module is unavailable.',
    };
  }
  return mod.checkAvailability();
}

export async function warmUpOfflineSpeechModel(): Promise<boolean> {
  const mod = getNativeSpeechModule();
  if (!mod || typeof mod.warmUpOfflineModel !== 'function') {
    return false;
  }
  return mod.warmUpOfflineModel();
}

export async function startOfflineSpeechRecognition(
  options: SpeechRecognitionOptions = {},
): Promise<boolean> {
  const mod = getNativeSpeechModule();
  if (!mod) {
    throw new Error('SpeechRecognition native module is unavailable.');
  }
  return mod.startListening(options);
}

export async function stopOfflineSpeechRecognition(): Promise<boolean> {
  const mod = getNativeSpeechModule();
  if (!mod) {
    return false;
  }
  return mod.stopListening();
}

export async function cancelOfflineSpeechRecognition(): Promise<boolean> {
  const mod = getNativeSpeechModule();
  if (!mod) {
    return false;
  }
  return mod.cancelListening();
}

export function subscribeSpeechEvents(handlers: {
  onStatus?: (status: RecognitionStatus) => void;
  onPartial?: (text: string) => void;
  onResult?: (result: SpeechRecognitionResult) => void;
  onError?: (error: SpeechRecognitionError) => void;
}): () => void {
  const mod = getNativeSpeechModule();
  if (!mod) {
    return () => {};
  }

  const emitter = new NativeEventEmitter(mod);
  const subs = [
    emitter.addListener('SpeechStatusChanged', (raw: unknown) => {
      const event = raw as { status: RecognitionStatus };
      handlers.onStatus?.(event.status);
    }),
    emitter.addListener('SpeechPartialResult', (raw: unknown) => {
      const event = raw as { text: string };
      handlers.onPartial?.(event.text);
    }),
    emitter.addListener('SpeechFinalResult', (raw: unknown) => {
      handlers.onResult?.(raw as SpeechRecognitionResult);
    }),
    emitter.addListener('SpeechError', (raw: unknown) => {
      handlers.onError?.(raw as SpeechRecognitionError);
    }),
  ];

  return () => {
    subs.forEach(s => s.remove());
  };
}

