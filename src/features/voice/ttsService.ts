import { NativeModules } from 'react-native';

export interface TtsVoiceOption {
  id: string;
  label: string;
  locale: string;
  isNetwork: boolean;
}

interface NativeVoiceTts {
  speak: (text: string) => Promise<boolean>;
  stop: () => Promise<boolean>;
  playPcm24k?: (chunks: string[]) => Promise<boolean>;
  getAvailableVoices?: () => Promise<TtsVoiceOption[]>;
  setVoiceConfig?: (
    voiceName: string | null,
    pitch: number,
    speechRate: number,
  ) => Promise<boolean>;
  previewVoice?: (
    text: string,
    voiceName: string | null,
    pitch: number,
    speechRate: number,
  ) => Promise<boolean>;
}

function getNativeTts(): NativeVoiceTts | null {
  const mod = NativeModules.VoiceTts as NativeVoiceTts | undefined;
  return mod ?? null;
}

export async function speakFeedback(text: string): Promise<boolean> {
  const tts = getNativeTts();
  if (!tts || !text.trim()) {
    return false;
  }
  return tts.speak(text);
}

export async function playLiveAudioChunks(chunks: string[]): Promise<boolean> {
  const tts = getNativeTts();
  if (!tts?.playPcm24k || chunks.length === 0) {
    return false;
  }
  return tts.playPcm24k(chunks);
}

export async function stopSpeaking(): Promise<void> {
  const tts = getNativeTts();
  if (tts) {
    await tts.stop();
  }
}

export async function getAvailableTtsVoices(): Promise<TtsVoiceOption[]> {
  const tts = getNativeTts();
  if (!tts?.getAvailableVoices) {
    return [];
  }
  try {
    return await tts.getAvailableVoices();
  } catch {
    return [];
  }
}

export async function setTtsVoiceConfig(
  voiceName: string | null,
  pitch: number,
  speechRate: number,
): Promise<void> {
  const tts = getNativeTts();
  if (tts?.setVoiceConfig) {
    await tts.setVoiceConfig(voiceName, pitch, speechRate).catch(() => {});
  }
}

export async function previewTtsVoice(
  text: string,
  voiceName: string | null,
  pitch: number,
  speechRate: number,
): Promise<boolean> {
  const tts = getNativeTts();
  if (!tts?.previewVoice) {
    return speakFeedback(text);
  }
  return tts.previewVoice(text, voiceName, pitch, speechRate);
}
