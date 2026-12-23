import { DbSongRow } from '../../database/songRepository';
import { ParsedCommand, VoiceIntent } from './voiceTypes';

export const CONTEXT_TTL_MS = 5 * 60 * 1000;

export interface PendingDisambiguation {
  candidates: DbSongRow[];
  query: string;
  createdAt: number;
}

export interface ConversationContext {
  lastArtist?: string;
  lastAlbum?: string;
  lastSong?: DbSongRow;
  lastIntent?: VoiceIntent;
  pendingDisambiguation?: PendingDisambiguation | null;
  pendingAction?: 'add_to_playlist' | 'pick_mood' | null;
  updatedAt: number;
}

export function isContextValid(
  ctx: ConversationContext | null | undefined,
  now = Date.now(),
): ctx is ConversationContext {
  if (!ctx) {
    return false;
  }
  return now - ctx.updatedAt <= CONTEXT_TTL_MS;
}

export function resolveContextualParsedCommand(
  parsed: ParsedCommand,
  ctx: ConversationContext | null | undefined,
  currentTrackInfo?: { title: string; artist: string } | null,
): ParsedCommand {
  const validCtx = isContextValid(ctx) ? ctx : null;

  if (parsed.entity === '__CONTEXT_ARTIST__') {
    const artist = validCtx?.lastArtist ?? currentTrackInfo?.artist;
    if (artist) {
      return { ...parsed, entity: artist };
    }
  }

  if (parsed.entity === '__CONTEXT_ALBUM__') {
    const album = validCtx?.lastAlbum;
    if (album) {
      return { ...parsed, entity: album };
    }
  }

  return parsed;
}

