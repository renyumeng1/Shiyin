export type ErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_EXPIRED'
  | 'RATE_LIMITED'
  | 'NETWORK'
  | 'INCOMPLETE_PAGE'
  | 'STALE_LIST'
  | 'INVALID_SELECTION'
  | 'UNAVAILABLE'
  | 'IO';

export interface ContractError {
  code: ErrorCode;
  retryable: boolean;
}

export type SessionState = 'signedOut' | 'signedIn';

export interface Session {
  state: SessionState;
  sessionId: string | null;
  displayName: string | null;
  avatarUrl?: string | null;
}

export type LoginMethod = 'QQ' | 'WX' | 'phone';

export type LoginState =
  | 'waiting'
  | 'scanned'
  | 'codeSent'
  | 'expired'
  | 'signedIn';

export interface Login {
  loginId: string;
  state: LoginState;
  qrDataUrl: string | null;
  session: Session | null;
}

export type Quality =
  | 'MASTER'
  | 'ATMOS_2'
  | 'ATMOS_51'
  | 'flac'
  | '320'
  | '128'
  | 'm4a';

export interface Song {
  mid: string;
  title: string;
  artists: string[];
  albumMid: string | null;
  albumTitle: string | null;
  coverUrl: string | null;
  qualities: Quality[] | null;
}

export interface Collection {
  id: string;
  title: string;
  coverUrl: string | null;
  songCount?: number | null;
}

export interface Page<T> {
  listId: string;
  items: T[];
  total: number | null;
  nextCursor: string | null;
}

export type SearchKind = 'song' | 'album' | 'playlist';
export type CollectionKind = 'album' | 'playlist' | 'daily';

export interface Destination {
  destinationId: string;
  displayPath: string;
}

export type TaskState =
  | 'queued'
  | 'downloading'
  | 'processing'
  | 'succeeded'
  | 'failed';

export interface Task {
  batchId: string;
  taskId: string;
  mid: string;
  seq: number;
  state: TaskState;
  bytesDone: number;
  bytesTotal: number | null;
  qualityRequested: Quality;
  qualityUsed: Quality | null;
  outputPath: string | null;
  errorCode: ErrorCode | null;
}

export interface DownloadStartResult {
  batchId: string | null;
  tasks: Task[];
}

export interface LoginStartParams {
  method: LoginMethod;
  phone?: string;
  countryCode?: string;
}

export interface FavoritesPageParams {
  sessionId: string;
  cursor?: string;
}

export interface SearchParams {
  sessionId: string;
  kind: SearchKind;
  keyword: string;
  cursor?: string;
}

export interface CollectionPageParams {
  sessionId: string;
  kind: CollectionKind;
  id?: string;
  shareUrl?: string;
  cursor?: string;
}

export interface DownloadStartParams {
  sessionId: string;
  listId: string;
  selectedMids: string[];
  quality: Quality;
  destinationId: string;
  requestId: string;
  concurrency: number;
}

export interface DownloadListParams {
  sessionId: string;
  batchId?: string;
}

export interface DownloadWatchParams {
  sessionId: string;
  onProgress: (task: Task) => void;
}

export interface DownloadClearParams {
  sessionId: string;
}

export interface DownloadClearResult {
  removedIds: string[];
}

export interface PlayResolveParams {
  sessionId: string;
  listId: string;
  mid: string;
  quality?: Quality;
}

export interface PlayResolveResult {
  url: string;
  quality: string;
}

export type LibraryCacheKind = 'favorites' | 'daily';

export interface LibraryCachedParams {
  sessionId: string;
  kind: LibraryCacheKind;
}

export interface LyricsGetParams {
  sessionId: string;
  listId: string;
  mid: string;
}

export interface LyricsResult {
  lyric: string;
  translation: string;
}

export interface FavoritePlaylistsParams {
  sessionId: string;
  cursor?: string;
}

export interface DesktopApi {
  readonly mode: 'tauri' | 'android' | 'preview';
  sessionGet(): Promise<Session>;
  logout(): Promise<Session>;
  loginStart(params: LoginStartParams): Promise<Login>;
  loginPoll(params: { loginId: string }): Promise<Login>;
  loginVerify(params: { loginId: string; code: string }): Promise<Login>;
  loginCancel(params: { loginId: string }): Promise<null>;
  favoritesPage(params: FavoritesPageParams): Promise<Page<Song>>;
  searchSongs(params: Omit<SearchParams, 'kind'>): Promise<Page<Song>>;
  searchCollections(
    params: Omit<SearchParams, 'kind'> & { kind: 'album' | 'playlist' }
  ): Promise<Page<Collection>>;
  collectionPage(params: CollectionPageParams): Promise<Page<Song>>;
  destinationChoose(): Promise<Destination | null>;
  destinationRestore?(): Promise<Destination | null>;
  libraryCached?(params: LibraryCachedParams): Promise<Page<Song> | null>;
  favoritePlaylists?(params: FavoritePlaylistsParams): Promise<Page<Collection>>;
  lyricsGet?(params: LyricsGetParams): Promise<LyricsResult>;
  downloadStart(params: DownloadStartParams): Promise<DownloadStartResult>;
  downloadList(params: DownloadListParams): Promise<Task[]>;
  downloadWatch(params: DownloadWatchParams): Promise<() => void>;
  downloadClear?(params: DownloadClearParams): Promise<DownloadClearResult>;
  playResolve(params: PlayResolveParams): Promise<PlayResolveResult>;
}

const VALID_ERROR_CODES = new Set<ErrorCode>([
  'AUTH_REQUIRED',
  'AUTH_EXPIRED',
  'RATE_LIMITED',
  'NETWORK',
  'INCOMPLETE_PAGE',
  'STALE_LIST',
  'INVALID_SELECTION',
  'UNAVAILABLE',
  'IO',
]);

export function isContractError(value: unknown): value is ContractError {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === 'string' &&
    VALID_ERROR_CODES.has(candidate.code as ErrorCode) &&
    typeof candidate.retryable === 'boolean'
  );
}

/**
 * Safely normalize any rejected value into a ContractError without exposing
 * raw upstream error text or sensitive payloads to the interface.
 */
export function normalizeContractError(error: unknown): ContractError {
  if (isContractError(error)) {
    return { code: error.code, retryable: error.retryable };
  }
  if (error && typeof error === 'object') {
    const candidate = error as Record<string, unknown>;
    if (
      typeof candidate.code === 'string' &&
      VALID_ERROR_CODES.has(candidate.code as ErrorCode)
    ) {
      return {
        code: candidate.code as ErrorCode,
        retryable: Boolean(candidate.retryable),
      };
    }
  }
  return { code: 'UNAVAILABLE', retryable: false };
}

export function isAuthError(error: ContractError | null): boolean {
  return error?.code === 'AUTH_REQUIRED' || error?.code === 'AUTH_EXPIRED';
}

export function formatErrorMessage(error: ContractError): string {
  switch (error.code) {
    case 'AUTH_REQUIRED':
      return '请先登录 QQ 音乐账号后再继续操作。';
    case 'AUTH_EXPIRED':
      return '当前登录状态已过期，请重新登录账号。';
    case 'RATE_LIMITED':
      return '请求过于频繁，请稍等片刻后重试。';
    case 'NETWORK':
      return '网络连接中断或响应超时，请检查网络后重试。';
    case 'INCOMPLETE_PAGE':
      return '分页数据读取不完整，已保留先前加载的曲目，可点击重试继续读取。';
    case 'STALE_LIST':
      return '当前列表快照已失效，请刷新列表后重新选择歌曲。';
    case 'INVALID_SELECTION':
      return '所选曲目与当前列表不匹配，请刷新列表并重新勾选。';
    case 'IO':
      return '目标目录无法写入或空间不足，请检查目录权限或重新选择保存路径。';
    case 'UNAVAILABLE':
    default:
      return '当前内容或服务暂不可用，请稍后再试。';
  }
}

export function formatTaskErrorCode(code: ErrorCode | null): string {
  if (!code) {
    return '下载未完成';
  }
  switch (code) {
    case 'AUTH_REQUIRED':
    case 'AUTH_EXPIRED':
      return '登录状态失效';
    case 'RATE_LIMITED':
      return '触发限流，请稍后重试';
    case 'NETWORK':
      return '网络传输中断';
    case 'IO':
      return '文件写入失败';
    case 'UNAVAILABLE':
      return '暂无可用音质资源';
    case 'STALE_LIST':
      return '列表快照已过期';
    case 'INVALID_SELECTION':
      return '曲目校验失败';
    case 'INCOMPLETE_PAGE':
      return '曲目数据不完整';
  }
}
