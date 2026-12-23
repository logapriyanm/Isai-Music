import { DatabaseExecutor } from '../../database/client';
import {
  DbSongRow,
  getFilteredSongsByMetadataInDb,
  getMostPlayedSongs,
  getSongMetadataByIdInDb,
  getSongsByActorOrMovieInDb,
  getSongsPaginated,
} from '../../database/songRepository';
import { RepeatMode } from '../../types/music';
import {
  findFavoriteSongs,
  findMatchingSongs,
  findPlaylistSongs,
  findSimilarSongs,
  isAmbiguousSongMatch,
  logVoiceCommandHistory,
} from './commandMatcher';
import {
  ConversationContext,
  resolveContextualParsedCommand,
} from './conversationContext';
import { parseVoiceCommand } from './intentParser';
import { CommandExecutionResult, ParsedCommand } from './voiceTypes';

export interface VoicePlaybackActions {
  playSong: (song: DbSongRow, queue?: DbSongRow[]) => Promise<void>;
  playInterruptingSong?: (song: DbSongRow) => Promise<void>;
  resumeAzBookmark?: () => Promise<void>;
  hasActiveQueue?: () => boolean;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  next: () => Promise<void>;
  previous: () => Promise<void>;
  stop: () => Promise<void>;
  toggleShuffle: () => Promise<void>;
  setShuffleEnabled?: (enabled: boolean) => Promise<void>;
  cycleRepeat: () => Promise<void>;
  replay?: () => Promise<void>;
  setRepeatMode?: (mode: RepeatMode) => Promise<void>;
  setSleepTimer?: (minutes: number | null) => void;
  setSleepAfterCurrentTrack?: (enabled: boolean) => void;
  playNext?: (song: DbSongRow) => Promise<void>;
  playNextBatch?: (songs: DbSongRow[]) => Promise<void>;
  addToQueue?: (song: DbSongRow) => Promise<void>;
  clearQueue?: () => Promise<void>;
  getUpcomingQueue?: () => Array<{ title: string; artist: string }>;
  removeFromQueueByQuery?: (query?: string) => Promise<{ title: string } | null>;
  seekBy?: (deltaSeconds: number) => Promise<number>;
  seekTo?: (seconds: number) => Promise<number>;
  setPlaybackRate?: (rate: number) => Promise<number>;
  setVolumePercent?: (percent: number) => Promise<number>;
  adjustVolume?: (direction: 1 | -1) => Promise<number>;
  setCurrentFavorite?: (
    favorite: boolean,
  ) => Promise<{ title: string } | null>;
  addCurrentToPlaylist?: (
    playlistName: string,
  ) => Promise<{ songTitle: string; playlistName: string; created?: boolean } | null>;
  removeCurrentFromPlaylist?: (
    playlistName: string,
  ) => Promise<{ songTitle: string; playlistName: string; removed: boolean } | null>;
  createPlaylist?: (
    playlistName: string,
  ) => Promise<{ playlistName: string; created: boolean } | null>;
  setCurrentSongAlias?: (
    alias: string,
  ) => Promise<{ songTitle: string; alias: string } | null>;
  getCurrentTrackInfo?: () => { title: string; artist: string } | null;
  getCurrentTrackId?: () => number | null;
}

const DISAMBIGUATION_TTL_MS = 2 * 60 * 1000;

function buildDisambiguationResult(
  query: string,
  candidates: DbSongRow[],
): CommandExecutionResult {
  const topCandidates = candidates.slice(0, 3);
  const spokenOptions = topCandidates
    .map((song, idx) => {
      const hasArtist = song.artist && song.artist !== 'Unknown Artist';
      return hasArtist
        ? `${idx + 1}, ${song.title} by ${song.artist}`
        : `${idx + 1}, ${song.title}`;
    })
    .join('. ');

  return {
    status: 'ambiguous',
    intent: 'PLAY_SONG',
    message: `Found ${topCandidates.length} songs for "${query}". Say 1-${topCandidates.length} or tap one.`,
    spokenFeedback: `I found ${topCandidates.length} songs: ${spokenOptions}. Which one should I play?`,
    matchedSongs: topCandidates,
    needsFollowUp: true,
    followUpReason: 'disambiguation',
  };
}

function tryResolvePendingDisambiguation(
  rawText: string,
  candidates: DbSongRow[],
): DbSongRow | null {
  const norm = rawText
    .toLowerCase()
    .trim()
    .replace(/[^\w\s\u0B80-\u0BFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!norm) {
    return null;
  }

  let selectedIdx = -1;
  if (/\b(2|two|second|2nd|rendu|rendavathu)\b/.test(norm)) {
    selectedIdx = 1;
  } else if (/\b(3|three|third|3rd|moonu|moonavathu)\b/.test(norm)) {
    selectedIdx = 2;
  } else if (/\b(4|four|fourth|4th|naalu|naalavathu)\b/.test(norm)) {
    selectedIdx = 3;
  } else if (/\b(1|first|1st|ondru|onnu|mudhal|number one)\b/.test(norm) || /^one$/.test(norm)) {
    selectedIdx = 0;
  } else if (/\b(last|kadaisi)\b/.test(norm)) {
    selectedIdx = candidates.length - 1;
  }

  if (selectedIdx >= 0 && selectedIdx < candidates.length) {
    return candidates[selectedIdx] ?? null;
  }

  const replyTokens = norm.split(' ').filter(t => t.length >= 2);
  if (replyTokens.length === 0) {
    return null;
  }

  let bestSong: DbSongRow | null = null;
  let bestScore = 0;
  let secondScore = 0;

  for (const song of candidates) {
    const haystack = `${song.title} ${song.artist}`.toLowerCase();
    let score = 0;
    if (haystack.includes(norm)) {
      score = 0.9;
    } else {
      const hits = replyTokens.filter(tok => haystack.includes(tok)).length;
      score = hits / replyTokens.length;
    }
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      bestSong = song;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  if (bestSong && bestScore >= 0.5 && bestScore - secondScore >= 0.2) {
    return bestSong;
  }
  return null;
}

async function executeInner(
  rawText: string,
  deps: {
    db: DatabaseExecutor;
    player: VoicePlaybackActions;
    context?: ConversationContext | null;
  },
  overrideParsed?: ParsedCommand,
): Promise<CommandExecutionResult> {
  const parsed =
    overrideParsed ??
    resolveContextualParsedCommand(
      parseVoiceCommand(rawText),
      deps.context,
      deps.player.getCurrentTrackInfo?.() ?? null,
    );

  const pending = deps.context?.pendingDisambiguation;
  if (
    pending &&
    pending.candidates.length > 0 &&
    Date.now() - pending.createdAt <= DISAMBIGUATION_TTL_MS
  ) {
    if (parsed.intent === 'CANCEL') {
      return {
        status: 'executed',
        intent: 'CANCEL',
        message: 'Cancelled.',
        spokenFeedback: 'Okay, cancelled.',
      };
    }

    const picked = tryResolvePendingDisambiguation(rawText, pending.candidates);
    if (picked) {
      await deps.player.playSong(picked, pending.candidates);
      return {
        status: 'executed',
        intent: 'PLAY_SONG',
        message: `Playing "${picked.title}" by ${picked.artist}.`,
        spokenFeedback: `Playing ${picked.title}.`,
        matchedSongs: [picked],
      };
    }

    if (parsed.intent === 'UNKNOWN' || parsed.confidence < 0.75) {
      return {
        status: 'ambiguous',
        intent: 'PLAY_SONG',
        message: `Please say 1 to ${pending.candidates.length}, the song name, or cancel.`,
        spokenFeedback: `Please say 1 to ${pending.candidates.length}, or say cancel.`,
        matchedSongs: pending.candidates,
        needsFollowUp: true,
        followUpReason: 'disambiguation',
      };
    }
  }

  if (deps.context?.pendingAction === 'add_to_playlist') {
    if (parsed.intent === 'CANCEL') {
      return {
        status: 'executed',
        intent: 'CANCEL',
        message: 'Cancelled.',
        spokenFeedback: 'Okay, cancelled.',
      };
    }
    const playlistReply = rawText
      .trim()
      .replace(/\s+playlist$/i, '')
      .trim();
    if (playlistReply) {
      const added = await deps.player.addCurrentToPlaylist?.(playlistReply);
      if (added) {
        return {
          status: 'executed',
          intent: 'ADD_TO_PLAYLIST',
          message: added.created
            ? `Created "${added.playlistName}" and added "${added.songTitle}".`
            : `Added "${added.songTitle}" to "${added.playlistName}".`,
          spokenFeedback: added.created
            ? `Created playlist ${added.playlistName} and added ${added.songTitle}.`
            : `Added ${added.songTitle} to ${added.playlistName}.`,
          matchedPlaylistName: added.playlistName,
        };
      }
    }
  }

  if (deps.context?.pendingAction === 'pick_mood') {
    if (parsed.intent === 'CANCEL') {
      return {
        status: 'executed',
        intent: 'CANCEL',
        message: 'Cancelled.',
        spokenFeedback: 'Okay, cancelled.',
      };
    }
    const moodReply = rawText
      .toLowerCase()
      .replace(/\b(play|mood|songs|song|playlist|podu|pannu|in|mode|i|am|feeling|feel|like)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (moodReply) {
      const playlist = await findPlaylistSongs(deps.db, moodReply);
      if (playlist && playlist.songs.length > 0 && playlist.songs[0]) {
        await deps.player.playSong(playlist.songs[0], playlist.songs);
        const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
        return {
          status: 'executed',
          intent: 'PLAY_BY_MOOD',
          message: `Playing ${playlist.name}${modeSuffix}.`,
          spokenFeedback: `Playing ${playlist.name}${modeSuffix}.`,
          matchedSongs: playlist.songs,
          matchedPlaylistName: playlist.name,
        };
      }
      const matches = await findMatchingSongs(deps.db, moodReply, 'any', 0.42);
      if (matches.length > 0 && matches[0]) {
        const songs = matches.map(m => m.song);
        await deps.player.playSong(matches[0].song, songs);
        const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
        return {
          status: 'executed',
          intent: 'PLAY_BY_MOOD',
          message: `Playing ${songs.length} ${moodReply} songs${modeSuffix}.`,
          spokenFeedback: `Playing ${moodReply} songs${modeSuffix}.`,
          matchedSongs: songs,
        };
      }
      return {
        status: 'not_found',
        intent: 'PLAY_BY_MOOD',
        message: `No playlist or songs found for "${moodReply}".`,
        spokenFeedback: `I could not find a ${moodReply} playlist.`,
      };
    }
  }

  switch (parsed.intent) {
    case 'PAUSE':
      await deps.player.pause();
      return {
        status: 'executed',
        intent: 'PAUSE',
        message: 'Playback paused.',
        spokenFeedback: 'Music paused.',
      };

    case 'STOP':
      await deps.player.stop();
      return {
        status: 'executed',
        intent: 'STOP',
        message: 'Playback stopped.',
        spokenFeedback: 'Stopped.',
      };

    case 'RESUME': {
      const currentInfo = deps.player.getCurrentTrackInfo?.();
      if (deps.player.getCurrentTrackInfo && !currentInfo) {
        const songs = await getSongsPaginated(deps.db, { limit: 40, offset: 0 });
        if (songs.length > 0) {
          const picked = songs[Math.floor(Math.random() * songs.length)] ?? songs[0];
          if (picked) {
            await deps.player.playSong(picked, songs);
            return {
              status: 'executed',
              intent: 'RESUME',
              message: `Playing "${picked.title}" by ${picked.artist}.`,
              spokenFeedback: `Playing ${picked.title}.`,
              matchedSongs: [picked],
            };
          }
        }
      }
      await deps.player.resume();
      return {
        status: 'executed',
        intent: 'RESUME',
        message: 'Resuming playback.',
        spokenFeedback: 'Resuming.',
      };
    }

    case 'REPLAY':
      if (deps.player.replay) {
        await deps.player.replay();
      } else {
        await deps.player.resume();
      }
      return {
        status: 'executed',
        intent: 'REPLAY',
        message: 'Replaying current song from the beginning.',
        spokenFeedback: 'Playing the song again.',
      };

    case 'NEXT':
      await deps.player.next();
      return {
        status: 'executed',
        intent: 'NEXT',
        message: 'Skipped to next song.',
        spokenFeedback: 'Playing next song.',
      };

    case 'PREVIOUS':
      await deps.player.previous();
      return {
        status: 'executed',
        intent: 'PREVIOUS',
        message: 'Playing previous song.',
        spokenFeedback: 'Playing previous song.',
      };

    case 'SHUFFLE':
      if (parsed.entity === 'on' && deps.player.setShuffleEnabled) {
        await deps.player.setShuffleEnabled(true);
        return {
          status: 'executed',
          intent: 'SHUFFLE',
          message: 'Shuffle turned on.',
          spokenFeedback: 'Shuffle on.',
        };
      }
      if (parsed.entity === 'off' && deps.player.setShuffleEnabled) {
        await deps.player.setShuffleEnabled(false);
        return {
          status: 'executed',
          intent: 'SHUFFLE',
          message: 'Shuffle turned off.',
          spokenFeedback: 'Shuffle off.',
        };
      }
      await deps.player.toggleShuffle();
      return {
        status: 'executed',
        intent: 'SHUFFLE',
        message: 'Toggled shuffle.',
        spokenFeedback: 'Shuffle updated.',
      };

    case 'REPEAT':
      if (parsed.entity === 'off' && deps.player.setRepeatMode) {
        await deps.player.setRepeatMode('off');
        return {
          status: 'executed',
          intent: 'REPEAT',
          message: 'Repeat turned off.',
          spokenFeedback: 'Repeat off.',
        };
      }
      await deps.player.cycleRepeat();
      return {
        status: 'executed',
        intent: 'REPEAT',
        message: 'Updated repeat mode.',
        spokenFeedback: 'Repeat mode updated.',
      };

    case 'REPEAT_ONE':
      if (deps.player.setRepeatMode) {
        await deps.player.setRepeatMode('one');
      } else {
        await deps.player.cycleRepeat();
      }
      return {
        status: 'executed',
        intent: 'REPEAT_ONE',
        message: 'Repeating current track.',
        spokenFeedback: 'Repeating this song.',
      };

    case 'REPEAT_ALL':
      if (deps.player.setRepeatMode) {
        await deps.player.setRepeatMode('all');
      } else {
        await deps.player.cycleRepeat();
      }
      return {
        status: 'executed',
        intent: 'REPEAT_ALL',
        message: 'Repeating all songs in queue.',
        spokenFeedback: 'Repeating all songs.',
      };

    case 'ADD_FAVORITE': {
      const updated = await deps.player.setCurrentFavorite?.(true);
      if (!updated) {
        return {
          status: 'not_found',
          intent: 'ADD_FAVORITE',
          message: 'No track is currently playing.',
          spokenFeedback: 'No song is playing right now.',
        };
      }
      return {
        status: 'executed',
        intent: 'ADD_FAVORITE',
        message: `Added "${updated.title}" to favourites.`,
        spokenFeedback: 'Added to favourites.',
      };
    }

    case 'ADD_TO_PLAYLIST': {
      const targetPlaylist = parsed.entity?.trim() ?? '';
      if (!targetPlaylist) {
        return {
          status: 'unsupported',
          intent: 'ADD_TO_PLAYLIST',
          message: 'Please specify a playlist name.',
          spokenFeedback: 'Which playlist should I add this song to?',
          needsFollowUp: true,
          followUpReason: 'clarification',
        };
      }
      const added = await deps.player.addCurrentToPlaylist?.(targetPlaylist);
      if (!added) {
        return {
          status: 'not_found',
          intent: 'ADD_TO_PLAYLIST',
          message: `Could not add current song to playlist "${targetPlaylist}".`,
          spokenFeedback: `I could not find playlist ${targetPlaylist}, or no song is playing.`,
        };
      }
      return {
        status: 'executed',
        intent: 'ADD_TO_PLAYLIST',
        message: added.created
          ? `Created "${added.playlistName}" and added "${added.songTitle}".`
          : `Added "${added.songTitle}" to "${added.playlistName}".`,
        spokenFeedback: added.created
          ? `Created playlist ${added.playlistName} and added ${added.songTitle}.`
          : `Added ${added.songTitle} to ${added.playlistName}.`,
        matchedPlaylistName: added.playlistName,
      };
    }

    case 'CREATE_PLAYLIST': {
      const playlistName = parsed.entity?.trim() ?? '';
      if (!playlistName) {
        return {
          status: 'unsupported',
          intent: 'CREATE_PLAYLIST',
          message: 'Please specify a playlist name.',
          spokenFeedback: 'What should I name the playlist?',
        };
      }
      const created = await deps.player.createPlaylist?.(playlistName);
      if (!created) {
        return {
          status: 'error',
          intent: 'CREATE_PLAYLIST',
          message: `Unable to create playlist "${playlistName}".`,
          spokenFeedback: `I could not create the playlist ${playlistName}.`,
        };
      }
      return {
        status: 'executed',
        intent: 'CREATE_PLAYLIST',
        message: created.created
          ? `Created playlist "${created.playlistName}".`
          : `Playlist "${created.playlistName}" already exists.`,
        spokenFeedback: created.created
          ? `Created playlist ${created.playlistName}.`
          : `Playlist ${created.playlistName} already exists.`,
        matchedPlaylistName: created.playlistName,
      };
    }

    case 'REMOVE_FROM_PLAYLIST': {
      const targetPlaylist = parsed.entity?.trim() ?? '';
      if (!targetPlaylist) {
        return {
          status: 'unsupported',
          intent: 'REMOVE_FROM_PLAYLIST',
          message: 'Please specify which playlist to remove this song from.',
          spokenFeedback: 'Which playlist should I remove this song from?',
        };
      }
      const removed = await deps.player.removeCurrentFromPlaylist?.(targetPlaylist);
      if (!removed) {
        return {
          status: 'not_found',
          intent: 'REMOVE_FROM_PLAYLIST',
          message: `Could not find playlist "${targetPlaylist}" or no song is playing.`,
          spokenFeedback: `I could not find playlist ${targetPlaylist}, or no song is playing.`,
        };
      }
      return {
        status: 'executed',
        intent: 'REMOVE_FROM_PLAYLIST',
        message: removed.removed
          ? `Removed "${removed.songTitle}" from "${removed.playlistName}".`
          : `"${removed.songTitle}" is not in "${removed.playlistName}".`,
        spokenFeedback: removed.removed
          ? `Removed ${removed.songTitle} from ${removed.playlistName}.`
          : `${removed.songTitle} is not in ${removed.playlistName}.`,
        matchedPlaylistName: removed.playlistName,
      };
    }

    case 'SET_SONG_ALIAS': {
      const aliasText = parsed.entity?.trim() ?? '';
      if (!aliasText) {
        return {
          status: 'unsupported',
          intent: 'SET_SONG_ALIAS',
          message: 'Please specify a nickname for the song.',
          spokenFeedback: 'What nickname should I save for this song?',
          needsFollowUp: true,
          followUpReason: 'clarification',
        };
      }
      const saved = await deps.player.setCurrentSongAlias?.(aliasText);
      if (!saved) {
        return {
          status: 'not_found',
          intent: 'SET_SONG_ALIAS',
          message: 'No song is currently playing to nickname.',
          spokenFeedback: 'No song is playing right now.',
        };
      }
      return {
        status: 'executed',
        intent: 'SET_SONG_ALIAS',
        message: `Saved nickname "${saved.alias}" for "${saved.songTitle}".`,
        spokenFeedback: `Saved nickname ${saved.alias} for ${saved.songTitle}.`,
      };
    }

    case 'REMOVE_FAVORITE': {
      const updated = await deps.player.setCurrentFavorite?.(false);
      if (!updated) {
        return {
          status: 'not_found',
          intent: 'REMOVE_FAVORITE',
          message: 'No track is currently playing.',
          spokenFeedback: 'No song is playing right now.',
        };
      }
      return {
        status: 'executed',
        intent: 'REMOVE_FAVORITE',
        message: `Removed "${updated.title}" from favourites.`,
        spokenFeedback: 'Removed from favourites.',
      };
    }

    case 'SLEEP_TIMER': {
      const mins = parsed.timerMinutes ?? 30;
      deps.player.setSleepTimer?.(mins > 0 ? mins : null);
      return {
        status: 'executed',
        intent: 'SLEEP_TIMER',
        message:
          mins > 0
            ? `Sleep timer set for ${mins} minutes.`
            : 'Sleep timer turned off.',
        spokenFeedback:
          mins > 0
            ? `Sleep timer set for ${mins} minutes.`
            : 'Sleep timer cancelled.',
      };
    }

    case 'SET_VOLUME': {
      const target = parsed.volumeLevel ?? 50;
      if (deps.player.setVolumePercent) {
        await deps.player.setVolumePercent(target);
      }
      return {
        status: 'executed',
        intent: 'SET_VOLUME',
        message: `Volume set to ${target}%.`,
        spokenFeedback: `Volume set to ${target} percent.`,
      };
    }

    case 'VOLUME_UP': {
      const nextPct = deps.player.adjustVolume
        ? await deps.player.adjustVolume(1)
        : -1;
      return {
        status: 'executed',
        intent: 'VOLUME_UP',
        message: nextPct >= 0 ? `Volume increased (${nextPct}%).` : 'Volume increased.',
        spokenFeedback: 'Volume increased.',
      };
    }

    case 'VOLUME_DOWN': {
      const nextPct = deps.player.adjustVolume
        ? await deps.player.adjustVolume(-1)
        : -1;
      return {
        status: 'executed',
        intent: 'VOLUME_DOWN',
        message: nextPct >= 0 ? `Volume decreased (${nextPct}%).` : 'Volume decreased.',
        spokenFeedback: 'Volume decreased.',
      };
    }

    case 'CURRENT_SONG': {
      const info = deps.player.getCurrentTrackInfo?.();
      if (!info) {
        return {
          status: 'not_found',
          intent: 'CURRENT_SONG',
          message: 'Nothing is currently playing.',
          spokenFeedback: 'No song is playing right now.',
        };
      }
      return {
        status: 'executed',
        intent: 'CURRENT_SONG',
        message: `Now playing "${info.title}" by ${info.artist}.`,
        spokenFeedback: `This is ${info.title} by ${info.artist}.`,
      };
    }

    case 'PLAY_RECENTLY_ADDED': {
      const recent = await getSongsPaginated(deps.db, { limit: 25, offset: 0 });
      if (recent.length === 0 || !recent[0]) {
        return {
          status: 'not_found',
          intent: 'PLAY_RECENTLY_ADDED',
          message: 'No recently added songs found.',
          spokenFeedback: 'Your library has no songs yet.',
        };
      }
      await deps.player.playSong(recent[0], recent);
      const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
      return {
        status: 'executed',
        intent: 'PLAY_RECENTLY_ADDED',
        message: `Playing ${recent.length} recently added songs${modeSuffix}.`,
        spokenFeedback: `Playing recently added songs${modeSuffix}.`,
        matchedSongs: recent,
      };
    }

    case 'PLAY_BY_MOOD': {
      const mood = parsed.mood ?? parsed.entity ?? 'melody';
      if (mood === '__ASK_MOOD__') {
        return {
          status: 'unsupported',
          intent: 'PLAY_BY_MOOD',
          message: 'What mood are you in? (Melody, Vibes, Vintage, Iravu, 80s)',
          spokenFeedback: 'What mood are you in?',
          needsFollowUp: true,
          followUpReason: 'clarification',
        };
      }
      const playlist = await findPlaylistSongs(deps.db, mood);
      if (playlist && playlist.songs.length > 0 && playlist.songs[0]) {
        await deps.player.playSong(playlist.songs[0], playlist.songs);
        const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
        return {
          status: 'executed',
          intent: 'PLAY_BY_MOOD',
          message: `Playing ${mood} playlist "${playlist.name}"${modeSuffix}.`,
          spokenFeedback: `Playing ${mood} songs${modeSuffix}.`,
          matchedSongs: playlist.songs,
          matchedPlaylistName: playlist.name,
        };
      }
      const matches = await findMatchingSongs(deps.db, mood, 'any', 0.42);
      if (matches.length > 0 && matches[0]) {
        const songs = matches.map(m => m.song);
        await deps.player.playSong(matches[0].song, songs);
        const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
        return {
          status: 'executed',
          intent: 'PLAY_BY_MOOD',
          message: `Playing ${songs.length} ${mood} songs${modeSuffix}.`,
          spokenFeedback: `Playing ${mood} songs${modeSuffix}.`,
          matchedSongs: songs,
        };
      }
      return {
        status: 'not_found',
        intent: 'PLAY_BY_MOOD',
        message: `No ${mood} songs or playlist found locally.`,
        spokenFeedback: `I could not find ${mood} songs in your library.`,
      };
    }

    case 'RESUME_AZ': {
      await deps.player.resumeAzBookmark?.();
      return {
        status: 'executed',
        intent: 'RESUME_AZ',
        message: 'Resuming your A-Z series from your last song.',
        spokenFeedback: 'Resuming your A to Z series.',
      };
    }

    case 'QUEUE_MOOD_DJ': {
      const currentSongId = deps.player.getCurrentTrackId?.() ?? null;
      if (!currentSongId) {
        return {
          status: 'not_found',
          intent: 'QUEUE_MOOD_DJ',
          message: 'No song is currently playing to match its mood.',
          spokenFeedback: 'Play a song first so I can match its mood.',
        };
      }
      const meta = await getSongMetadataByIdInDb(deps.db, currentSongId);
      const primaryMood = meta?.moodTags
        ?.split(/[,;/|]+/)
        .map(tag => tag.trim())
        .find(Boolean);

      let candidates: DbSongRow[] = [];
      if (primaryMood) {
        candidates = (
          await getFilteredSongsByMetadataInDb(deps.db, {
            mood: primaryMood,
            limit: 30,
          })
        ).filter(song => song.id !== currentSongId);
      }
      if (candidates.length === 0) {
        candidates = (await findSimilarSongs(deps.db, currentSongId, 15)).filter(
          song => song.id !== currentSongId,
        );
      }
      const toQueue = candidates.slice(0, 10);
      if (toQueue.length === 0) {
        return {
          status: 'not_found',
          intent: 'QUEUE_MOOD_DJ',
          message: 'No mood-matching songs found to queue.',
          spokenFeedback: 'I could not find mood matching songs in your library.',
        };
      }
      if (deps.player.playNextBatch) {
        await deps.player.playNextBatch(toQueue);
      } else {
        for (const song of toQueue) {
          await deps.player.addToQueue?.(song);
        }
      }
      const moodLabel = primaryMood ? `${primaryMood} mood` : 'matching';
      return {
        status: 'executed',
        intent: 'QUEUE_MOOD_DJ',
        message: `Queued ${toQueue.length} ${moodLabel} songs.`,
        spokenFeedback: `Queued ${toQueue.length} ${moodLabel} songs.`,
        matchedSongs: toQueue,
      };
    }

    case 'PLAY_SIMILAR': {
      const currentSongId = deps.player.getCurrentTrackId?.() ?? null;
      if (!currentSongId) {
        return {
          status: 'not_found',
          intent: 'PLAY_SIMILAR',
          message: 'No song is currently playing to match similar tracks.',
          spokenFeedback: 'Play a song first so I can find similar ones.',
        };
      }
      const similar = await findSimilarSongs(deps.db, currentSongId, 25);
      if (similar.length === 0 || !similar[0]) {
        return {
          status: 'not_found',
          intent: 'PLAY_SIMILAR',
          message: 'No similar songs found in your library.',
          spokenFeedback: 'I could not find similar songs in your library.',
        };
      }
      await deps.player.playSong(similar[0], similar);
      const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
      return {
        status: 'executed',
        intent: 'PLAY_SIMILAR',
        message: `Playing ${similar.length} similar songs${modeSuffix}.`,
        spokenFeedback: `Playing similar songs${modeSuffix}.`,
        matchedSongs: similar,
      };
    }

    case 'PLAY_FAVORITES':
    case 'PLAY_PLAYLIST': {
      const entity = parsed.entity ?? '';
      if (
        parsed.intent === 'PLAY_FAVORITES' ||
        entity === 'favourites' ||
        entity === 'favorites'
      ) {
        const favs = await findFavoriteSongs(deps.db);
        if (favs.length === 0 || !favs[0]) {
          return {
            status: 'not_found',
            intent: parsed.intent,
            message: 'No favourite songs found in your library.',
            spokenFeedback: 'You have no favourite songs yet.',
          };
        }
        await deps.player.playSong(favs[0], favs);
        const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
        return {
          status: 'executed',
          intent: parsed.intent,
          message: `Playing ${favs.length} favourite songs${modeSuffix}.`,
          spokenFeedback: `Playing your favourites${modeSuffix}.`,
          matchedSongs: favs,
          matchedPlaylistName: 'Favourites',
        };
      }

      const playlist = await findPlaylistSongs(deps.db, entity);
      if (!playlist || playlist.songs.length === 0 || !playlist.songs[0]) {
        return {
          status: 'not_found',
          intent: 'PLAY_PLAYLIST',
          message: `No songs found for playlist "${entity}".`,
          spokenFeedback: `I could not find the playlist ${entity}.`,
        };
      }

      await deps.player.playSong(playlist.songs[0], playlist.songs);
      const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
      return {
        status: 'executed',
        intent: 'PLAY_PLAYLIST',
        message: `Playing playlist "${playlist.name}"${modeSuffix}.`,
        spokenFeedback: `Playing ${playlist.name}${modeSuffix}.`,
        matchedSongs: playlist.songs,
        matchedPlaylistName: playlist.name,
      };
    }

    case 'PLAY_ARTIST': {
      const artistQuery = parsed.entity ?? '';
      const matchedPlaylist = await findPlaylistSongs(
        deps.db,
        artistQuery,
        0.72,
      );
      if (
        matchedPlaylist &&
        matchedPlaylist.songs.length > 0 &&
        matchedPlaylist.songs[0]
      ) {
        await deps.player.playSong(
          matchedPlaylist.songs[0],
          matchedPlaylist.songs,
        );
        const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
        return {
          status: 'executed',
          intent: 'PLAY_PLAYLIST',
          message: `Playing playlist "${matchedPlaylist.name}"${modeSuffix}.`,
          spokenFeedback: `Playing ${matchedPlaylist.name}${modeSuffix}.`,
          matchedSongs: matchedPlaylist.songs,
          matchedPlaylistName: matchedPlaylist.name,
        };
      }

      let matches = await findMatchingSongs(deps.db, artistQuery, 'artist', 0.52);
      if (matches.length === 0) {
        matches = await findMatchingSongs(deps.db, artistQuery, 'album', 0.5);
      }
      if (matches.length === 0) {
        const actorMatches = await getSongsByActorOrMovieInDb(
          deps.db,
          artistQuery,
        );
        if (actorMatches.length > 0 && actorMatches[0]) {
          await deps.player.playSong(actorMatches[0], actorMatches);
          const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
          return {
            status: 'executed',
            intent: 'PLAY_ACTOR',
            message: `Playing ${actorMatches.length} songs for "${artistQuery}"${modeSuffix}.`,
            spokenFeedback: `Playing ${artistQuery} songs${modeSuffix}.`,
            matchedSongs: actorMatches,
          };
        }
      }
      if (matches.length === 0) {
        matches = await findMatchingSongs(deps.db, artistQuery, 'any', 0.48);
      }
      if (matches.length === 0 || !matches[0]) {
        return {
          status: 'not_found',
          intent: 'PLAY_ARTIST',
          message: `No songs found for "${artistQuery}".`,
          spokenFeedback: `No songs found for ${artistQuery}.`,
        };
      }
      const songs = matches.map(m => m.song);
      await deps.player.playSong(matches[0].song, songs);
      const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
      return {
        status: 'executed',
        intent: 'PLAY_ARTIST',
        message: `Playing ${songs.length} songs for "${artistQuery}"${modeSuffix}.`,
        spokenFeedback: `Playing ${artistQuery} songs${modeSuffix}.`,
        matchedSongs: songs,
      };
    }

    case 'PLAY_ACTOR': {
      const actorQuery = parsed.entity ?? '';
      const actorMatches = await getSongsByActorOrMovieInDb(
        deps.db,
        actorQuery,
      );
      if (actorMatches.length === 0 || !actorMatches[0]) {
        return {
          status: 'not_found',
          intent: 'PLAY_ACTOR',
          message: `No songs found for "${actorQuery}".`,
          spokenFeedback: `No songs found for ${actorQuery}.`,
        };
      }
      await deps.player.playSong(actorMatches[0], actorMatches);
      const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
      return {
        status: 'executed',
        intent: 'PLAY_ACTOR',
        message: `Playing ${actorMatches.length} songs for "${actorQuery}"${modeSuffix}.`,
        spokenFeedback: `Playing ${actorQuery} movie songs${modeSuffix}.`,
        matchedSongs: actorMatches,
      };
    }

    case 'PLAY_DECADE': {
      const raw = (parsed.entity ?? '').toLowerCase();
      const range = raw.includes('80')
        ? { label: '80s', start: 1900, end: 1989 }
        : raw.includes('90')
          ? { label: '90s', start: 1990, end: 1999 }
          : raw.includes('2000')
            ? { label: '2000s', start: 2000, end: 2009 }
            : raw.includes('2010')
              ? { label: '2010s', start: 2010, end: 2019 }
              : { label: '2020s', start: 2020, end: 2029 };
      const decadeMatches = await getSongsPaginated(deps.db, {
        decadeStart: range.start,
        decadeEnd: range.end,
        limit: 300,
      });
      if (decadeMatches.length === 0 || !decadeMatches[0]) {
        return {
          status: 'not_found',
          intent: 'PLAY_DECADE',
          message: `No ${range.label} songs found. Run Metadata Sync in Settings first.`,
          spokenFeedback: `No ${range.label} songs found.`,
        };
      }
      await deps.player.playSong(decadeMatches[0], decadeMatches);
      const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
      return {
        status: 'executed',
        intent: 'PLAY_DECADE',
        message: `Playing ${decadeMatches.length} ${range.label} songs${modeSuffix}.`,
        spokenFeedback: `Playing ${range.label} songs${modeSuffix}.`,
        matchedSongs: decadeMatches,
      };
    }

    case 'PLAY_FILTERED': {
      const fc = parsed.filterCriteria ?? {};
      const decadeRaw = (fc.decade ?? '').toLowerCase();
      const decadeRange = decadeRaw.includes('80')
        ? { start: 1900, end: 1989 }
        : decadeRaw.includes('90')
          ? { start: 1990, end: 1999 }
          : decadeRaw.includes('2000')
            ? { start: 2000, end: 2009 }
            : decadeRaw.includes('2010')
              ? { start: 2010, end: 2019 }
              : decadeRaw.includes('2020')
                ? { start: 2020, end: 2029 }
                : undefined;

      const filtered = await getFilteredSongsByMetadataInDb(deps.db, {
        actor: fc.actor,
        musicDirector: fc.musicDirector,
        decadeStart: decadeRange?.start,
        decadeEnd: decadeRange?.end,
        mood: fc.mood,
        limit: 120,
      });

      if (filtered.length === 0 || !filtered[0]) {
        return {
          status: 'not_found',
          intent: 'PLAY_FILTERED',
          message: 'No matching songs found for those filters.',
          spokenFeedback: 'No matching songs found.',
        };
      }

      if (parsed.playbackModifier === 'queue' && deps.player.addToQueue) {
        for (const s of filtered.slice(0, 30)) {
          await deps.player.addToQueue(s);
        }
        const addedCount = Math.min(filtered.length, 30);
        return {
          status: 'executed',
          intent: 'PLAY_FILTERED',
          message: `Queued ${addedCount} matching songs.`,
          spokenFeedback: `Queued ${addedCount} songs.`,
          matchedSongs: filtered,
        };
      }

      await deps.player.playSong(filtered[0], filtered);
      const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
      return {
        status: 'executed',
        intent: 'PLAY_FILTERED',
        message: `Playing ${filtered.length} matching songs${modeSuffix}.`,
        spokenFeedback: `Playing ${filtered.length} songs${modeSuffix}.`,
        matchedSongs: filtered,
      };
    }

    case 'VOICE_ROUTINE': {
      const routine = (parsed.entity ?? '').toLowerCase();
      if (routine === 'good_night') {
        const iravu =
          (await findPlaylistSongs(deps.db, 'iravu', 0.55)) ??
          (await findPlaylistSongs(deps.db, 'இரவு', 0.55)) ??
          (await findPlaylistSongs(deps.db, 'melody', 0.6));
        if (iravu && iravu.songs.length > 0 && iravu.songs[0]) {
          await deps.player.playSong(iravu.songs[0], iravu.songs);
        }
        if (deps.player.setShuffleEnabled) {
          await deps.player.setShuffleEnabled(true);
        }
        deps.player.setSleepTimer?.(30);
        await deps.player.setVolumePercent?.(40);
        return {
          status: 'executed',
          intent: 'VOICE_ROUTINE',
          message: `Good night routine: ${iravu ? `Playing ${iravu.name} in shuffle` : 'Sleep mode'} • 30m timer • 40% volume.`,
          spokenFeedback: `Good night. Playing ${iravu?.name ?? 'night'} songs in shuffle with a 30 minute sleep timer.`,
          matchedSongs: iravu?.songs,
          matchedPlaylistName: iravu?.name,
        };
      }

      const vibes = await findPlaylistSongs(deps.db, 'vibes', 0.6);
      if (vibes && vibes.songs.length > 0 && vibes.songs[0]) {
        await deps.player.playSong(vibes.songs[0], vibes.songs);
      } else {
        const topSongs = await getMostPlayedSongs(deps.db, 50);
        if (topSongs.length > 0 && topSongs[0]) {
          await deps.player.playSong(topSongs[0], topSongs);
        }
      }
      if (deps.player.setShuffleEnabled) {
        await deps.player.setShuffleEnabled(true);
      }
      await deps.player.setVolumePercent?.(70);
      return {
        status: 'executed',
        intent: 'VOICE_ROUTINE',
        message: 'Good morning routine: Playing upbeat favorites in shuffle.',
        spokenFeedback: 'Good morning! Playing your favorite vibes in shuffle.',
      };
    }

    case 'PLAY_ALBUM': {
      const albumQuery = parsed.entity ?? '';
      let matches = await findMatchingSongs(deps.db, albumQuery, 'album', 0.52);
      if (matches.length === 0) {
        const metaMatches = await getSongsByActorOrMovieInDb(
          deps.db,
          albumQuery,
        );
        if (metaMatches.length > 0 && metaMatches[0]) {
          await deps.player.playSong(metaMatches[0], metaMatches);
          const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
          return {
            status: 'executed',
            intent: 'PLAY_ALBUM',
            message: `Playing ${metaMatches.length} songs for "${albumQuery}"${modeSuffix}.`,
            spokenFeedback: `Playing ${albumQuery} songs${modeSuffix}.`,
            matchedSongs: metaMatches,
          };
        }
      }
      if (matches.length === 0) {
        matches = await findMatchingSongs(deps.db, albumQuery, 'any', 0.48);
      }
      if (matches.length === 0 || !matches[0]) {
        return {
          status: 'not_found',
          intent: 'PLAY_ALBUM',
          message: `No songs found in album "${albumQuery}".`,
          spokenFeedback: `No songs found in album ${albumQuery}.`,
        };
      }
      const songs = matches.map(m => m.song);
      await deps.player.playSong(matches[0].song, songs);
      const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
      return {
        status: 'executed',
        intent: 'PLAY_ALBUM',
        message: `Playing album "${matches[0].song.album}"${modeSuffix}.`,
        spokenFeedback: `Playing ${matches[0].song.album}${modeSuffix}.`,
        matchedSongs: songs,
      };
    }

    case 'SEARCH': {
      const searchQuery = parsed.entity ?? '';
      const matches = await findMatchingSongs(deps.db, searchQuery, 'any', 0.45);
      if (matches.length === 0) {
        return {
          status: 'not_found',
          intent: 'SEARCH',
          message: `No matches found for "${searchQuery}".`,
          spokenFeedback: `No results for ${searchQuery}.`,
        };
      }
      return {
        status: 'executed',
        intent: 'SEARCH',
        message: `Found ${matches.length} matching tracks for "${searchQuery}".`,
        spokenFeedback: `Found ${matches.length} matching songs.`,
        matchedSongs: matches.slice(0, 10).map(m => m.song),
      };
    }

    case 'SLEEP_AFTER_SONG':
      deps.player.setSleepAfterCurrentTrack?.(true);
      return {
        status: 'executed',
        intent: 'SLEEP_AFTER_SONG',
        message: 'Playback will stop after the current song finishes.',
        spokenFeedback: 'Okay, I will pause after this song finishes.',
      };

    case 'CLEAR_QUEUE':
      await deps.player.clearQueue?.();
      return {
        status: 'executed',
        intent: 'CLEAR_QUEUE',
        message: 'Cleared the playback queue.',
        spokenFeedback: 'Queue cleared.',
      };

    case 'READ_QUEUE': {
      const upcoming = deps.player.getUpcomingQueue?.() ?? [];
      if (upcoming.length === 0) {
        return {
          status: 'executed',
          intent: 'READ_QUEUE',
          message: 'No upcoming songs in queue.',
          spokenFeedback: 'Your queue is currently empty.',
        };
      }
      const nextThree = upcoming.slice(0, 3);
      const listText = nextThree
        .map((t, i) => `${i + 1}. ${t.title}`)
        .join(', ');
      return {
        status: 'executed',
        intent: 'READ_QUEUE',
        message: `Next in queue: ${listText}.`,
        spokenFeedback: `Up next: ${nextThree.map(t => t.title).join(', ')}.`,
      };
    }

    case 'REMOVE_FROM_QUEUE': {
      const removed = await deps.player.removeFromQueueByQuery?.(parsed.entity);
      if (!removed) {
        return {
          status: 'not_found',
          intent: 'REMOVE_FROM_QUEUE',
          message: 'Could not find that song in the queue.',
          spokenFeedback: 'I could not find that song in the queue.',
        };
      }
      return {
        status: 'executed',
        intent: 'REMOVE_FROM_QUEUE',
        message: `Removed "${removed.title}" from queue.`,
        spokenFeedback: `Removed ${removed.title} from the queue.`,
      };
    }

    case 'SEEK_RELATIVE': {
      const delta = parsed.seekSeconds ?? 15;
      const nextPos = (await deps.player.seekBy?.(delta)) ?? 0;
      const dirLabel = delta >= 0 ? `forward ${delta}s` : `back ${Math.abs(delta)}s`;
      return {
        status: 'executed',
        intent: 'SEEK_RELATIVE',
        message: `Seeked ${dirLabel} (now ${Math.round(nextPos)}s).`,
        spokenFeedback: `Skipped ${dirLabel}.`,
      };
    }

    case 'SEEK_TO': {
      const target = Math.max(0, parsed.seekSeconds ?? 0);
      await deps.player.seekTo?.(target);
      const mins = Math.floor(target / 60);
      const secs = Math.round(target % 60);
      const label = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
      return {
        status: 'executed',
        intent: 'SEEK_TO',
        message: `Jumped to ${label}.`,
        spokenFeedback: `Jumped to ${label}.`,
      };
    }

    case 'SET_SPEED': {
      const rate = parsed.playbackRate ?? 1.0;
      const applied = (await deps.player.setPlaybackRate?.(rate)) ?? rate;
      return {
        status: 'executed',
        intent: 'SET_SPEED',
        message: `Playback speed set to ${applied}x.`,
        spokenFeedback: `Speed set to ${applied}x.`,
      };
    }

    case 'PLAY_NEXT':
    case 'ADD_TO_QUEUE': {
      const songQuery = parsed.entity ?? '';
      const matches = await findMatchingSongs(
        deps.db,
        songQuery,
        'any',
        0.48,
        parsed.versionHint,
      );
      if (matches.length === 0 || !matches[0]) {
        return {
          status: 'not_found',
          intent: parsed.intent,
          message: `Could not find "${songQuery}" in your local library.`,
          spokenFeedback: `I could not find ${songQuery}.`,
        };
      }
      const target = matches[0].song;
      if (parsed.intent === 'PLAY_NEXT') {
        await deps.player.playNext?.(target);
        return {
          status: 'executed',
          intent: 'PLAY_NEXT',
          message: `Playing "${target.title}" next.`,
          spokenFeedback: `Playing ${target.title} next.`,
          matchedSongs: [target],
        };
      }
      await deps.player.addToQueue?.(target);
      return {
        status: 'executed',
        intent: 'ADD_TO_QUEUE',
        message: `Added "${target.title}" to the queue.`,
        spokenFeedback: `Added ${target.title} to the queue.`,
        matchedSongs: [target],
      };
    }

    case 'PLAY_SONG': {
      const songQuery = parsed.entity ?? '';
      let matches = await findMatchingSongs(
        deps.db,
        songQuery,
        'title',
        0.5,
        parsed.versionHint,
      );
      if (matches.length === 0) {
        matches = await findMatchingSongs(
          deps.db,
          songQuery,
          'any',
          0.62,
          parsed.versionHint,
        );
      }
      if (matches.length === 0 || !matches[0]) {
        return {
          status: 'not_found',
          intent: 'PLAY_SONG',
          message: `Could not find "${songQuery}" in your local library.`,
          spokenFeedback: `I could not find ${songQuery}. Please say another song name.`,
          needsFollowUp: true,
          followUpReason: 'clarification',
        };
      }

      if (isAmbiguousSongMatch(matches)) {
        return buildDisambiguationResult(
          songQuery,
          matches.map(m => m.song),
        );
      }

      const best = matches[0].song;
      if ((matches[0]?.score ?? 0) < 0.85) {
        const matchedPlaylist = await findPlaylistSongs(deps.db, songQuery, 0.78);
        if (
          matchedPlaylist &&
          matchedPlaylist.songs.length > 0 &&
          matchedPlaylist.songs[0]
        ) {
          await deps.player.playSong(
            matchedPlaylist.songs[0],
            matchedPlaylist.songs,
          );
          const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
          return {
            status: 'executed',
            intent: 'PLAY_PLAYLIST',
            message: `Playing playlist "${matchedPlaylist.name}"${modeSuffix}.`,
            spokenFeedback: `Playing ${matchedPlaylist.name}${modeSuffix}.`,
            matchedSongs: matchedPlaylist.songs,
            matchedPlaylistName: matchedPlaylist.name,
          };
        }
      }
      const modeSuffix = await applyPlaybackModifier(deps.player, parsed);
      if (deps.player.playInterruptingSong && deps.player.hasActiveQueue?.()) {
        await deps.player.playInterruptingSong(best);
      } else {
        await deps.player.playSong(best, matches.map(m => m.song));
      }
      return {
        status: 'executed',
        intent: 'PLAY_SONG',
        message: `Playing "${best.title}" by ${best.artist}${modeSuffix}.`,
        spokenFeedback: `Playing ${best.title}${modeSuffix}.`,
        matchedSongs: [best],
      };
    }

    case 'HELP':
      return {
        status: 'executed',
        intent: 'HELP',
        message:
          'Try: "Play Kolaveri Di", "Play Anirudh songs", "Next song", "Pause", or "Add this to favourites".',
        spokenFeedback:
          'You can ask me to play a song, artist, album, favourites, or control playback.',
      };

    case 'CANCEL':
      return {
        status: 'executed',
        intent: 'CANCEL',
        message: 'Cancelled.',
        spokenFeedback: 'Okay, cancelled.',
      };

    case 'UNKNOWN':
    default: {
      const cleanedFallback = parsed.normalizedText
        .replace(
          /\b(hey|ok|nancy|nanc|play|song|songs|paatu|music|pannu|podu|please|oru|the|a|an|this|that|intha|antha)\b/gi,
          ' ',
        )
        .replace(/\s+/g, ' ')
        .trim();
      if (cleanedFallback.length >= 3) {
        const matches = await findMatchingSongs(
          deps.db,
          cleanedFallback,
          'title',
          0.72,
          parsed.versionHint,
        );
        if (matches.length > 0 && matches[0]) {
          if (isAmbiguousSongMatch(matches)) {
            return buildDisambiguationResult(
              cleanedFallback,
              matches.map(m => m.song),
            );
          }
          const best = matches[0].song;
          if (deps.player.playInterruptingSong && deps.player.hasActiveQueue?.()) {
            await deps.player.playInterruptingSong(best);
          } else {
            await deps.player.playSong(best, matches.map(m => m.song));
          }
          return {
            status: 'executed',
            intent: 'PLAY_SONG',
            message: `Playing "${best.title}" by ${best.artist}.`,
            spokenFeedback: `Playing ${best.title}.`,
            matchedSongs: [best],
          };
        }
      }
      return {
        status: 'unsupported',
        intent: parsed.intent,
        message: `Sorry, I didn't understand "${rawText}".`,
        spokenFeedback: 'Sorry, I did not understand that. Please say your command again.',
        needsFollowUp: true,
        followUpReason: 'clarification',
      };
    }
  }
}

async function applyPlaybackModifier(
  player: VoicePlaybackActions,
  parsed: ParsedCommand,
): Promise<string> {
  if (parsed.playbackModifier === 'shuffle') {
    if (player.setShuffleEnabled) {
      await player.setShuffleEnabled(true);
    } else {
      await player.toggleShuffle();
    }
    return ' in shuffle mode';
  }
  if (parsed.playbackModifier === 'loop') {
    if (player.setRepeatMode) {
      await player.setRepeatMode(
        parsed.intent === 'PLAY_SONG' ? 'one' : 'all',
      );
    } else {
      await player.cycleRepeat();
    }
    return ' in loop mode';
  }
  return '';
}

export async function executeVoiceCommand(
  rawText: string,
  deps: {
    db: DatabaseExecutor;
    player: VoicePlaybackActions;
    context?: ConversationContext | null;
    overrideParsed?: ParsedCommand;
  },
): Promise<CommandExecutionResult> {
  const result = await executeInner(rawText, deps, deps.overrideParsed);

  await logVoiceCommandHistory(deps.db, {
    recognizedText: rawText,
    detectedIntent: result.intent,
    matchedSongId: result.matchedSongs?.[0]?.id ?? null,
    executionStatus: result.status,
  });
  return result;
}
