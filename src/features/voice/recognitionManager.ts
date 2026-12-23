import {
  cancelOfflineSpeechRecognition,
  checkOfflineSpeechAvailability,
  startOfflineSpeechRecognition,
  stopOfflineSpeechRecognition,
  subscribeSpeechEvents,
  warmUpOfflineSpeechModel,
} from './speechService';
import {
  RecognitionStatus,
  SpeechAvailability,
  SpeechLanguage,
  SpeechRecognitionError,
  SpeechRecognitionResult,
} from './speechTypes';

export interface RecognitionCallbacks {
  onStatusChange?: (status: RecognitionStatus) => void;
  onPartialText?: (text: string) => void;
  onFinalResult?: (result: SpeechRecognitionResult) => void;
  onError?: (error: SpeechRecognitionError) => void;
}

export class RecognitionManager {
  private status: RecognitionStatus = 'idle';
  private unsubscribe: (() => void) | null = null;
  private language: SpeechLanguage = 'en-IN';

  setLanguage(language: SpeechLanguage): void {
    this.language = language;
  }

  getLanguage(): SpeechLanguage {
    return this.language;
  }

  getStatus(): RecognitionStatus {
    return this.status;
  }

  async checkAvailability(): Promise<SpeechAvailability> {
    return checkOfflineSpeechAvailability();
  }

  async warmUpModel(): Promise<boolean> {
    return warmUpOfflineSpeechModel();
  }

  async startSingleShot(
    callbacks: RecognitionCallbacks = {},
    startDelayMs = 0,
  ): Promise<void> {
    this.cleanupSubscription();

    const availability = await checkOfflineSpeechAvailability();
    if (!availability.onDeviceAvailable) {
      const err: SpeechRecognitionError = {
        code: 'ON_DEVICE_UNAVAILABLE',
        message:
          availability.reason ??
          'On-device offline speech recognition is unavailable.',
      };
      this.status = 'error';
      callbacks.onStatusChange?.('error');
      callbacks.onError?.(err);
      return;
    }

    this.unsubscribe = subscribeSpeechEvents({
      onStatus: nextStatus => {
        this.status = nextStatus;
        callbacks.onStatusChange?.(nextStatus);
      },
      onPartial: text => {
        callbacks.onPartialText?.(text);
      },
      onResult: result => {
        this.status = 'idle';
        this.cleanupSubscription();
        callbacks.onStatusChange?.('idle');
        callbacks.onFinalResult?.(result);
      },
      onError: error => {
        this.status = 'error';
        this.cleanupSubscription();
        callbacks.onStatusChange?.('error');
        callbacks.onError?.(error);
      },
    });

    try {
      this.status = 'listening';
      callbacks.onStatusChange?.('listening');
      await startOfflineSpeechRecognition({
        language: this.language,
        silenceTimeoutMs: 1500,
        maxDurationMs: 10_000,
        ...(startDelayMs > 0 ? { startDelayMs } : {}),
      });
    } catch (err) {
      this.status = 'error';
      this.cleanupSubscription();
      callbacks.onStatusChange?.('error');
      callbacks.onError?.({
        code: 'SPEECH_START_FAILED',
        message:
          err instanceof Error
            ? err.message
            : 'Failed to start offline recognition.',
      });
    }
  }

  async stop(): Promise<void> {
    await stopOfflineSpeechRecognition();
  }

  async cancel(): Promise<void> {
    this.cleanupSubscription();
    this.status = 'idle';
    await cancelOfflineSpeechRecognition();
  }

  private cleanupSubscription(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
  }
}

