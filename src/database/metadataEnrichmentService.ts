import { DatabaseExecutor } from './client';
import {
  DbSongMetadataInput,
  getMetadataEnrichmentStatsInDb,
  getUnenrichedSongsInDb,
  upsertSongMetadataBatchInDb,
} from './songRepository';
import { cleanMetadataTagText } from './tagCleaner';

const ENRICH_BATCH_SIZE = 35;
const CANDIDATE_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-3.0-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];
const GEMINI_BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta/models';

const sleep = (ms: number) =>
  new Promise<void>(resolve => {
    setTimeout(resolve, ms);
  });

function extractApiErrorMessage(rawText: string, status: number): string {
  try {
    const parsed = JSON.parse(rawText) as {
      error?: { message?: string; status?: string };
    };
    if (parsed?.error?.message) {
      return `Gemini API (${status}): ${parsed.error.message}`;
    }
  } catch {
    // ignore JSON parse error
  }
  return `Gemini API (${status}): ${rawText.slice(0, 180) || 'Request failed'}`;
}

export interface EnrichmentProgress {
  totalSongs: number;
  enrichedCount: number;
  currentBatchCount: number;
}

export interface EnrichmentRunResult {
  totalSongs: number;
  enrichedCount: number;
  newlyEnriched: number;
  stoppedEarly: boolean;
  error?: string;
}

interface RawGeminiMetadataItem {
  id?: number;
  actor?: string;
  movie?: string;
  musicDirector?: string;
  releaseYear?: number;
  moodTags?: string;
}

function parseGeminiJsonArray(rawText: string): RawGeminiMetadataItem[] {
  const trimmed = rawText.trim();
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(stripped);
  if (Array.isArray(parsed)) {
    return parsed as RawGeminiMetadataItem[];
  }
  if (parsed && Array.isArray((parsed as { songs?: unknown[] }).songs)) {
    return (parsed as { songs: RawGeminiMetadataItem[] }).songs;
  }
  return [];
}

async function resolveCandidateModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch(
      `${GEMINI_BASE_URL}?key=${encodeURIComponent(apiKey.trim())}`,
    );
    if (res.ok) {
      const data = (await res.json()) as {
        models?: Array<{
          name?: string;
          supportedGenerationMethods?: string[];
        }>;
      };
      const supported = (data.models ?? [])
        .filter(m => m.supportedGenerationMethods?.includes('generateContent'))
        .map(m => (m.name ?? '').replace(/^models\//, ''))
        .filter(Boolean);
      const discoveredFlash = supported
        .filter(name => /flash/i.test(name))
        .sort((a, b) => {
          const score = (n: string) =>
            n.includes('3.5-flash-lite')
              ? 0
              : n.includes('3.5-flash')
                ? 1
                : n.includes('3.')
                  ? 2
                  : n.includes('2.5')
                    ? 5
                    : 4;
          return score(a) - score(b);
        });
      return Array.from(new Set([...CANDIDATE_MODELS, ...discoveredFlash]));
    }
  } catch {
    // fallback to default candidate list
  }
  return [...CANDIDATE_MODELS];
}

async function fetchBatchMetadataFromGemini(
  apiKey: string,
  candidateModels: string[],
  batch: Array<{ id: number; title: string; artist: string; album: string }>,
): Promise<{ rows: DbSongMetadataInput[]; modelUsed: string }> {
  const cleanedInput = batch.map(item => ({
    id: item.id,
    title: cleanMetadataTagText(item.title, true),
    artist: cleanMetadataTagText(item.artist, false),
    album: cleanMetadataTagText(item.album, false),
  }));

  const prompt = [
    'You are a Tamil, South Indian, and English film music metadata expert.',
    'For each song in the JSON array below, identify:',
    '- id: exact numeric id from input',
    '- actor: lead actor / hero featured in the movie or song (e.g. "Ajith Kumar", "Vijay", "Rajinikanth", "Kamal Haasan", "Suriya", "Dhanush", "Vikram", "Sivakarthikeyan", "Silambarasan", etc.). Empty string "" if non-film/independent.',
    '- movie: official movie or album name (clean, without website tags).',
    '- musicDirector: composer / music director (e.g. "Anirudh Ravichander", "Ilaiyaraaja", "A. R. Rahman", "Yuvan Shankar Raja", "Harris Jayaraj", "Vidyasagar", "Deva", "G. V. Prakash Kumar", "Santhosh Narayanan").',
    '- releaseYear: 4-digit integer year (0 if unknown).',
    '- moodTags: 2-4 comma-separated mood/style tags (e.g. "melody, romantic", "mass, kuthu, dance", "sad, pathos", "80s, retro, classic", "devotional").',
    'Return ONLY a valid JSON array of objects with keys: id, actor, movie, musicDirector, releaseYear, moodTags.',
    '',
    JSON.stringify(cleanedInput),
  ].join('\n');

  const modelsToTry = candidateModels;
  let lastError = 'Gemini API request failed.';

  for (const candidateModel of modelsToTry) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await fetch(
        `${GEMINI_BASE_URL}/${candidateModel}:generateContent?key=${encodeURIComponent(apiKey.trim())}`,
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

      if (response.status === 404) {
        const errText = await response.text().catch(() => '');
        lastError = extractApiErrorMessage(errText, response.status);
        break; // try next model
      }

      if (response.status === 429 || response.status === 503) {
        const errText = await response.text().catch(() => '');
        lastError = extractApiErrorMessage(errText, response.status);
        await sleep((attempt + 1) * 4500);
        continue;
      }

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(extractApiErrorMessage(errText, response.status));
      }

      const payload = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const text =
        payload.candidates?.[0]?.content?.parts
          ?.map(p => p.text ?? '')
          .join('') ?? '';

      const parsedItems = parseGeminiJsonArray(text);
      const byId = new Map<number, RawGeminiMetadataItem>();
      for (const item of parsedItems) {
        const id = Number(item?.id);
        if (Number.isFinite(id) && id > 0) {
          byId.set(id, item);
        }
      }

      const rows = cleanedInput.map(input => {
        const match = byId.get(input.id);
        return {
          songId: input.id,
          actor: typeof match?.actor === 'string' ? match.actor : '',
          movie:
            typeof match?.movie === 'string' && match.movie.trim()
              ? match.movie
              : input.album,
          musicDirector:
            typeof match?.musicDirector === 'string' ? match.musicDirector : '',
          releaseYear: Number(match?.releaseYear) || 0,
          moodTags: typeof match?.moodTags === 'string' ? match.moodTags : '',
        };
      });

      return { rows, modelUsed: candidateModel };
    }
  }

  throw new Error(lastError);
}

export async function runLibraryMetadataEnrichment(options: {
  db: DatabaseExecutor;
  apiKey: string;
  shouldStop?: () => boolean;
  onProgress?: (progress: EnrichmentProgress) => void;
}): Promise<EnrichmentRunResult> {
  const { db, apiKey, shouldStop, onProgress } = options;
  const cleanKey = apiKey.trim();
  const initialStats = await getMetadataEnrichmentStatsInDb(db);

  if (!cleanKey) {
    return {
      ...initialStats,
      newlyEnriched: 0,
      stoppedEarly: true,
      error: 'Gemini API key is required for online metadata enrichment.',
    };
  }

  let newlyEnriched = 0;
  let stoppedEarly = false;
  let candidateModels = await resolveCandidateModels(cleanKey);

  while (true) {
    if (shouldStop?.()) {
      stoppedEarly = true;
      break;
    }

    const batch = await getUnenrichedSongsInDb(db, ENRICH_BATCH_SIZE);
    if (batch.length === 0) {
      break;
    }

    try {
      const { rows: enrichedRows, modelUsed } =
        await fetchBatchMetadataFromGemini(cleanKey, candidateModels, batch);
      candidateModels = [
        modelUsed,
        ...candidateModels.filter(m => m !== modelUsed),
      ];
      await upsertSongMetadataBatchInDb(db, enrichedRows);
      newlyEnriched += enrichedRows.length;

      const latestStats = await getMetadataEnrichmentStatsInDb(db);
      onProgress?.({
        totalSongs: latestStats.totalSongs,
        enrichedCount: latestStats.enrichedCount,
        currentBatchCount: enrichedRows.length,
      });
      await sleep(600);
    } catch (err) {
      const latestStats = await getMetadataEnrichmentStatsInDb(db);
      return {
        ...latestStats,
        newlyEnriched,
        stoppedEarly: true,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to fetch song metadata.',
      };
    }
  }

  const finalStats = await getMetadataEnrichmentStatsInDb(db);
  return {
    ...finalStats,
    newlyEnriched,
    stoppedEarly,
  };
}

