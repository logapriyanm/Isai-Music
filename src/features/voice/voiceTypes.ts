import { DbSongRow } from '../../database/songRepository';

export type VoiceIntent =
  | 'PLAY_SONG'
  | 'PLAY_ARTIST'
  | 'PLAY_ACTOR'
  | 'PLAY_DECADE'
  | 'PLAY_FILTERED'
  | 'VOICE_ROUTINE'
  | 'PLAY_ALBUM'
  | 'PLAY_PLAYLIST'
  | 'PLAY_FAVORITES'
  | 'PLAY_RECENTLY_ADDED'
  | 'PLAY_BY_MOOD'
  | 'PLAY_SIMILAR'
  | 'QUEUE_MOOD_DJ'
  | 'RESUME_AZ'
  | 'PAUSE'
  | 'RESUME'
  | 'STOP'
  | 'NEXT'
  | 'PREVIOUS'
  | 'REPLAY'
  | 'SHUFFLE'
  | 'REPEAT'
  | 'REPEAT_ONE'
  | 'REPEAT_ALL'
  | 'SET_VOLUME'
  | 'VOLUME_UP'
  | 'VOLUME_DOWN'
  | 'ADD_FAVORITE'
  | 'REMOVE_FAVORITE'
  | 'ADD_TO_PLAYLIST'
  | 'REMOVE_FROM_PLAYLIST'
  | 'CREATE_PLAYLIST'
  | 'SET_SONG_ALIAS'
  | 'PLAY_NEXT'
  | 'ADD_TO_QUEUE'
  | 'CLEAR_QUEUE'
  | 'READ_QUEUE'
  | 'REMOVE_FROM_QUEUE'
  | 'SEEK_RELATIVE'
  | 'SEEK_TO'
  | 'SET_SPEED'
  | 'SLEEP_TIMER'
  | 'SLEEP_AFTER_SONG'
  | 'SEARCH'
  | 'CURRENT_SONG'
  | 'HELP'
  | 'CANCEL'
  | 'UNKNOWN';

export type TrackVersionHint = 'original' | 'remix' | 'instrumental';

export interface ParsedCommand {
  intent: VoiceIntent;
  rawText: string;
  normalizedText: string;
  entity?: string;
  mood?: string;
  volumeLevel?: number;
  timerMinutes?: number;
  seekSeconds?: number;
  playbackRate?: number;
  versionHint?: TrackVersionHint;
  playbackModifier?: 'shuffle' | 'loop' | 'queue';
  filterCriteria?: {
    actor?: string;
    musicDirector?: string;
    decade?: string;
    mood?: string;
  };
  languageHint?: 'en' | 'ta' | 'tanglish';
  confidence: number;
}

export interface MatchedSongCandidate {
  song: DbSongRow;
  score: number;
}

export type CommandExecutionStatus =
  | 'executed'
  | 'ambiguous'
  | 'not_found'
  | 'unsupported'
  | 'error';

export interface CommandExecutionResult {
  status: CommandExecutionStatus;
  intent: VoiceIntent;
  message: string;
  spokenFeedback: string;
  spokenAudioChunks?: string[];
  matchedSongs?: DbSongRow[];
  matchedPlaylistName?: string;
  needsFollowUp?: boolean;
  followUpReason?: 'disambiguation' | 'clarification';
}
