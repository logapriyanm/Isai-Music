export type SpeechLanguage = 'en-IN' | 'en-US' | 'ta-IN';

export type OfflineSpeechEngine = 'auto' | 'vosk' | 'android_on_device';

export type RecognitionStatus = 'idle' | 'listening' | 'processing' | 'error';

export interface SpeechAvailability {
  onDeviceAvailable: boolean;
  standardAvailable: boolean;
  voskModelReady?: boolean;
  androidOnDeviceReady?: boolean;
  apiLevel: number;
  reason: string | null;
}

export interface SpeechRecognitionOptions {
  language?: SpeechLanguage;
  silenceTimeoutMs?: number;
  maxDurationMs?: number;
  startDelayMs?: number;
  preferredEngine?: OfflineSpeechEngine;
}

export interface SpeechRecognitionResult {
  text: string;
  alternatives: string[];
  confidence: number;
  engine?: 'android_on_device' | 'vosk_offline';
  latencyMs?: number;
}

export interface SpeechRecognitionError {
  code: string;
  message: string;
}
