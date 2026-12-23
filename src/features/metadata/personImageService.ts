import { DatabaseExecutor } from '../../database/client';
import { getSettingInDb, setSettingInDb } from '../../database/songRepository';

const CACHE_PREFIX = 'person_img:';

function normalizePersonKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

async function fetchWikipediaThumbnail(title: string): Promise<string | null> {
  try {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
      title.replace(/\s+/g, '_'),
    )}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return null;
    }
    const json = (await res.json()) as {
      type?: string;
      thumbnail?: { source?: string };
    };
    if (json.type === 'disambiguation') {
      return null;
    }
    return json.thumbnail?.source ?? null;
  } catch {
    return null;
  }
}

async function searchWikipediaTitle(query: string): Promise<string | null> {
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      query,
    )}&srlimit=3&format=json&origin=*`;
    const res = await fetch(url);
    if (!res.ok) {
      return null;
    }
    const json = (await res.json()) as {
      query?: { search?: Array<{ title?: string }> };
    };
    return json.query?.search?.[0]?.title ?? null;
  } catch {
    return null;
  }
}

export async function resolvePersonImageUrl(
  db: DatabaseExecutor,
  name: string,
  roleHint: 'actor' | 'composer',
): Promise<string | null> {
  const key = normalizePersonKey(name);
  if (!key) {
    return null;
  }

  const cached = await getSettingInDb(db, `${CACHE_PREFIX}${key}`).catch(
    () => null,
  );
  if (cached !== null) {
    return cached || null;
  }

  let thumb = await fetchWikipediaThumbnail(name.trim());
  if (!thumb) {
    const hintWord = roleHint === 'actor' ? 'Indian actor' : 'Indian composer';
    const searchedTitle = await searchWikipediaTitle(`${name.trim()} ${hintWord}`);
    if (searchedTitle) {
      thumb = await fetchWikipediaThumbnail(searchedTitle);
    }
  }

  await setSettingInDb(db, `${CACHE_PREFIX}${key}`, thumb ?? '').catch(
    () => {},
  );
  return thumb;
}

export async function loadCachedPersonImages(
  db: DatabaseExecutor,
  names: string[],
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  await Promise.all(
    names.map(async name => {
      const key = normalizePersonKey(name);
      if (!key) {
        return;
      }
      const cached = await getSettingInDb(db, `${CACHE_PREFIX}${key}`).catch(
        () => null,
      );
      if (cached) {
        result[key] = cached;
      }
    }),
  );
  return result;
}

