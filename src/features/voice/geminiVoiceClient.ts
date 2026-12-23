import { NativeEventEmitter, NativeModules } from 'react-native';
import { ParsedCommand, VoiceIntent } from './voiceTypes';

export const GEMINI_LIVE_MODEL = 'models/gemini-4-live';
export const GEMINI_VOICE_NAME = 'Fola';

interface NativeGeminiLive {
  testConnection: (
    apiKey: string,
  ) => Promise<{ ok: boolean; model?: string; error?: string }>;
  startLiveTurn: (
    apiKey: string,
    systemPrompt: string,
    startDelayMs: number,
  ) => Promise<boolean>;
  stopLiveTurn: () => Promise<boolean>;
  addListener: (eventName: string) => void;
  removeListeners: (count: number) => void;
}

export interface LiveTurnResult {
  ok: boolean;
  parsed?: ParsedCommand;
  parsedActions?: ParsedCommand[];
  inputTranscript?: string;
  outputTranscript?: string;
  spokeAudio?: boolean;
}

const ALLOWED_INTENTS = new Set<VoiceIntent>([
  'PLAY_PLAYLIST',
  'PLAY_SONG',
  'PLAY_ARTIST',
  'PLAY_ACTOR',
  'PLAY_DECADE',
  'PLAY_FILTERED',
  'VOICE_ROUTINE',
  'PLAY_ALBUM',
  'PLAY_FAVORITES',
  'PLAY_SIMILAR',
  'QUEUE_MOOD_DJ',
  'RESUME_AZ',
  'PLAY_RECENTLY_ADDED',
  'PAUSE',
  'RESUME',
  'STOP',
  'NEXT',
  'PREVIOUS',
  'REPLAY',
  'SHUFFLE',
  'REPEAT_ONE',
  'REPEAT_ALL',
  'SLEEP_TIMER',
  'SLEEP_AFTER_SONG',
  'SET_VOLUME',
  'VOLUME_UP',
  'VOLUME_DOWN',
  'ADD_FAVORITE',
  'REMOVE_FAVORITE',
  'ADD_TO_PLAYLIST',
  'REMOVE_FROM_PLAYLIST',
  'CREATE_PLAYLIST',
  'PLAY_NEXT',
  'ADD_TO_QUEUE',
  'CLEAR_QUEUE',
  'READ_QUEUE',
  'REMOVE_FROM_QUEUE',
  'SEEK_RELATIVE',
  'SEEK_TO',
  'SET_SPEED',
  'CURRENT_SONG',
  'UNKNOWN',
]);

function getNativeGeminiLive(): NativeGeminiLive | null {
  const mod = NativeModules.GeminiLive as NativeGeminiLive | undefined;
  return mod ?? null;
}

export async function testGeminiApiKey(
  apiKey: string,
): Promise<{ ok: boolean; model?: string; error?: string }> {
  const mod = getNativeGeminiLive();
  if (!mod) {
    return { ok: false, error: 'GeminiLive native module is unavailable.' };
  }
  return mod.testConnection(apiKey.trim());
}

export async function stopGeminiLiveTurn(): Promise<void> {
  const mod = getNativeGeminiLive();
  if (mod) {
    await mod.stopLiveTurn().catch(() => {});
  }
}

export interface CurrentTrackRichContext {
  title: string;
  artist: string;
  album?: string;
  actor?: string;
  movie?: string;
  musicDirector?: string;
  releaseYear?: number;
  moodTags?: string;
  playCount?: number;
}

export interface TopPlayedTrackContext {
  title: string;
  artist: string;
  playCount: number;
}

export async function runNativeGeminiLiveTurn(options: {
  apiKey: string;
  playlistNames: string[];
  playlists?: Array<{ name: string; count: number }>;
  currentTrack?: CurrentTrackRichContext | null;
  topPlayedSong?: TopPlayedTrackContext | null;
  upcomingQueue?: Array<{ title: string; artist: string }>;
  sleepTimerText?: string | null;
  totalSongs?: number;
  favoritesCount?: number;
  isFollowUp?: boolean;
  startDelayMs?: number;
  onInputTranscript?: (text: string) => void;
  onStatusListening?: () => void;
}): Promise<LiveTurnResult> {
  const mod = getNativeGeminiLive();
  if (!mod || !options.apiKey.trim()) {
    return { ok: false };
  }

  const playlistSummary = options.playlists?.length
    ? options.playlists.map(p => `${p.name} (${p.count} songs)`).join(', ')
    : options.playlistNames.length > 0
      ? options.playlistNames.join(', ')
      : 'none';

  const systemPrompt = [
    'You are Nancy (voice: Fola), the voice assistant in an offline-first Tamil/English music player called Isai.',
    'Listen to the user in Tamil, Tanglish, or English.',
    `User playlists: ${playlistSummary}.`,
    typeof options.totalSongs === 'number'
      ? `Library totals: ${options.totalSongs} songs, ${options.favoritesCount ?? 0} liked songs.`
      : '',
    options.currentTrack
      ? `Currently playing: "${options.currentTrack.title}" by ${options.currentTrack.artist}${options.currentTrack.album ? ` (Album: ${options.currentTrack.album})` : ''}${options.currentTrack.actor ? `, Hero/Actor: ${options.currentTrack.actor}` : ''}${options.currentTrack.movie ? `, Movie: ${options.currentTrack.movie}` : ''}${options.currentTrack.musicDirector ? `, Music Director: ${options.currentTrack.musicDirector}` : ''}${options.currentTrack.releaseYear ? `, Year: ${options.currentTrack.releaseYear}` : ''}${typeof options.currentTrack.playCount === 'number' ? `, Played ${options.currentTrack.playCount} time(s)` : ''}.`
      : 'Nothing is currently playing.',
    options.topPlayedSong
      ? `User's most played song: "${options.topPlayedSong.title}" by ${options.topPlayedSong.artist} (${options.topPlayedSong.playCount} plays).`
      : '',
    options.upcomingQueue?.length
      ? `Upcoming queue: ${options.upcomingQueue.slice(0, 5).map((q, i) => `${i + 1}. "${q.title}" by ${q.artist}`).join('; ')}.`
      : 'Upcoming queue is empty.',
    `Sleep timer: ${options.sleepTimerText || 'none'}.`,
    options.isFollowUp
      ? 'This is a quick follow-up turn right after your previous reply.'
      : '',
    'Rules:',
    '- If the user gives a music or playlist command, call music_action with the exact intent and entity, and speak a short 1-sentence confirmation.',
    '- If the user gives MULTIPLE commands in one sentence (e.g. "Play Melody in shuffle and set sleep timer 30 minutes"), populate music_action.actions with each action in order.',
    '- If the user asks a QUESTION about the current song, singer, album, playlist song counts, or active sleep timer (e.g. "Ithu yaaru paadina paattu?", "Melody-la evlo songs iruku?", "Enna timer oduthu?"), answer directly in 1 short friendly Tamil/Tanglish/English sentence using the context above (no tool call needed unless they also ask to play/change something).',
    '- If the user describes a mood or vibe (sad, love, night, iravu, happy, dance, old, 80s, melody, english), use PLAY_PLAYLIST with entity set to the closest playlist name from User playlists.',
    '- If they ask for a song, use PLAY_SONG with entity set to the song name.',
    '- If they ask for an artist or composer (Ilaiyaraaja, ARR, Anirudh, Yuvan, etc.), use PLAY_ARTIST.',
    '- If they ask for a movie actor/hero (e.g. Ajith Kumar, Vijay, Rajinikanth, Suriya, Dhanush, Vikram, Sivakarthikeyan), use PLAY_ACTOR with entity set to the actor name.',
    '- If they ask for a decade/era (80s, 90s, 2000s, 2010s, 2020s), use PLAY_DECADE with entity set to "80s", "90s", "2000s", "2010s", or "2020s".',
    '- If the user combines filters (e.g. "80s Ilaiyaraaja melodies queue pannu", "2000s Yuvan sad songs"), use PLAY_FILTERED with actor, musicDirector, decade, mood, and playbackModifier="queue" if they want to queue.',
    '- For "Good night Nancy" / bedtime routine, use VOICE_ROUTINE with entity="good_night". For "Good morning Nancy", use VOICE_ROUTINE with entity="good_morning".',
    '- For "A-Z continue pannu", "Resume my A-Z", "A to Z series play pannu", use RESUME_AZ.',
    '- For "Intha song maari adutha 10 songs queue pannu" or "queue songs matching this mood", use QUEUE_MOOD_DJ.',
    '- If the user asks about the current song hero/actor, release year, music director, how many times they listened to it, or their most played song, answer directly using the metadata and play count above!',
    '- Use SET_VOLUME (with volumeLevel 0-100), VOLUME_UP, VOLUME_DOWN, ADD_TO_QUEUE, PLAY_NEXT, CLEAR_QUEUE, READ_QUEUE, REMOVE_FROM_QUEUE, SEEK_RELATIVE (with seekSeconds +/-), SEEK_TO (with seekSeconds), SET_SPEED (with playbackRate 0.5-2.0), SLEEP_AFTER_SONG, REMOVE_FAVORITE, REPLAY, STOP, or CURRENT_SONG when requested.',
  ]
    .filter(Boolean)
    .join('\n');

  const emitter = new NativeEventEmitter(
    NativeModules.GeminiLive as ConstructorParameters<
      typeof NativeEventEmitter
    >[0],
  );

  return new Promise(resolve => {
    let settled = false;
    let inputTranscript = '';
    let outputTranscript = '';
    const capturedActions: ParsedCommand[] = [];

    const subs: Array<{ remove: () => void }> = [];
    const cleanup = () => {
      for (const s of subs) {
        s.remove();
      }
    };

    const finish = (res: LiveTurnResult) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(res);
    };

    subs.push(
      emitter.addListener('GeminiLiveStatus', (ev: { status?: string }) => {
        if (ev?.status === 'listening') {
          options.onStatusListening?.();
        }
      }),
    );

    subs.push(
      emitter.addListener(
        'GeminiLiveInputTranscript',
        (ev: { text?: string }) => {
          if (ev?.text) {
            inputTranscript += ev.text;
            options.onInputTranscript?.(inputTranscript.trim());
          }
        },
      ),
    );

    subs.push(
      emitter.addListener(
        'GeminiLiveOutputTranscript',
        (ev: { text?: string }) => {
          if (ev?.text) {
            outputTranscript += ev.text;
          }
        },
      ),
    );

    subs.push(
      emitter.addListener(
        'GeminiLiveToolCall',
        (ev: {
          intent?: string;
          entity?: string;
          playbackModifier?: string;
          actor?: string;
          musicDirector?: string;
          decade?: string;
          mood?: string;
          timerMinutes?: number;
          volumeLevel?: number;
          seekSeconds?: number;
          playbackRate?: number;
        }) => {
          const intentCandidate = String(
            ev?.intent ?? 'UNKNOWN',
          ) as VoiceIntent;
          if (
            ALLOWED_INTENTS.has(intentCandidate) &&
            intentCandidate !== 'UNKNOWN'
          ) {
            const modifier =
              ev?.playbackModifier === 'shuffle' ||
              ev?.playbackModifier === 'loop' ||
              ev?.playbackModifier === 'queue'
                ? ev.playbackModifier
                : undefined;
            const filterCriteria =
              ev?.actor || ev?.musicDirector || ev?.decade || ev?.mood
                ? {
                    ...(ev.actor ? { actor: String(ev.actor).trim() } : {}),
                    ...(ev.musicDirector
                      ? { musicDirector: String(ev.musicDirector).trim() }
                      : {}),
                    ...(ev.decade ? { decade: String(ev.decade).trim() } : {}),
                    ...(ev.mood ? { mood: String(ev.mood).trim() } : {}),
                  }
                : undefined;
            const timerMinutes =
              typeof ev?.timerMinutes === 'number' && ev.timerMinutes > 0
                ? Math.round(ev.timerMinutes)
                : undefined;
            const volumeLevel =
              typeof ev?.volumeLevel === 'number' &&
              ev.volumeLevel >= 0 &&
              ev.volumeLevel <= 100
                ? Math.round(ev.volumeLevel)
                : undefined;
            const seekSeconds =
              typeof ev?.seekSeconds === 'number' && Number.isFinite(ev.seekSeconds)
                ? Math.round(ev.seekSeconds)
                : undefined;
            const playbackRate =
              typeof ev?.playbackRate === 'number' &&
              ev.playbackRate >= 0.5 &&
              ev.playbackRate <= 2.0
                ? Number(ev.playbackRate.toFixed(2))
                : undefined;
            capturedActions.push({
              intent: intentCandidate,
              rawText: inputTranscript.trim() || ev?.entity || intentCandidate,
              normalizedText: (inputTranscript || ev?.entity || '')
                .toLowerCase()
                .trim(),
              entity: ev?.entity ? String(ev.entity).trim() : undefined,
              ...(modifier ? { playbackModifier: modifier } : {}),
              ...(filterCriteria ? { filterCriteria } : {}),
              ...(timerMinutes ? { timerMinutes } : {}),
              ...(volumeLevel !== undefined ? { volumeLevel } : {}),
              ...(seekSeconds !== undefined ? { seekSeconds } : {}),
              ...(playbackRate !== undefined ? { playbackRate } : {}),
              confidence: 0.94,
            });
          }
        },
      ),
    );

    subs.push(
      emitter.addListener(
        'GeminiLiveTurnDone',
        (ev: { spokeAudio?: boolean }) => {
          const spokeAudio = Boolean(ev?.spokeAudio);
          if (capturedActions.length > 0 || spokeAudio) {
            finish({
              ok: true,
              parsed: capturedActions[0],
              parsedActions:
                capturedActions.length > 0 ? capturedActions : undefined,
              inputTranscript: inputTranscript.trim(),
              outputTranscript: outputTranscript.trim(),
              spokeAudio,
            });
          } else {
            finish({ ok: false });
          }
        },
      ),
    );

    subs.push(
      emitter.addListener('GeminiLiveError', () => {
        finish({ ok: false });
      }),
    );

    void mod
      .startLiveTurn(
        options.apiKey.trim(),
        systemPrompt,
        options.startDelayMs ?? 0,
      )
      .catch(() => {
        finish({ ok: false });
      });
  });
}

export async function resolveVoiceWithGemini(options: {
  apiKey: string;
  transcript: string;
  playlistNames: string[];
  playlists?: Array<{ name: string; count: number }>;
  currentTrack?: CurrentTrackRichContext | null;
  topPlayedSong?: TopPlayedTrackContext | null;
  upcomingQueue?: Array<{ title: string; artist: string }>;
  sleepTimerText?: string | null;
}): Promise<{ actions: ParsedCommand[]; spokenAnswer?: string } | null> {
  const cleanKey = options.apiKey.trim();
  const cleanText = options.transcript.trim();
  if (!cleanKey || !cleanText) {
    return null;
  }

  const playlistSummary = options.playlists?.length
    ? options.playlists.map(p => `${p.name} (${p.count} songs)`).join(', ')
    : options.playlistNames.join(', ') || 'none';

  const prompt = [
    'You are Nancy, the Tamil/Tanglish/English music assistant in Isai.',
    `User playlists: ${playlistSummary}.`,
    options.currentTrack
      ? `Currently playing: "${options.currentTrack.title}" by ${options.currentTrack.artist}${options.currentTrack.album ? ` (${options.currentTrack.album})` : ''}${options.currentTrack.actor ? `, Hero/Actor: ${options.currentTrack.actor}` : ''}${options.currentTrack.movie ? `, Movie: ${options.currentTrack.movie}` : ''}${options.currentTrack.musicDirector ? `, Music Director: ${options.currentTrack.musicDirector}` : ''}${options.currentTrack.releaseYear ? `, Year: ${options.currentTrack.releaseYear}` : ''}${typeof options.currentTrack.playCount === 'number' ? `, Played ${options.currentTrack.playCount} time(s)` : ''}.`
      : 'Nothing is currently playing.',
    options.topPlayedSong
      ? `Most played song: "${options.topPlayedSong.title}" by ${options.topPlayedSong.artist} (${options.topPlayedSong.playCount} plays).`
      : '',
    options.upcomingQueue?.length
      ? `Upcoming queue: ${options.upcomingQueue.slice(0, 5).map((q, i) => `${i + 1}. "${q.title}" by ${q.artist}`).join('; ')}.`
      : 'Upcoming queue is empty.',
    `Sleep timer: ${options.sleepTimerText || 'none'}.`,
    `User said: "${cleanText}"`,
    'Return ONLY JSON: {"actions":[{"intent":"...","entity":"...","playbackModifier":"shuffle|loop|queue","actor":"...","musicDirector":"...","decade":"...","mood":"...","timerMinutes":0,"volumeLevel":0,"seekSeconds":0,"playbackRate":1.0}],"spokenAnswer":"short 1-sentence answer if user asked a question"}',
    `Allowed intents: ${Array.from(ALLOWED_INTENTS).filter(i => i !== 'UNKNOWN').join(', ')}.`,
  ]
    .filter(Boolean)
    .join('\n');

  const models = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.0-flash'];
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
          }),
        },
      );
      if (res.status === 404) {
        continue;
      }
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw =
        data.candidates?.[0]?.content?.parts
          ?.map(p => p.text ?? '')
          .join('')
          .trim() ?? '';
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(
        raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim(),
      ) as {
        actions?: Array<{
          intent?: string;
          entity?: string;
          playbackModifier?: string;
          actor?: string;
          musicDirector?: string;
          decade?: string;
          mood?: string;
          timerMinutes?: number;
          volumeLevel?: number;
          seekSeconds?: number;
          playbackRate?: number;
        }>;
        spokenAnswer?: string;
      };

      const actions: ParsedCommand[] = [];
      for (const a of parsed.actions ?? []) {
        const intent = String(a?.intent ?? 'UNKNOWN') as VoiceIntent;
        if (!ALLOWED_INTENTS.has(intent) || intent === 'UNKNOWN') {
          continue;
        }
        const modifier =
          a?.playbackModifier === 'shuffle' ||
          a?.playbackModifier === 'loop' ||
          a?.playbackModifier === 'queue'
            ? a.playbackModifier
            : undefined;
        const filterCriteria =
          a?.actor || a?.musicDirector || a?.decade || a?.mood
            ? {
                ...(a.actor ? { actor: String(a.actor).trim() } : {}),
                ...(a.musicDirector
                  ? { musicDirector: String(a.musicDirector).trim() }
                  : {}),
                ...(a.decade ? { decade: String(a.decade).trim() } : {}),
                ...(a.mood ? { mood: String(a.mood).trim() } : {}),
              }
            : undefined;
        const timerMinutes =
          typeof a?.timerMinutes === 'number' && a.timerMinutes > 0
            ? Math.round(a.timerMinutes)
            : undefined;
        const volumeLevel =
          typeof a?.volumeLevel === 'number' &&
          a.volumeLevel >= 0 &&
          a.volumeLevel <= 100
            ? Math.round(a.volumeLevel)
            : undefined;
        const seekSeconds =
          typeof a?.seekSeconds === 'number' && Number.isFinite(a.seekSeconds)
            ? Math.round(a.seekSeconds)
            : undefined;
        const playbackRate =
          typeof a?.playbackRate === 'number' &&
          a.playbackRate >= 0.5 &&
          a.playbackRate <= 2.0
            ? Number(a.playbackRate.toFixed(2))
            : undefined;
        actions.push({
          intent,
          rawText: cleanText,
          normalizedText: cleanText.toLowerCase(),
          entity: a?.entity ? String(a.entity).trim() : undefined,
          ...(modifier ? { playbackModifier: modifier } : {}),
          ...(filterCriteria ? { filterCriteria } : {}),
          ...(timerMinutes ? { timerMinutes } : {}),
          ...(volumeLevel !== undefined ? { volumeLevel } : {}),
          ...(seekSeconds !== undefined ? { seekSeconds } : {}),
          ...(playbackRate !== undefined ? { playbackRate } : {}),
          confidence: 0.92,
        });
      }

      const spokenAnswer =
        typeof parsed.spokenAnswer === 'string' && parsed.spokenAnswer.trim()
          ? parsed.spokenAnswer.trim()
          : undefined;
      if (actions.length > 0 || spokenAnswer) {
        return { actions, spokenAnswer };
      }
      return null;
    } catch {
      // try next model or return null on offline
    }
  }
  return null;
}
