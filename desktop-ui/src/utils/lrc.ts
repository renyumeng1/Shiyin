export interface LrcLine {
  timeSec: number | null;
  text: string;
  translation: string | null;
}

export interface ParsedLyrics {
  lines: LrcLine[];
  synced: boolean;
}

const TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_REGEX = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const META_TAG_REGEX = /^\[(ti|ar|al|by|au|re|ve|length):.*\]$/i;
const WORD_TIME_REGEX = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

function parseRawTimestampedLines(
  raw: string,
  defaultOffsetSec = 0
): {
  entries: Array<{ timeSec: number; text: string }>;
  plainLines: string[];
  offsetSec: number;
} {
  const entries: Array<{ timeSec: number; text: string }> = [];
  const plainLines: string[] = [];

  if (!raw || !raw.trim()) {
    return { entries, plainLines, offsetSec: defaultOffsetSec };
  }

  let offsetSec = defaultOffsetSec;
  const rawLines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  for (const originalLine of rawLines) {
    const trimmed = originalLine.trim();
    if (!trimmed) {
      continue;
    }

    const offsetMatch = trimmed.match(OFFSET_REGEX);
    if (offsetMatch) {
      offsetSec = Number(offsetMatch[1]) / 1000;
      continue;
    }

    if (META_TAG_REGEX.test(trimmed)) {
      continue;
    }

    TIMESTAMP_REGEX.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = TIMESTAMP_REGEX.exec(trimmed)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? '0';
      const frac =
        fracRaw.length === 1
          ? Number(fracRaw) / 10
          : fracRaw.length === 2
            ? Number(fracRaw) / 100
            : Number(fracRaw) / 1000;
      const totalSec = Math.max(0, mins * 60 + secs + frac - offsetSec);
      if (Number.isFinite(totalSec)) {
        timestamps.push(totalSec);
      }
    }

    const text = trimmed
      .replace(TIMESTAMP_REGEX, '')
      .replace(WORD_TIME_REGEX, '')
      .trim();

    if (timestamps.length > 0) {
      if (!text) {
        continue;
      }
      for (const timeSec of timestamps) {
        entries.push({ timeSec, text });
      }
    } else if (text) {
      plainLines.push(text);
    }
  }

  entries.sort((a, b) => a.timeSec - b.timeSec);
  return { entries, plainLines, offsetSec };
}

export function parseLyrics(lyric: string, translation = ''): ParsedLyrics {
  const main = parseRawTimestampedLines(lyric);

  if (main.entries.length > 0) {
    const trans = parseRawTimestampedLines(translation, main.offsetSec).entries;
    const lines: LrcLine[] = main.entries.map((entry) => {
      let matchedTranslation: string | null = null;
      if (trans.length > 0) {
        let bestDiff = 0.35;
        for (const t of trans) {
          const diff = Math.abs(t.timeSec - entry.timeSec);
          if (diff <= bestDiff && t.text && t.text !== '//') {
            bestDiff = diff;
            matchedTranslation = t.text;
          }
        }
      }
      return {
        timeSec: entry.timeSec,
        text: entry.text,
        translation: matchedTranslation,
      };
    });

    return { lines, synced: true };
  }

  if (main.plainLines.length > 0) {
    return {
      lines: main.plainLines.map((text) => ({
        timeSec: null,
        text,
        translation: null,
      })),
      synced: false,
    };
  }

  return { lines: [], synced: false };
}

export function findActiveLyricIndex(
  lines: readonly LrcLine[],
  currentTimeSec: number
): number {
  if (lines.length === 0 || !Number.isFinite(currentTimeSec)) {
    return -1;
  }
  const target = currentTimeSec + 0.08;
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].timeSec;
    if (t === null) {
      continue;
    }
    if (t <= target) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}
