import { LibraryCacheKind, Song } from '../api/contract';

export interface CachedLibrarySnapshot {
  sessionId: string;
  kind: LibraryCacheKind;
  dayKey: string;
  listId: string;
  pages: Song[][];
  allSongs: Song[];
  total: number | null;
  nextCursor: string | null;
  currentPageIndex: number;
  selectedMids: string[];
  source: 'disk_cache' | 'live';
  updatedAt: number;
}

export interface LibraryCacheStore {
  get(sessionId: string, kind: LibraryCacheKind): CachedLibrarySnapshot | null;
  set(snapshot: CachedLibrarySnapshot): void;
  remove(sessionId: string, kind: LibraryCacheKind): void;
  clearSession(sessionId: string): void;
  clearAll(): void;
}

export function getLocalDayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createLibraryCache(): LibraryCacheStore {
  const map = new Map<string, CachedLibrarySnapshot>();

  const makeKey = (sessionId: string, kind: LibraryCacheKind) =>
    `${sessionId}::${kind}`;

  return {
    get(sessionId: string, kind: LibraryCacheKind): CachedLibrarySnapshot | null {
      return map.get(makeKey(sessionId, kind)) ?? null;
    },

    set(snapshot: CachedLibrarySnapshot): void {
      map.set(makeKey(snapshot.sessionId, snapshot.kind), snapshot);
    },

    remove(sessionId: string, kind: LibraryCacheKind): void {
      map.delete(makeKey(sessionId, kind));
    },

    clearSession(sessionId: string): void {
      const prefix = `${sessionId}::`;
      for (const key of Array.from(map.keys())) {
        if (key.startsWith(prefix)) {
          map.delete(key);
        }
      }
    },

    clearAll(): void {
      map.clear();
    },
  };
}
