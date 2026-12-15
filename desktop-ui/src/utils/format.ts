import { Quality, Song, TaskState } from '../api/contract';

export interface QualityOption {
  value: Quality;
  label: string;
  shortLabel: string;
  detail: string;
  tier: 'hires' | 'lossless' | 'standard';
}

export const QUALITY_OPTIONS: readonly QualityOption[] = [
  {
    value: 'MASTER',
    label: '臻品母带 2.0',
    shortLabel: '母带',
    detail: '24Bit / 192kHz · FLAC',
    tier: 'hires',
  },
  {
    value: 'ATMOS_2',
    label: '臻品全景声 2.0',
    shortLabel: '全景声',
    detail: '空间环绕声 · FLAC',
    tier: 'hires',
  },
  {
    value: 'ATMOS_51',
    label: '臻品音质 2.0',
    shortLabel: '臻品',
    detail: '高解析声场 · FLAC',
    tier: 'hires',
  },
  {
    value: 'flac',
    label: 'SQ 无损品质',
    shortLabel: 'FLAC',
    detail: '16Bit / 44.1kHz · FLAC',
    tier: 'lossless',
  },
  {
    value: '320',
    label: 'HQ 高品质',
    shortLabel: '320k',
    detail: '320 kbps · MP3',
    tier: 'standard',
  },
  {
    value: '128',
    label: '标准品质',
    shortLabel: '128k',
    detail: '128 kbps · MP3',
    tier: 'standard',
  },
  {
    value: 'm4a',
    label: '流畅品质',
    shortLabel: 'M4A',
    detail: '96~192 kbps · M4A',
    tier: 'standard',
  },
] as const;

export const QUALITY_MAP: Record<Quality, QualityOption> = Object.fromEntries(
  QUALITY_OPTIONS.map((item) => [item.value, item])
) as Record<Quality, QualityOption>;

export const QUALITY_RANK: Record<Quality, number> = {
  MASTER: 0,
  ATMOS_2: 1,
  ATMOS_51: 2,
  flac: 3,
  '320': 4,
  '128': 5,
  m4a: 6,
};

export function getHighestQuality(qualities: Quality[] | null): Quality | null {
  if (!qualities || qualities.length === 0) {
    return null;
  }
  let best = qualities[0];
  for (const q of qualities) {
    if (QUALITY_RANK[q] < QUALITY_RANK[best]) {
      best = q;
    }
  }
  return best;
}

export function formatQualityBadge(quality: Quality): string {
  return QUALITY_MAP[quality]?.shortLabel ?? quality;
}

export function formatQualityName(quality: Quality): string {
  return QUALITY_MAP[quality]?.label ?? quality;
}

export function formatPlaybackQuality(quality: string | null | undefined): string | null {
  if (!quality) {
    return null;
  }
  const trimmed = quality.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed in QUALITY_MAP) {
    return QUALITY_MAP[trimmed as Quality].shortLabel;
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'flac') {
    return 'FLAC';
  }
  if (lower === '320' || lower === 'mp3_320') {
    return '320k';
  }
  if (lower === '128' || lower === 'mp3_128') {
    return '128k';
  }
  if (lower === 'm4a') {
    return 'M4A';
  }
  return trimmed.toUpperCase();
}

export function formatDuration(seconds: number | null | undefined): string {
  if (
    seconds === null ||
    seconds === undefined ||
    !Number.isFinite(seconds) ||
    seconds < 0
  ) {
    return '00:00';
  }
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes) || bytes < 0) {
    return '--';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIdx]}`;
}

export function formatTaskStateLabel(state: TaskState): string {
  switch (state) {
    case 'queued':
      return '排队中';
    case 'downloading':
      return '下载中';
    case 'processing':
      return '写入标签与封面';
    case 'succeeded':
      return '已完成';
    case 'failed':
      return '下载失败';
  }
}

export function formatArtists(artists: string[]): string {
  if (!artists || artists.length === 0) {
    return '未知歌手';
  }
  return artists.join(' / ');
}

export function getSongCoverIdentity(song: Pick<Song, 'albumMid' | 'coverUrl'>): string {
  if (song.albumMid) {
    return `album:${song.albumMid}:${song.coverUrl ?? 'none'}`;
  }
  return `url:${song.coverUrl ?? 'none'}`;
}

export function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function isValidQQShareUrlHint(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }
  if (/^\d+$/.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      (host === 'y.qq.com' ||
        host.endsWith('.y.qq.com') ||
        host === 'qq.com' ||
        host.endsWith('.qq.com'))
    );
  } catch {
    return false;
  }
}
