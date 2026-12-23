const SITE_TAG_SUFFIX_RE =
  /\s*(?:[-–|:]+|::)\s*(?:Tamil\s+Songs\s*[-–]?\s*)?(?:MassTamilan(?:\.[a-z0-9]+)?|MassWala(?:\.[a-z0-9]+)?|isaimini(?:\.[a-z0-9]+)?|Starmusiq(?:\.[a-z0-9]+)?|KuttyWeb(?:\.[a-z0-9]+)?|SambalpuriStar(?:\.[a-z0-9]+)?|KoshalWorld(?:\.[a-z0-9]+)?|TamilWire(?:\.[a-z0-9]+)?)\s*$/i;

const PAREN_TAG_RE =
  /\s*[([](?:MassTamilan|MassWala|isaimini|KoshalWorld|SambalpuriStar|128\s*kbps|320\s*kbps|192\s*kbps)[^\])]*[\])]\s*$/i;

const BITRATE_TAG_RE = /[\s_-]+(?:128kbps|320kbps|192kbps|64kbps)\b/gi;
const COPY_INDEX_RE = /\s*\(\d+\)\s*$/;

export function cleanMetadataTagText(
  raw: string,
  stripCopySuffix = true,
): string {
  let next = raw.trim();
  if (!next) {
    return raw;
  }

  for (let i = 0; i < 4; i += 1) {
    const prev = next;
    next = next
      .replace(SITE_TAG_SUFFIX_RE, '')
      .replace(PAREN_TAG_RE, '')
      .replace(BITRATE_TAG_RE, '')
      .trim();
    if (stripCopySuffix) {
      const withoutCopy = next.replace(COPY_INDEX_RE, '').trim();
      if (withoutCopy) {
        next = withoutCopy;
      }
    }
    next = next.replace(/\s*[-–|:]+\s*$/, '').trim();
    if (next === prev) {
      break;
    }
  }

  return next || raw.trim();
}

