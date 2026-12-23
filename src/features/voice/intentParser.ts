import { ParsedCommand, TrackVersionHint } from './voiceTypes';

const TAMIL_WORD_MAP: Array<[RegExp, string]> = [
  [/நிறுத்து/g, 'niruthu'],
  [/பாட்டு/g, 'paatu'],
  [/பாடல்கள்/g, 'songs'],
  [/பாடல்/g, 'paatu'],
  [/அடுத்த/g, 'adutha'],
  [/பின்னாடி/g, 'adutha'],
  [/முந்தைய/g, 'munthaiya'],
  [/முன்னாடி/g, 'munthaiya'],
  [/திரும்ப/g, 'thirumba'],
  [/மீண்டும்/g, 'thirumba'],
  [/பிடித்த/g, 'favourite'],
  [/சத்தம்/g, 'volume'],
  [/குறை/g, 'korai'],
  [/அதிகம்/g, 'athigam'],
  [/போடு/g, 'podu'],
  [/பண்ணு/g, 'pannu'],
  [/தேடு/g, 'thedu'],
  [/உதவி/g, 'help'],
  [/ரத்து/g, 'cancel'],
  [/தொடர்/g, 'resume'],
  [/என்/g, 'en'],
  [/இந்த/g, 'indha'],
  [/என்ன/g, 'enna'],
];

const MOOD_KEYWORDS = [
  'romantic',
  'melody',
  'sad',
  'chill',
  'party',
  'workout',
  'devotional',
  'kuthu',
  'happy',
  'sleep',
  'focus',
  'lofi',
] as const;

export function normalizeCommandText(rawText: string): string {
  let text = rawText.toLowerCase();
  for (const [pattern, replacement] of TAMIL_WORD_MAP) {
    text = text.replace(pattern, ` ${replacement} `);
  }
  return text
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\b(paatta|paata|paattu)\b/g, 'paatu')
    .replace(/\b(blair|blay|pley|plaid)\b/g, 'play')
    .replace(/\b(favorites|favourites|favorite)\b/g, 'favourite')
    .replace(/\b(pannunga|panu)\b/g, 'pannu')
    .replace(/\b(podunga)\b/g, 'podu')
    .replace(/\b(niruthunga)\b/g, 'niruthu')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:hey|ok|hi)\s+(?:nancy|nanc|nance|logi|isai)\s*/i, '')
    .replace(/^(?:nancy|nanc|nance)\s+/i, '')
    .replace(/^(?:please|can you|could you|would you|just|now)\s+/i, '')
    .trim();
}

function detectLanguageHint(
  rawText: string,
  normalized: string,
): 'en' | 'ta' | 'tanglish' {
  if (/[\u0B80-\u0BFF]/.test(rawText)) {
    return 'ta';
  }
  if (
    /\b(pannu|podu|niruthu|paatu|adutha|thirumba|korai|athigam|ethu|en|indha|enna|konjam|munthaiya|pudhusa|thedu)\b/.test(
      normalized,
    )
  ) {
    return 'tanglish';
  }
  return 'en';
}

function extractVersionHint(text: string): TrackVersionHint | undefined {
  if (/\bremix\b/.test(text)) {
    return 'remix';
  }
  if (/\b(instrumental|karaoke|bgm)\b/.test(text)) {
    return 'instrumental';
  }
  if (/\boriginal\b/.test(text)) {
    return 'original';
  }
  return undefined;
}

function extractPlaybackModifier(text: string): {
  modifier?: 'shuffle' | 'loop';
  stripped: string;
} {
  let modifier: 'shuffle' | 'loop' | undefined;
  let stripped = text;

  const shufflePattern =
    /\b(?:(?:in|with|on)\s+(?:shuffle|shuffled)(?:\s+mode)?|shuffle\s+mode)\b/g;
  if (shufflePattern.test(stripped)) {
    modifier = 'shuffle';
    stripped = stripped.replace(shufflePattern, ' ');
  }

  const loopPattern =
    /\b(?:(?:in|with|on)\s+(?:loop|repeat)(?:\s+mode)?|(?:loop|repeat)\s+mode)\b/g;
  if (loopPattern.test(stripped)) {
    modifier = 'loop';
    stripped = stripped.replace(loopPattern, ' ');
  }

  return {
    modifier,
    stripped: stripped.replace(/\s+/g, ' ').trim(),
  };
}

function cleanEntity(text: string): string {
  return text
    .replace(
      /\b(the|my|a|an|song|songs|track|tracks|music|paatu|please|pannu|podu|play|movie|film|padam|hits)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseVoiceCommand(rawText: string): ParsedCommand {
  const normalized = normalizeCommandText(rawText);
  const { modifier: playbackModifier, stripped: playNormalized } =
    extractPlaybackModifier(normalized);
  const languageHint = detectLanguageHint(rawText, normalized);
  const versionHint = extractVersionHint(playNormalized);

  const build = (
    intent: ParsedCommand['intent'],
    confidence: number,
    extra: Partial<ParsedCommand> = {},
  ): ParsedCommand => ({
    intent,
    rawText,
    normalizedText: normalized,
    languageHint,
    ...(versionHint ? { versionHint } : {}),
    ...(playbackModifier && intent.startsWith('PLAY_')
      ? { playbackModifier }
      : {}),
    ...extra,
    confidence,
  });

  if (!normalized) {
    return build('UNKNOWN', 0);
  }

  // 1. CANCEL
  if (
    /^(cancel|never mind|nevermind|forget it|stop listening|vendam|vena|onnum vendam)$/.test(
      normalized,
    )
  ) {
    return build('CANCEL', 1);
  }

  // 2. HELP
  if (
    /^(help|what can you do|commands|show commands|enna panna mudiyum|udavi)$/.test(
      normalized,
    )
  ) {
    return build('HELP', 1);
  }

  // 3. CURRENT_SONG
  if (
    /^(what song is this|whats playing|what is playing|current song|which song|song name|indha song enna|indha paatu enna|enna paatu|idhu enna paatu)$/.test(
      normalized,
    )
  ) {
    return build('CURRENT_SONG', 1);
  }

  // 3b. VOICE_ROUTINE (Good night / Good morning)
  if (/^(good night|goodnight|sleep mode|thoonga poren)( nancy| nanc)?$/.test(normalized)) {
    return build('VOICE_ROUTINE', 0.96, { entity: 'good_night' });
  }
  if (/^(good morning|morning vibes)( nancy| nanc)?$/.test(normalized)) {
    return build('VOICE_ROUTINE', 0.96, { entity: 'good_morning' });
  }

  // 3c. READ_QUEUE / REMOVE_FROM_QUEUE
  if (
    /\b(adutha|upcoming|next)\b.*\b(songs?|tracks?|queue)\b/.test(normalized) &&
    /\b(enna|what|read|show|list)\b/.test(normalized)
  ) {
    return build('READ_QUEUE', 0.94);
  }
  if (
    /\bqueue\b/.test(normalized) &&
    /\b(remove|delete|neekku)\b/.test(normalized)
  ) {
    return build('REMOVE_FROM_QUEUE', 0.92);
  }

  // 3d. SEEK_TO & SEEK_RELATIVE
  const seekMinSecMatch = normalized.match(
    /(?:skip to|go to|seek to|jump to)?\s*(\d{1,2})\s*(?:min|mins|minute|minutes)\s*(?:(\d{1,2})\s*(?:sec|secs|second|seconds))?\s*(?:-?ku)?\s*(?:skip|po|go|seek)?/,
  );
  if (
    seekMinSecMatch?.[1] &&
    /\b(skip|go|seek|jump|po)\b/.test(normalized) &&
    !/\b(sleep|timer)\b/.test(normalized)
  ) {
    const mins = Number(seekMinSecMatch[1]);
    const secs = Number(seekMinSecMatch[2] ?? 0);
    return build('SEEK_TO', 0.92, { seekSeconds: mins * 60 + secs });
  }
  const seekRelMatch = normalized.match(
    /(\d{1,3})\s*(?:sec|secs|second|seconds)\s*(forward|ahead|rewind|back|backward|pinnaadi|munnaadi)/,
  );
  if (seekRelMatch?.[1] && seekRelMatch?.[2]) {
    const secs = Number(seekRelMatch[1]);
    const isBack = /rewind|back|backward|pinnaadi/.test(seekRelMatch[2]);
    return build('SEEK_RELATIVE', 0.94, {
      seekSeconds: isBack ? -secs : secs,
    });
  }

  // 3e. SET_SPEED
  const speedMatch = normalized.match(
    /(?:speed|slowed|fast|rate)\s*(?:to)?\s*(\d(?:\.\d{1,2})?)\s*x?/,
  );
  if (speedMatch?.[1] && /\b(speed|slowed|rate|vei|podu|set)\b/.test(normalized)) {
    const rate = Math.min(2.0, Math.max(0.5, Number(speedMatch[1])));
    return build('SET_SPEED', 0.93, { playbackRate: rate });
  }

  // 4. PAUSE
  if (
    /^(pause|pause the music|pause music|music pause|pause pannu|paatu pause pannu)$/.test(
      normalized,
    )
  ) {
    return build('PAUSE', 1);
  }

  // 5. STOP
  if (
    /^(stop|stop the music|stop music|music stop|music stop pannu|stop pannu|niruthu|paatu niruthu)$/.test(
      normalized,
    )
  ) {
    return build('STOP', 1);
  }

  // 6. RESUME / GENERIC PLAY A SONG
  if (
    /^(play|play music|play a song|play song|play some song|play any song|play a track|play track|play a cong|play cong|paatu podu|song podu|oru paatu podu|resume|resume music|resume the music|continue|continue music|unpause|resume pannu|thirumba thodangu)$/.test(
      normalized,
    )
  ) {
    return build('RESUME', 1);
  }

  // 6b. PLAY SONGS -> ASK MOOD
  if (
    /^(?:play\s+(?:some\s+)?songs|songs\s+(?:play\s+)?(?:pannu|podu)|paatu\s+ellam\s+(?:podu|pannu))$/.test(
      playNormalized,
    )
  ) {
    return build('PLAY_BY_MOOD', 0.95, {
      mood: '__ASK_MOOD__',
      entity: '__ASK_MOOD__',
    });
  }

  // 7. REPLAY
  if (
    /^(replay|play again|play the song again|play that again|restart|restart song|thirumba play pannu|thirumba podu|marupadiyum podu)$/.test(
      normalized,
    )
  ) {
    return build('REPLAY', 1);
  }

  // 8. NEXT
  if (
    /^(next|play next|play next song|play the next song|play next track|next song|next track|next one|skip|skip song|skip this song|skip the song|skip current song|skip track|next song podu|next podu|skip pannu|indha paatu skip pannu|indha song skip pannu|adutha paatu|adutha paatu podu)$/.test(
      normalized,
    )
  ) {
    return build('NEXT', 1);
  }

  // 9. PREVIOUS
  if (
    /^(previous|play previous|play previous song|play the previous song|play previous track|previous song|previous track|prev|back|last song|previous podu|previous song podu|munthaiya paatu|muthal paatu)$/.test(
      normalized,
    )
  ) {
    return build('PREVIOUS', 1);
  }

  // 10. SHUFFLE
  if (
    /^(?:turn\s+on\s+|enable\s+)?shuffle(?:\s+on|\s+songs|\s+my\s+songs|\s+all|\s+music|\s+pannu|\s+podu)?$/.test(
      normalized,
    ) ||
    /^kalakki\s+podu$/.test(normalized)
  ) {
    const explicitOn = /\b(on|enable)\b/.test(normalized);
    return build('SHUFFLE', 1, explicitOn ? { entity: 'on' } : {});
  }
  if (/^(?:turn\s+off\s+|disable\s+)shuffle$/.test(normalized) || /^shuffle\s+(?:off|stop)$/.test(normalized)) {
    return build('SHUFFLE', 1, { entity: 'off' });
  }

  // 11. REPEAT_ONE
  if (
    /^(repeat one|repeat this song|repeat current song|repeat current|loop one|loop this song|loop current song|oru paatu repeat)$/.test(
      normalized,
    )
  ) {
    return build('REPEAT_ONE', 1);
  }

  // 12. REPEAT_ALL
  if (
    /^(repeat all|repeat queue|repeat playlist|loop all|loop on|turn on loop|repeat on|turn on repeat|ellaam repeat)$/.test(
      normalized,
    )
  ) {
    return build('REPEAT_ALL', 1);
  }

  // 13. REPEAT (toggle/off)
  if (/^(?:repeat\s+off|loop\s+off|turn\s+off\s+(?:repeat|loop))$/.test(normalized)) {
    return build('REPEAT', 1, { entity: 'off' });
  }
  if (/^(repeat|repeat song|repeat track|repeat pannu|loop|loop song|loop pannu)$/.test(normalized)) {
    return build('REPEAT', 1);
  }

  // 14. ADD_FAVORITE
  if (
    /\b(favourite|favourites|like|liked)\b/.test(normalized) &&
    /\b(add|save|ser|pannu)\b/.test(normalized) &&
    !/\b(play|podu|remove|unlike|eduthudu)\b/.test(normalized)
  ) {
    return build('ADD_FAVORITE', 0.96);
  }
  if (
    /^(add this to favourite|add this song to favourite|add to liked songs|add this to liked songs|add this song to liked songs|like this song|favourite this)$/.test(
      normalized,
    )
  ) {
    return build('ADD_FAVORITE', 0.98);
  }

  // 15. REMOVE_FAVORITE
  if (
    (/\b(favourite|favourites|like|liked)\b/.test(normalized) &&
      /\b(remove|delete|unlike|eduthudu)\b/.test(normalized)) ||
    /^(unlike this song|unfavourite|remove from favourite|remove from liked songs)$/.test(
      normalized,
    )
  ) {
    return build('REMOVE_FAVORITE', 0.96);
  }

  // 15a. CREATE_PLAYLIST / REMOVE_FROM_PLAYLIST
  const createPlaylistEn = normalized.match(
    /^(?:create|make|new)\s+(?:a\s+)?playlist\s+(.+)$/,
  );
  if (createPlaylistEn?.[1]) {
    const playlistName = createPlaylistEn[1].replace(/\s+playlist$/i, '').trim();
    if (playlistName) {
      return build('CREATE_PLAYLIST', 0.94, { entity: playlistName });
    }
  }
  const createPlaylistTa = normalized.match(
    /^(.+?)\s+playlist\s+(?:create|make|uruvakku)\s*(?:pannu|podu)?$/,
  );
  if (createPlaylistTa?.[1]) {
    const playlistName = createPlaylistTa[1].trim();
    if (playlistName) {
      return build('CREATE_PLAYLIST', 0.94, { entity: playlistName });
    }
  }

  const removeFromPlaylistEn = normalized.match(
    /^(?:remove|delete)\s+(?:this\s+(?:song|track)|current\s+(?:song|track)|it)\s+from\s+(?:the\s+)?(?:playlist\s+)?(.+?)(?:\s+playlist)?$/,
  );
  if (removeFromPlaylistEn?.[1]) {
    const playlistName = removeFromPlaylistEn[1].trim();
    if (
      playlistName &&
      playlistName !== 'favourite' &&
      playlistName !== 'favourites' &&
      playlistName !== 'liked songs'
    ) {
      return build('REMOVE_FROM_PLAYLIST', 0.94, { entity: playlistName });
    }
  }
  const removeFromPlaylistTa = normalized.match(
    /^(.+?)\s+playlist(?:\s*la|\s+la|\s+irundhu|\s+la\s+irundhu)?\s+(?:indha\s+(?:song|paatu|paata)\s+)?(?:remove|delete)\s+(?:pannu|podu)$/,
  );
  if (removeFromPlaylistTa?.[1]) {
    const playlistName = removeFromPlaylistTa[1].trim();
    if (playlistName) {
      return build('REMOVE_FROM_PLAYLIST', 0.94, { entity: playlistName });
    }
  }

  // 15b. ADD_TO_PLAYLIST
  if (
    /^(?:add|save)\s+(?:this\s+|current\s+)?(?:song\s+|track\s+)?to\s+(?:a\s+|the\s+)?playlist$/.test(
      normalized,
    ) ||
    /^(?:indha\s+)?(?:song|paatu|paata)?\s*playlist\s*(?:la|il)?\s*(?:add|ser)\s*(?:pannu|podu)?$/.test(
      normalized,
    )
  ) {
    return build('ADD_TO_PLAYLIST', 0.95, { entity: '' });
  }
  const addToPlaylistEn = normalized.match(
    /^(?:add|save)\s+(?:this\s+|current\s+)?(?:song\s+|track\s+)?to\s+(?:playlist\s+)?(.+?)(?:\s+playlist)?$/,
  );
  if (addToPlaylistEn?.[1]) {
    const playlistName = addToPlaylistEn[1].trim();
    if (
      playlistName &&
      playlistName !== 'favourite' &&
      playlistName !== 'favourites' &&
      playlistName !== 'liked' &&
      playlistName !== 'liked songs' &&
      playlistName !== 'queue'
    ) {
      return build('ADD_TO_PLAYLIST', 0.95, { entity: playlistName });
    }
  }
  const addToPlaylistTa = normalized.match(
    /^(?:indha\s+)?(?:song|paatu|paata)\s+(.+?)\s+playlist\s*(?:la|il)?\s*(?:add|ser)\s*(?:pannu|podu)?$/,
  );
  if (addToPlaylistTa?.[1]) {
    return build('ADD_TO_PLAYLIST', 0.95, { entity: addToPlaylistTa[1].trim() });
  }

  // 15c. SET_SONG_ALIAS
  const setAliasEn = normalized.match(
    /^(?:call|nickname|alias|save)\s+(?:this|current)\s+(?:song|track)\s+(?:as\s+)?(.+)$/,
  );
  if (setAliasEn?.[1]) {
    return build('SET_SONG_ALIAS', 0.94, { entity: setAliasEn[1].trim() });
  }
  const setAliasTa = normalized.match(
    /^(?:indha\s+)?(?:song|paatu)\s+(?:ku|kku)\s+(.+?)\s+(?:nu\s+)?(?:nickname|alias|name)\s*(?:vai|set\s*pannu|save\s*pannu)$/,
  );
  if (setAliasTa?.[1]) {
    return build('SET_SONG_ALIAS', 0.94, { entity: setAliasTa[1].trim() });
  }

  // 16. SLEEP_TIMER
  if (
    /\b(sleep timer|sleep time|timer|nimisham)\b/.test(normalized) ||
    /^(?:set\s+)?sleep\s+(?:for\s+)?(?:\d{1,3}|five|ten|fifteen|twenty|thirty|forty\s*five|sixty)\b/.test(
      normalized,
    ) ||
    /^sleep\s+(?:off|cancel|stop)$/.test(normalized)
  ) {
    if (/\boff\b|\bcancel\b|\bstop\b/.test(normalized)) {
      return build('SLEEP_TIMER', 0.95, { timerMinutes: 0 });
    }
    const wordMinutes: Record<string, number> = {
      five: 5,
      ten: 10,
      fifteen: 15,
      twenty: 20,
      thirty: 30,
      'forty five': 45,
      sixty: 60,
    };
    const minMatch = normalized.match(/\b(\d{1,3})\b/);
    let parsedMins = minMatch ? Number(minMatch[1]) : 30;
    if (!minMatch) {
      for (const [word, val] of Object.entries(wordMinutes)) {
        if (normalized.includes(word)) {
          parsedMins = val;
          break;
        }
      }
    }
    const minutes = Math.min(240, Math.max(1, parsedMins));
    return build('SLEEP_TIMER', 0.94, { timerMinutes: minutes });
  }

  // 17. SET_VOLUME
  const setVolMatch = normalized.match(
    /^(?:set\s+)?volume\s+(?:to\s+)?(\d{1,3})(?:\s*percent)?$/,
  );
  if (setVolMatch?.[1]) {
    const level = Math.min(100, Math.max(0, Number(setVolMatch[1])));
    return build('SET_VOLUME', 0.96, { volumeLevel: level });
  }

  // 18. VOLUME_UP
  if (
    /^(volume up|increase volume|increase the volume|louder|turn up volume|volume athigam pannu|volume ethu|sound ethu)$/.test(
      normalized,
    )
  ) {
    return build('VOLUME_UP', 1);
  }

  // 19. VOLUME_DOWN
  if (
    /^(volume down|decrease volume|decrease the volume|quieter|lower volume|turn down volume|volume konjam korai|volume korai|sound korai)$/.test(
      normalized,
    )
  ) {
    return build('VOLUME_DOWN', 1);
  }

  // 20. PLAY_FAVORITES
  if (
    /\b(favourite|favourite songs|liked songs)\b/.test(playNormalized) &&
    /\b(play|pannu|podu|en)\b/.test(playNormalized)
  ) {
    return build('PLAY_FAVORITES', 0.96, { entity: 'favourites' });
  }

  // 21. PLAY_RECENTLY_ADDED
  if (
    /\b(recently added|new songs|latest songs|pudhusa add panna|recent songs)\b/.test(
      playNormalized,
    )
  ) {
    return build('PLAY_RECENTLY_ADDED', 0.94);
  }

  // 3c. RESUME_AZ
  if (
    /\b(a\s*[-to]*\s*z|az)\b/.test(normalized) &&
    /\b(resume|continue|play|podu|pannu|series|order|bookmark)\b/.test(
      normalized,
    )
  ) {
    return build('RESUME_AZ', 0.96);
  }

  // 21b. QUEUE_MOOD_DJ & PLAY_SIMILAR
  if (
    /(?:intha|indha|idhu|this)\s+(?:song|paatu|track|mood)?\s*(?:maari|madhiri|maadhiri|like|matching|mood).*(?:queue|adutha|next)/i.test(
      playNormalized,
    ) ||
    /(?:queue|adutha)\s+(?:\d+\s+)?(?:songs?|tracks?)\s+(?:matching\s+this\s+mood|like\s+this|in\s+this\s+mood)/i.test(
      playNormalized,
    )
  ) {
    return build('QUEUE_MOOD_DJ', 0.95);
  }

  if (
    /^(?:play\s+)?(?:similar|related|like\s+this)\s*(?:songs|music|tracks)?$/.test(
      playNormalized,
    ) ||
    /^(?:play\s+)?songs\s+(?:like\s+this|similar\s+to\s+this)$/.test(
      playNormalized,
    ) ||
    /^(?:idhu|indha\s+paatu)\s+(?:maari|madhiri|maadhiri)\s+(?:songs|paatu)\s*(?:podu|pannu|play\s+pannu)?$/.test(
      playNormalized,
    )
  ) {
    return build('PLAY_SIMILAR', 0.94);
  }

  // 22. PLAY_PLAYLIST (before mood so "playlist Chill Mix" matches PLAY_PLAYLIST)
  const playlistEn = playNormalized.match(/^(?:play\s+)?playlist\s+(.+)$/);
  if (playlistEn?.[1]) {
    return build('PLAY_PLAYLIST', 0.9, { entity: cleanEntity(playlistEn[1]) });
  }
  const playlistTa = playNormalized.match(
    /^(.+?)\s+playlist\s+(?:play\s+)?(?:pannu|podu)$/,
  );
  if (playlistTa?.[1]) {
    return build('PLAY_PLAYLIST', 0.9, { entity: cleanEntity(playlistTa[1]) });
  }

  // 23. PLAY_ALBUM
  const albumEn = playNormalized.match(/^(?:play\s+)?album\s+(.+)$/);
  if (albumEn?.[1]) {
    return build('PLAY_ALBUM', 0.9, { entity: cleanEntity(albumEn[1]) });
  }
  const albumTa = playNormalized.match(
    /^(.+?)\s+album\s+(?:play\s+)?(?:pannu|podu)$/,
  );
  if (albumTa?.[1]) {
    return build('PLAY_ALBUM', 0.9, { entity: cleanEntity(albumTa[1]) });
  }

  // 24. PLAY_BY_MOOD
  for (const mood of MOOD_KEYWORDS) {
    if (
      playNormalized.includes(mood) &&
      /\b(song|songs|paatu|mood|music|mix)\b/.test(playNormalized)
    ) {
      return build('PLAY_BY_MOOD', 0.92, { mood, entity: mood });
    }
  }

  // 25. PLAY_ARTIST (including contextual "another song by this artist")
  if (
    /^(?:play\s+)?(?:another|more|one more)\s+(?:song|songs|track)\s+(?:by|from)\s+(?:this|the same)\s+artist$/.test(
      playNormalized,
    ) ||
    /^(?:indha\s+artist|same\s+artist)\s+(?:vera\s+paatu|songs)\s*(?:podu|pannu)?$/.test(
      playNormalized,
    )
  ) {
    return build('PLAY_ARTIST', 0.94, { entity: '__CONTEXT_ARTIST__' });
  }
  if (
    /^(?:play\s+)?(?:another|more|one more)\s+(?:song|songs|track)\s+(?:from|in)\s+(?:this|the same)\s+album$/.test(
      playNormalized,
    )
  ) {
    return build('PLAY_ALBUM', 0.94, { entity: '__CONTEXT_ALBUM__' });
  }

  // 24b. PLAY_DECADE / PLAY_FILTERED (e.g. "80s Ilaiyaraaja melodies queue pannu")
  const decadeMatch = playNormalized.match(
    /\b(1980s|80s|eighties|1990s|90s|nineties|2000s|2010s|2020s)\b/,
  );
  if (
    decadeMatch?.[1] &&
    /\b(song|songs|paatu|hits|music|mix|melody|melodies|play|queue|pannu|podu)\b/.test(
      playNormalized,
    )
  ) {
    const rawDecade = decadeMatch[1];
    const normDecade =
      rawDecade === 'eighties' || rawDecade === '1980s'
        ? '80s'
        : rawDecade === 'nineties' || rawDecade === '1990s'
          ? '90s'
          : rawDecade;
    const directorMatch = playNormalized.match(
      /\b(ilaiyaraaja|ilayaraja|arr|rahman|anirudh|yuvan|harris|vidyasagar|deva|santhosh|gv prakash)\b/,
    );
    const moodMatch = playNormalized.match(
      /\b(melody|melodies|sad|mass|love|kuthu|romantic|retro|classic)\b/,
    );
    const wantsQueue = /\b(queue|add to queue)\b/.test(playNormalized);
    if (directorMatch?.[1] || moodMatch?.[1] || wantsQueue) {
      const moodNorm =
        moodMatch?.[1] === 'melodies' ? 'melody' : moodMatch?.[1];
      return build('PLAY_FILTERED', 0.94, {
        entity: normDecade,
        playbackModifier: wantsQueue ? 'queue' : undefined,
        filterCriteria: {
          decade: normDecade,
          ...(directorMatch?.[1] ? { musicDirector: directorMatch[1] } : {}),
          ...(moodNorm ? { mood: moodNorm } : {}),
        },
      });
    }
    return build('PLAY_DECADE', 0.93, { entity: normDecade });
  }

  const artistTa = playNormalized.match(
    /^(.+?)\s+(?:song|songs|paatu)\s+(?:play\s+)?(?:pannu|podu)$/,
  );
  if (artistTa?.[1]) {
    return build('PLAY_ARTIST', 0.92, { entity: cleanEntity(artistTa[1]) });
  }
  const artistEn = playNormalized.match(/^play\s+(.+?)\s+(?:song|songs|hits)$/);
  if (artistEn?.[1]) {
    return build('PLAY_ARTIST', 0.92, { entity: cleanEntity(artistEn[1]) });
  }
  const artistBy = playNormalized.match(
    /^play\s+(?:another\s+)?(?:songs?\s+)?(?:by|artist)\s+(.+)$/,
  );
  if (artistBy?.[1]) {
    return build('PLAY_ARTIST', 0.9, { entity: cleanEntity(artistBy[1]) });
  }

  // 26. SEARCH
  const searchMatch = normalized.match(/^(?:search|find)(?:\s+for)?\s+(.+)$/);
  if (searchMatch?.[1]) {
    return build('SEARCH', 0.9, { entity: cleanEntity(searchMatch[1]) });
  }
  const searchTa = normalized.match(/^(.+?)\s+thedu$/);
  if (searchTa?.[1]) {
    return build('SEARCH', 0.88, { entity: cleanEntity(searchTa[1]) });
  }

  // 26b. SLEEP_AFTER_SONG
  if (
    /^(?:stop|pause)\s+(?:music\s+)?after\s+(?:this|current)\s+(?:song|track)$/.test(
      normalized,
    ) ||
    /^(?:indha\s+)?(?:song|paatu)\s+mudinja\s*(?:aprm|apram|pin|piragu)?\s*(?:stop|pause)\s*(?:pannu)?$/.test(
      normalized,
    )
  ) {
    return build('SLEEP_AFTER_SONG', 0.96);
  }

  // 26c. CLEAR_QUEUE
  if (/^(?:clear|empty)\s+(?:the\s+)?queue$/.test(normalized) || /^queue\s+clear\s+pannu$/.test(normalized)) {
    return build('CLEAR_QUEUE', 0.96);
  }

  // 26d. PLAY_NEXT & ADD_TO_QUEUE (before PLAY_SONG so "play X next" doesn't match PLAY_SONG)
  const playNextEn = normalized.match(/^play\s+(.+?)\s+next$/);
  if (playNextEn?.[1]) {
    const entity = cleanEntity(playNextEn[1]);
    if (entity) {
      return build('PLAY_NEXT', 0.93, { entity });
    }
  }
  const addQueueEn = normalized.match(
    /^(?:add|queue)\s+(.+?)\s+(?:to\s+(?:the\s+)?queue)$/,
  );
  if (addQueueEn?.[1]) {
    const entity = cleanEntity(addQueueEn[1]);
    if (entity) {
      return build('ADD_TO_QUEUE', 0.93, { entity });
    }
  }
  const queuePrefix = normalized.match(/^queue\s+(.+)$/);
  if (queuePrefix?.[1]) {
    const entity = cleanEntity(queuePrefix[1]);
    if (entity) {
      return build('ADD_TO_QUEUE', 0.9, { entity });
    }
  }

  // 27. PLAY_SONG
  const playTaPrefix = playNormalized.match(/^(?:paatu\s+)?podu\s+(.+)$/);
  if (playTaPrefix?.[1]) {
    const entity = cleanEntity(playTaPrefix[1]);
    if (entity) {
      return build('PLAY_SONG', 0.85, { entity });
    }
  }
  const playTa = playNormalized.match(/^(.+?)\s+(?:play\s+pannu|pannu|podu)$/);
  if (playTa?.[1]) {
    const entity = cleanEntity(playTa[1]);
    if (entity) {
      return build('PLAY_SONG', 0.85, { entity });
    }
  }
  const playEn = playNormalized.match(/^play\s+(.+)$/);
  if (playEn?.[1]) {
    const entity = cleanEntity(playEn[1]);
    if (entity) {
      return build('PLAY_SONG', 0.88, { entity });
    }
  }

  return build('UNKNOWN', 0);
}
