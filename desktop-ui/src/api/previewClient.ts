import {
  Collection,
  CollectionPageParams,
  ContractError,
  DesktopApi,
  Destination,
  DownloadClearParams,
  DownloadClearResult,
  DownloadListParams,
  DownloadStartParams,
  DownloadStartResult,
  DownloadWatchParams,
  FavoritePlaylistsParams,
  FavoritesPageParams,
  LibraryCachedParams,
  Login,
  LoginStartParams,
  LyricsGetParams,
  LyricsResult,
  Page,
  PlayResolveParams,
  PlayResolveResult,
  Quality,
  SearchParams,
  Session,
  Song,
  Task,
} from './contract';

function qqAlbumCover(albumMid: string): string {
  return `https://y.qq.com/music/photo_new/T002R800x800M000${albumMid}.jpg?max_age=2592000`;
}

const REAL_SEED_SONGS: Song[] = [
  {
    mid: '003qYm8S1UPy5H',
    title: '桂花谣',
    artists: ['周深'],
    albumMid: '0008htf31RWknJ',
    albumTitle: '桂花谣',
    coverUrl: qqAlbumCover('0008htf31RWknJ'),
    qualities: ['MASTER', 'ATMOS_2', 'flac', '320', '128', 'm4a'],
  },
  {
    mid: '002w57E00BGzXn',
    title: '起风了',
    artists: ['周深'],
    albumMid: '000CVCqK4aEW0M',
    albumTitle: '起风了',
    coverUrl: qqAlbumCover('000CVCqK4aEW0M'),
    qualities: ['flac', '320', '128', 'm4a'],
  },
  {
    mid: '000wXRGx2u2NJ8',
    title: '云裳羽衣曲',
    artists: ['周深'],
    albumMid: '001uf8A626x0yY',
    albumTitle: '云裳羽衣曲',
    coverUrl: qqAlbumCover('001uf8A626x0yY'),
    qualities: ['ATMOS_51', 'flac', '320', '128'],
  },
  {
    mid: '004bnFMj49UFJY',
    title: '梦见你',
    artists: ['周深'],
    albumMid: '000lPTuJ1cXivI',
    albumTitle: '梦见你',
    coverUrl: qqAlbumCover('000lPTuJ1cXivI'),
    qualities: ['MASTER', 'flac', '320', '128'],
  },
  {
    mid: '0003GfBD0R93ru',
    title: '我想你了',
    artists: ['周深'],
    albumMid: '00406KUN2ZVEPM',
    albumTitle: '小深情',
    coverUrl: qqAlbumCover('00406KUN2ZVEPM'),
    qualities: ['MASTER', 'ATMOS_2', 'ATMOS_51', 'flac', '320'],
  },
  {
    mid: '003ms8cq2bGiKG',
    title: 'Crush',
    artists: ['周深'],
    albumMid: '001GFaiV3EX8HC',
    albumTitle: '陷入我们的热恋 影视原声带',
    coverUrl: qqAlbumCover('001GFaiV3EX8HC'),
    qualities: ['flac', '320', '128'],
  },
  {
    mid: '002Id4Xd0F98go',
    title: '若梦',
    artists: ['周深'],
    albumMid: '0025JWkx1h0vuU',
    albumTitle: '若梦',
    coverUrl: qqAlbumCover('0025JWkx1h0vuU'),
    qualities: ['ATMOS_2', 'flac', '320', '128'],
  },
  {
    mid: '003QZBL52OKq3G',
    title: '好风起',
    artists: ['周深'],
    albumMid: '002YwJOQ3ls5ru',
    albumTitle: '好风起',
    coverUrl: qqAlbumCover('002YwJOQ3ls5ru'),
    qualities: ['flac', '320', '128'],
  },
  {
    mid: '004eltT60OXHnR',
    title: '曼陀',
    artists: ['周深'],
    albumMid: '00395Yrk0ggbW9',
    albumTitle: '淮水竹亭 影视原声带',
    coverUrl: qqAlbumCover('00395Yrk0ggbW9'),
    qualities: ['320', '128', 'm4a'],
  },
  {
    mid: '001mLb2C3zfcVD',
    title: '归来',
    artists: ['周深'],
    albumMid: '001MeR6o0zz9pB',
    albumTitle: '归来',
    coverUrl: qqAlbumCover('001MeR6o0zz9pB'),
    qualities: ['MASTER', 'flac', '320'],
  },
  {
    mid: '001driAu41yYct',
    title: '行舟问柳',
    artists: ['周深'],
    albumMid: '002RXKyi2d3zUU',
    albumTitle: '柳舟记 电视剧原声带',
    coverUrl: qqAlbumCover('002RXKyi2d3zUU'),
    qualities: null, // Explicitly exercise unknown qualities state
  },
  {
    mid: '001db7D80A8KbY',
    title: 'Stay Here Forever',
    artists: ['Jewel'],
    albumMid: '001tQKyC3GDq0n',
    albumTitle: "Valentine's Day OST",
    coverUrl: qqAlbumCover('001tQKyC3GDq0n'),
    qualities: ['flac', '320', '128'],
  },
  {
    mid: '003Fg5Ai2Z7IEa',
    title: 'Hanging On',
    artists: ['Britt Nicole'],
    albumMid: '002hyNZ50GrVOc',
    albumTitle: 'The Lost Get Found',
    coverUrl: qqAlbumCover('002hyNZ50GrVOc'),
    qualities: ['320', '128'],
  },
  {
    mid: '001C12u71X9I7A',
    title: 'Beautiful',
    artists: ['丁丁与西西'],
    albumMid: '0016YeCe1EuEH8',
    albumTitle: 'StreetVoice 冬季选集',
    coverUrl: qqAlbumCover('0016YeCe1EuEH8'),
    qualities: ['flac', '320'],
  },
  {
    mid: '002UJSUF4VJQM5',
    title: "Can't Stop Love",
    artists: ['Darin'],
    albumMid: '000ugWl90N7JDE',
    albumTitle: "Can't Stop Love",
    coverUrl: qqAlbumCover('000ugWl90N7JDE'),
    qualities: ['320', '128', 'm4a'],
  },
  {
    mid: '000MISSING0001',
    title: '无封面单曲示例 (Live)',
    artists: ['独立音乐人'],
    albumMid: null,
    albumTitle: null,
    coverUrl: null, // Explicitly exercise missing-cover fallback
    qualities: [], // Empty qualities metadata — still selectable & downloadable with auto-fallback!
  },
  {
    mid: '',
    title: '历史失效收藏记录（无 MID）',
    artists: ['未知歌手'],
    albumMid: null,
    albumTitle: '已下架专辑',
    coverUrl: null, // Real favorites can contain empty-MID entries
    qualities: [],
  },
];

const PREVIEW_ALBUMS: Collection[] = [
  { id: '0008htf31RWknJ', title: '桂花谣 · 周深', coverUrl: qqAlbumCover('0008htf31RWknJ') },
  { id: '00406KUN2ZVEPM', title: '小深情 · 周深', coverUrl: qqAlbumCover('00406KUN2ZVEPM') },
  { id: '003szpvI3LMhQ7', title: '反深代词 · 周深', coverUrl: qqAlbumCover('003szpvI3LMhQ7') },
  { id: '001GFaiV3EX8HC', title: '陷入我们的热恋 影视原声带', coverUrl: qqAlbumCover('001GFaiV3EX8HC') },
  { id: '0025JWkx1h0vuU', title: '若梦 · 单曲专辑', coverUrl: qqAlbumCover('0025JWkx1h0vuU') },
  { id: '001tQKyC3GDq0n', title: "Valentine's Day OST", coverUrl: qqAlbumCover('001tQKyC3GDq0n') },
];

const PREVIEW_PLAYLISTS: Collection[] = [
  {
    id: '7503734031',
    title: '周深｜温柔嗓音，清澈空灵',
    coverUrl: 'https://qpic.y.qq.com/music_cover/zQII3lJrGSNNoWObRlPoyialrRxLj32Za7rpbgQIzlMq6c9wicMyRqQg/300?n=1',
  },
  {
    id: '9497275595',
    title: '“深深的”巡回演唱会现场精选',
    coverUrl: 'https://music-file.y.qq.com/songlist/u/oKnqoKSs7e6loz/123f1/fb88691be8d35d2c239a469f9335ab4b2db09b30_9d2a8.jpg?imageView2/4/w/300/h/300',
  },
  {
    id: '7026595737',
    title: '深夜氛围 · 华语无损私藏',
    coverUrl: qqAlbumCover('001MeR6o0zz9pB'),
  },
  {
    id: '7026595738',
    title: '影视原声 · 弦乐与人声',
    coverUrl: qqAlbumCover('002RXKyi2d3zUU'),
  },
];

function buildFavoritesCatalog(totalCount: number): Song[] {
  const result: Song[] = [];
  for (let i = 0; i < totalCount; i += 1) {
    const seed = REAL_SEED_SONGS[i % REAL_SEED_SONGS.length];
    if (i < REAL_SEED_SONGS.length) {
      result.push(seed);
    } else if (!seed.mid) {
      // Keep empty-MID records strictly empty as in real QQ Music favorites.
      const cycle = Math.floor(i / REAL_SEED_SONGS.length) + 1;
      result.push({
        ...seed,
        mid: '',
        title: `${seed.title} #${cycle}`,
        qualities: [],
      });
    } else {
      const cycle = Math.floor(i / REAL_SEED_SONGS.length) + 1;
      result.push({
        ...seed,
        mid: `${seed.mid}_P${String(i + 1).padStart(3, '0')}`,
        title: `${seed.title} (收藏版 #${cycle})`,
      });
    }
  }
  return result;
}

function makePreviewQrDataUrl(label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220" width="220" height="220">
    <rect width="220" height="220" fill="#ffffff"/>
    <g fill="#18191f">
      <rect x="18" y="18" width="54" height="54" rx="6"/>
      <rect x="26" y="26" width="38" height="38" rx="3" fill="#ffffff"/>
      <rect x="34" y="34" width="22" height="22" rx="2"/>
      <rect x="148" y="18" width="54" height="54" rx="6"/>
      <rect x="156" y="26" width="38" height="38" rx="3" fill="#ffffff"/>
      <rect x="164" y="34" width="22" height="22" rx="2"/>
      <rect x="18" y="148" width="54" height="54" rx="6"/>
      <rect x="26" y="156" width="38" height="38" rx="3" fill="#ffffff"/>
      <rect x="34" y="164" width="22" height="22" rx="2"/>
      <rect x="86" y="24" width="12" height="12"/>
      <rect x="104" y="24" width="12" height="24"/>
      <rect x="122" y="36" width="14" height="12"/>
      <rect x="86" y="54" width="24" height="12"/>
      <rect x="24" y="88" width="24" height="12"/>
      <rect x="56" y="88" width="14" height="28"/>
      <rect x="82" y="84" width="56" height="52" rx="10" fill="#EC4141"/>
      <rect x="148" y="88" width="18" height="14"/>
      <rect x="176" y="88" width="24" height="14"/>
      <rect x="148" y="114" width="52" height="14"/>
      <rect x="86" y="148" width="18" height="18"/>
      <rect x="114" y="148" width="22" height="12"/>
      <rect x="148" y="148" width="16" height="32"/>
      <rect x="174" y="148" width="26" height="18"/>
      <rect x="86" y="176" width="34" height="20"/>
      <rect x="130" y="176" width="12" height="20"/>
      <rect x="174" y="176" width="26" height="20"/>
    </g>
    <text x="110" y="116" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="700">${label}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rejectWith(code: ContractError['code'], retryable: boolean): never {
  throw { code, retryable } satisfies ContractError;
}

function makePreviewAvatarDataUrl(initial: string, bgA: string, bgB: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="80" height="80">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bgA}"/><stop offset="100%" stop-color="${bgB}"/></linearGradient></defs>
    <rect width="80" height="80" rx="40" fill="url(#g)"/>
    <circle cx="40" cy="31" r="14" fill="rgba(255,255,255,0.92)"/>
    <path d="M18 68c4-13 13-19 22-19s18 6 22 19" fill="rgba(255,255,255,0.92)"/>
    <text x="40" y="36" text-anchor="middle" fill="${bgB}" font-family="sans-serif" font-size="14" font-weight="700">${initial}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function createPreviewClient(): DesktopApi {
  let sessionCounter = 1;
  let currentSession: Session = {
    state: 'signedIn',
    sessionId: 'preview-sess-1',
    displayName: 'Amamiyaren',
    avatarUrl: makePreviewAvatarDataUrl('A', '#f05454', '#b91c1c'),
  };

  const favorites = buildFavoritesCatalog(201);
  const dailySongs = REAL_SEED_SONGS.slice(0, 14).map((song, idx) => ({
    ...song,
    mid: `daily_${idx}_${song.mid}`,
  }));

  const loadedListMids = new Map<string, Set<string>>();
  const requestBatches = new Map<
    string,
    { fingerprint: string; result: DownloadStartResult }
  >();
  const sessionTasks = new Map<string, Map<string, Task>>();
  let watcher: { sessionId: string; onProgress: (task: Task) => void } | null =
    null;
  let activeTimers: ReturnType<typeof setTimeout>[] = [];
  let batchCounter = 1;
  let taskCounter = 1;

  const loginStates = new Map<
    string,
    { method: LoginStartParams['method']; polls: number; qrDataUrl: string | null }
  >();

  function clearTimers() {
    for (const timer of activeTimers) {
      clearTimeout(timer);
    }
    activeTimers = [];
  }

  function ensureSignedIn(sessionId: string) {
    if (
      currentSession.state !== 'signedIn' ||
      currentSession.sessionId !== sessionId
    ) {
      rejectWith('AUTH_EXPIRED', false);
    }
  }

  function recordLoaded(listId: string, songs: Song[]) {
    const set = loadedListMids.get(listId) ?? new Set<string>();
    for (const song of songs) {
      set.add(song.mid);
    }
    loadedListMids.set(listId, set);
  }

  function emitTask(sessionId: string, task: Task) {
    if (currentSession.sessionId !== sessionId) {
      return;
    }
    const map = sessionTasks.get(sessionId) ?? new Map<string, Task>();
    map.set(task.taskId, task);
    sessionTasks.set(sessionId, map);
    if (watcher && watcher.sessionId === sessionId) {
      watcher.onProgress({ ...task });
    }
  }

  function resolveEffectiveQuality(mid: string, requested: Quality): Quality {
    const song =
      favorites.find((s) => s.mid === mid) ??
      dailySongs.find((s) => s.mid === mid) ??
      REAL_SEED_SONGS.find((s) => s.mid === mid);
    if (!song?.qualities || song.qualities.length === 0) {
      return requested;
    }
    if (song.qualities.includes(requested)) {
      return requested;
    }
    return song.qualities[0];
  }

  return {
    mode: 'preview',

    async sessionGet(): Promise<Session> {
      await delay(90);
      return { ...currentSession };
    },

    async logout(): Promise<Session> {
      await delay(90);
      clearTimers();
      loadedListMids.clear();
      requestBatches.clear();
      currentSession = {
        state: 'signedOut',
        sessionId: null,
        displayName: null,
        avatarUrl: null,
      };
      return { ...currentSession };
    },

    async loginStart(params: LoginStartParams): Promise<Login> {
      await delay(140);
      const loginId = `login_${Date.now().toString(36)}`;
      if (params.method === 'phone') {
        loginStates.set(loginId, {
          method: 'phone',
          polls: 0,
          qrDataUrl: null,
        });
        return {
          loginId,
          state: 'codeSent',
          qrDataUrl: null,
          session: null,
        };
      }
      const qrDataUrl = makePreviewQrDataUrl(params.method === 'QQ' ? 'QQ' : '微信');
      loginStates.set(loginId, {
        method: params.method,
        polls: 0,
        qrDataUrl,
      });
      return {
        loginId,
        state: 'waiting',
        qrDataUrl,
        session: null,
      };
    },

    async loginPoll({ loginId }): Promise<Login> {
      await delay(120);
      const entry = loginStates.get(loginId);
      if (!entry) {
        return {
          loginId,
          state: 'expired',
          qrDataUrl: null,
          session: null,
        };
      }
      entry.polls += 1;
      if (entry.polls === 1) {
        // Real backend omits qrDataUrl on poll responses; UI must preserve it.
        return {
          loginId,
          state: 'waiting',
          qrDataUrl: null,
          session: null,
        };
      }
      if (entry.polls === 2) {
        return {
          loginId,
          state: 'scanned',
          qrDataUrl: null,
          session: null,
        };
      }
      clearTimers();
      loadedListMids.clear();
      requestBatches.clear();
      sessionCounter += 1;
      currentSession = {
        state: 'signedIn',
        sessionId: `preview-sess-${sessionCounter}`,
        displayName: entry.method === 'WX' ? 'Amamiyaren (微信)' : 'Amamiyaren',
        avatarUrl: makePreviewAvatarDataUrl(
          entry.method === 'WX' ? 'W' : 'A',
          entry.method === 'WX' ? '#22c55e' : '#f05454',
          entry.method === 'WX' ? '#15803d' : '#b91c1c'
        ),
      };
      loginStates.delete(loginId);
      return {
        loginId,
        state: 'signedIn',
        qrDataUrl: null,
        session: { ...currentSession },
      };
    },

    async loginVerify({ loginId, code }): Promise<Login> {
      await delay(160);
      if (!loginStates.has(loginId) || code.trim().length < 4) {
        rejectWith('AUTH_REQUIRED', true);
      }
      clearTimers();
      loadedListMids.clear();
      requestBatches.clear();
      sessionCounter += 1;
      currentSession = {
        state: 'signedIn',
        sessionId: `preview-sess-${sessionCounter}`,
        displayName: 'Amamiyaren (手机)',
      };
      loginStates.delete(loginId);
      return {
        loginId,
        state: 'signedIn',
        qrDataUrl: null,
        session: { ...currentSession },
      };
    },

    async loginCancel({ loginId }): Promise<null> {
      loginStates.delete(loginId);
      return null;
    },

    async favoritesPage({ sessionId, cursor }: FavoritesPageParams): Promise<Page<Song>> {
      await delay(140);
      ensureSignedIn(sessionId);
      const pageNum = cursor ? Number(cursor.replace('fav:page:', '')) : 1;
      const pageSize = 100;
      const start = (pageNum - 1) * pageSize;
      const items = favorites.slice(start, start + pageSize);
      const listId = `fav:${sessionId}`;
      recordLoaded(listId, items);
      const nextCursor =
        start + pageSize < favorites.length ? `fav:page:${pageNum + 1}` : null;
      return {
        listId,
        items,
        total: favorites.length,
        nextCursor,
      };
    },

    async searchSongs({
      sessionId,
      keyword,
      cursor,
    }: Omit<SearchParams, 'kind'>): Promise<Page<Song>> {
      await delay(140);
      ensureSignedIn(sessionId);
      const normalized = keyword.trim().toLowerCase();
      const filtered = normalized
        ? REAL_SEED_SONGS.filter(
            (song) =>
              song.title.toLowerCase().includes(normalized) ||
              song.artists.some((a) => a.toLowerCase().includes(normalized)) ||
              (song.albumTitle ?? '').toLowerCase().includes(normalized)
          )
        : REAL_SEED_SONGS;
      const source = filtered.length > 0 ? filtered : REAL_SEED_SONGS.slice(0, 8);
      const pageNum = cursor ? Number(cursor.replace('search:song:', '')) : 1;
      const pageSize = 10;
      const start = (pageNum - 1) * pageSize;
      const items = source.slice(start, start + pageSize);
      const listId = `search:song:${sessionId}:${normalized}`;
      recordLoaded(listId, items);
      return {
        listId,
        items,
        total: source.length,
        nextCursor:
          start + pageSize < source.length ? `search:song:${pageNum + 1}` : null,
      };
    },

    async searchCollections({
      sessionId,
      kind,
      keyword,
    }: Omit<SearchParams, 'kind'> & { kind: 'album' | 'playlist' }): Promise<
      Page<Collection>
    > {
      await delay(130);
      ensureSignedIn(sessionId);
      const normalized = keyword.trim().toLowerCase();
      const base = kind === 'album' ? PREVIEW_ALBUMS : PREVIEW_PLAYLISTS;
      const matched = normalized
        ? base.filter((c) => c.title.toLowerCase().includes(normalized))
        : base;
      const items = matched.length > 0 ? matched : base;
      return {
        listId: `search:${kind}:${sessionId}:${normalized}`,
        items,
        total: items.length,
        nextCursor: null,
      };
    },

    async collectionPage({
      sessionId,
      kind,
      id,
      shareUrl,
    }: CollectionPageParams): Promise<Page<Song>> {
      await delay(150);
      ensureSignedIn(sessionId);
      const listId = `col:${kind}:${id ?? shareUrl ?? 'default'}:${sessionId}`;
      const items =
        kind === 'daily'
          ? dailySongs
          : REAL_SEED_SONGS.slice(0, kind === 'album' ? 8 : 12).map((s, idx) => ({
              ...s,
              mid: `${kind}_${id ?? 'link'}_${idx}_${s.mid}`,
            }));
      recordLoaded(listId, items);
      return {
        listId,
        items,
        total: items.length,
        nextCursor: null,
      };
    },

    async destinationChoose(): Promise<Destination | null> {
      await delay(80);
      return {
        destinationId: 'dest_preview_music',
        displayPath: 'D:\\Music\\拾音',
      };
    },

    async libraryCached({ sessionId, kind }: LibraryCachedParams): Promise<Page<Song> | null> {
      await delay(30);
      ensureSignedIn(sessionId);
      if (kind === 'daily') {
        const listId = `col:daily:default:${sessionId}`;
        recordLoaded(listId, dailySongs);
        return {
          listId,
          items: dailySongs,
          total: dailySongs.length,
          nextCursor: null,
        };
      }
      const items = favorites.slice(0, 100);
      const listId = `fav:${sessionId}`;
      recordLoaded(listId, items);
      return {
        listId,
        items,
        total: favorites.length,
        nextCursor: favorites.length > 100 ? 'fav:page:2' : null,
      };
    },

    async favoritePlaylists({
      sessionId,
      cursor,
    }: FavoritePlaylistsParams): Promise<Page<Collection>> {
      await delay(110);
      ensureSignedIn(sessionId);
      const extended: Collection[] = [
        ...PREVIEW_PLAYLISTS.map((pl, idx) => ({
          ...pl,
          songCount: 28 + idx * 14,
        })),
        {
          id: '7026595739',
          title: '清晨通勤 · 轻柔吉他与人声',
          coverUrl: qqAlbumCover('000CVCqK4aEW0M'),
          songCount: 36,
        },
        {
          id: '7026595740',
          title: '夜读陪伴 · 电影配乐精选',
          coverUrl: qqAlbumCover('001tQKyC3GDq0n'),
          songCount: 52,
        },
      ];
      const pageNum = cursor ? Number(cursor.replace('favpl:page:', '')) : 1;
      const pageSize = 4;
      const start = (pageNum - 1) * pageSize;
      const items = extended.slice(start, start + pageSize);
      return {
        listId: `favpl:${sessionId}`,
        items,
        total: extended.length,
        nextCursor:
          start + pageSize < extended.length ? `favpl:page:${pageNum + 1}` : null,
      };
    },

    async lyricsGet({ sessionId, mid }: LyricsGetParams): Promise<LyricsResult> {
      await delay(90);
      ensureSignedIn(sessionId);
      if (mid.includes('000MISSING0001')) {
        return { lyric: '', translation: '' };
      }
      return {
        lyric: [
          '[00:00.00] 桂花谣 - 周深',
          '[00:04.20] 桂花落满青石巷 晚风轻轻唱',
          '[00:10.50] 廊下灯火微摇晃 照亮归人方向',
          '[00:17.00] 一缕清香随月光 漫过旧时轩窗',
          '[00:23.80] 岁月如水缓缓淌 心事轻轻安放',
          '[00:31.20] 听雨打芭蕉声声响 遥寄远方念想',
          '[00:38.60] 纵使山海各一方 歌声常伴身旁',
        ].join('\n'),
        translation: [
          '[00:04.20] Osmanthus petals fill the stone lane as the evening breeze hums softly',
          '[00:10.50] Lanterns sway beneath the eaves, lighting the traveler home',
          '[00:17.00] A wisp of fragrance rides the moonlight across the old windowpane',
          '[00:23.80] Years flow gently like water, letting quiet thoughts rest',
        ].join('\n'),
      };
    },

    async downloadStart(params: DownloadStartParams): Promise<DownloadStartResult> {
      await delay(120);
      ensureSignedIn(params.sessionId);

      const deduped: string[] = [];
      const seen = new Set<string>();
      for (const mid of params.selectedMids) {
        if (!mid || mid.trim().length === 0) {
          rejectWith('INVALID_SELECTION', false);
        }
        if (!seen.has(mid)) {
          seen.add(mid);
          deduped.push(mid);
        }
      }

      if (deduped.length === 0) {
        return { batchId: null, tasks: [] };
      }

      const key = `${params.sessionId}:${params.requestId}`;
      const fingerprint = JSON.stringify({
        listId: params.listId,
        selectedMids: deduped,
        quality: params.quality,
        destinationId: params.destinationId,
        concurrency: params.concurrency,
      });
      const existing = requestBatches.get(key);
      if (existing) {
        if (existing.fingerprint !== fingerprint) {
          rejectWith('INVALID_SELECTION', false);
        }
        return existing.result;
      }

      const allowed = loadedListMids.get(params.listId);
      if (!allowed || deduped.some((mid) => !allowed.has(mid))) {
        rejectWith('INVALID_SELECTION', false);
      }

      const batchId = `batch_${batchCounter++}`;
      const tasks: Task[] = deduped.map((mid) => ({
        batchId,
        taskId: `task_${taskCounter++}`,
        mid,
        seq: 1,
        state: 'queued',
        bytesDone: 0,
        bytesTotal: null,
        qualityRequested: params.quality,
        qualityUsed: null,
        outputPath: null,
        errorCode: null,
      }));

      const result: DownloadStartResult = { batchId, tasks };
      requestBatches.set(key, { fingerprint, result });

      for (const task of tasks) {
        emitTask(params.sessionId, task);
      }

      const maxConcurrent = Math.max(1, Math.min(10, Math.round(params.concurrency || 4)));

      tasks.forEach((initialTask, index) => {
        const wave = Math.floor(index / maxConcurrent);
        const slot = index % maxConcurrent;
        const totalBytes = 24_800_000 + index * 3_140_000;
        const qualityUsed = resolveEffectiveQuality(
          initialTask.mid,
          initialTask.qualityRequested
        );
        const startOffset = 280 + wave * 1700 + slot * 140;

        activeTimers.push(
          setTimeout(() => {
            emitTask(params.sessionId, {
              ...initialTask,
              seq: 2,
              state: 'downloading',
              bytesDone: Math.round(totalBytes * 0.36),
              bytesTotal: totalBytes,
              qualityUsed,
            });
          }, startOffset)
        );

        activeTimers.push(
          setTimeout(() => {
            emitTask(params.sessionId, {
              ...initialTask,
              seq: 3,
              state: 'downloading',
              bytesDone: Math.round(totalBytes * 0.78),
              bytesTotal: totalBytes,
              qualityUsed,
            });
          }, startOffset + 520)
        );

        activeTimers.push(
          setTimeout(() => {
            emitTask(params.sessionId, {
              ...initialTask,
              seq: 4,
              state: 'processing',
              bytesDone: totalBytes,
              bytesTotal: totalBytes,
              qualityUsed,
            });
          }, startOffset + 1040)
        );

        activeTimers.push(
          setTimeout(() => {
            const ext =
              qualityUsed === '320' || qualityUsed === '128'
                ? 'mp3'
                : qualityUsed === 'm4a'
                  ? 'm4a'
                  : 'flac';
            emitTask(params.sessionId, {
              ...initialTask,
              seq: 5,
              state: 'succeeded',
              bytesDone: totalBytes,
              bytesTotal: totalBytes,
              qualityUsed,
              outputPath: `D:\\Music\\拾音\\${initialTask.mid}.${ext}`,
            });
          }, startOffset + 1500)
        );
      });

      return result;
    },

    async downloadList({ sessionId, batchId }: DownloadListParams): Promise<Task[]> {
      await delay(70);
      ensureSignedIn(sessionId);
      const map = sessionTasks.get(sessionId);
      if (!map) {
        return [];
      }
      const list = Array.from(map.values());
      return batchId ? list.filter((t) => t.batchId === batchId) : list;
    },

    async downloadWatch({ sessionId, onProgress }: DownloadWatchParams): Promise<() => void> {
      ensureSignedIn(sessionId);
      const token = { sessionId, onProgress };
      watcher = token;
      return () => {
        if (watcher === token) {
          watcher = null;
        }
      };
    },

    async downloadClear({ sessionId }: DownloadClearParams): Promise<DownloadClearResult> {
      await delay(60);
      ensureSignedIn(sessionId);
      const map = sessionTasks.get(sessionId);
      if (!map) {
        return { removedIds: [] };
      }
      const removedIds: string[] = [];
      for (const [taskId, task] of Array.from(map.entries())) {
        if (task.state === 'succeeded' || task.state === 'failed') {
          map.delete(taskId);
          removedIds.push(taskId);
        }
      }
      return { removedIds };
    },

    async playResolve({ sessionId, listId, mid }: PlayResolveParams): Promise<PlayResolveResult> {
      await delay(60);
      ensureSignedIn(sessionId);
      const allowed = loadedListMids.get(listId);
      if (!mid.trim() || !allowed || !allowed.has(mid)) {
        rejectWith('INVALID_SELECTION', false);
      }
      // Preview mode must never fabricate or fake a real audio playback stream.
      rejectWith('UNAVAILABLE', false);
    },
  };
}
