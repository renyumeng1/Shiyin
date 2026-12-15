import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  Clock,
  Loader2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  ContractError,
  Song,
  Task,
  formatErrorMessage,
  formatTaskErrorCode,
  isAuthError,
} from '../api/contract';
import {
  formatArtists,
  formatBytes,
  formatQualityBadge,
  formatTaskStateLabel,
  getSongCoverIdentity,
} from '../utils/format';
import { AlbumCover } from '../components/AlbumCover';

type FilterTab = 'all' | 'downloading' | 'queued' | 'succeeded' | 'failed';

export interface DownloadsViewProps {
  tasks: Task[];
  retryableFailedTasks: Task[];
  concurrency: number;
  stats: {
    total: number;
    active: number;
    queued: number;
    downloading: number;
    processing: number;
    succeeded: number;
    failed: number;
  };
  syncing: boolean;
  retrying: boolean;
  clearing?: boolean;
  canClearFinished?: boolean;
  watchError: ContractError | null;
  songCache: ReadonlyMap<string, Song>;
  signedIn: boolean;
  canRetryTask: (task: Task) => boolean;
  onRetryFailedTasks: (tasks: Task[]) => void;
  onClearFinished?: () => void;
  onReconnect: () => void;
  onOpenSettings: () => void;
  onRequireLogin: () => void;
}

export function DownloadsView({
  tasks,
  retryableFailedTasks,
  concurrency,
  stats,
  syncing,
  retrying,
  clearing = false,
  canClearFinished = false,
  watchError,
  songCache,
  signedIn,
  canRetryTask,
  onRetryFailedTasks,
  onClearFinished,
  onReconnect,
  onOpenSettings,
  onRequireLogin,
}: DownloadsViewProps) {
  const [filter, setFilter] = useState<FilterTab>('all');

  const inFlightDownloadingCount = stats.downloading + stats.processing;
  const finishedCount = stats.succeeded + stats.failed;

  const filteredTasks = useMemo(() => {
    switch (filter) {
      case 'downloading':
        return tasks.filter(
          (t) => t.state === 'downloading' || t.state === 'processing'
        );
      case 'queued':
        return tasks.filter((t) => t.state === 'queued');
      case 'succeeded':
        return tasks.filter((t) => t.state === 'succeeded');
      case 'failed':
        return tasks.filter((t) => t.state === 'failed');
      case 'all':
      default:
        return tasks;
    }
  }, [filter, tasks]);

  return (
    <section aria-label="下载中心">
      <div className="view-header-bar">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div>
            <h1 className="view-title">下载中心</h1>
            <p className="view-subtitle">
              实时区分排队等待与正在传输的任务，展示字节进度、实际回退音质与文件落盘状态
            </p>
          </div>
          <div
            className="downloads-header-actions"
            style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
          >
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onOpenSettings}
              title="前往下载设置调整同时下载数量"
              data-testid="downloads-concurrency-btn"
            >
              <SlidersHorizontal size={14} />
              <span>并发 {concurrency} 首</span>
            </button>
            {signedIn && retryableFailedTasks.length > 0 && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={retrying}
                onClick={() => onRetryFailedTasks(retryableFailedTasks)}
                data-testid="retry-all-failed-btn"
              >
                <RotateCcw size={14} className={retrying ? 'spin' : ''} />
                <span>重试失败曲目 ({retryableFailedTasks.length})</span>
              </button>
            )}
            {signedIn && canClearFinished && onClearFinished && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={clearing || finishedCount === 0}
                onClick={onClearFinished}
                title="仅清空已完成和失败的历史记录，保留已下载的本地歌曲文件，不影响下载中与排队中任务"
                data-testid="clear-finished-downloads-btn"
              >
                {clearing ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Trash2 size={14} />
                )}
                <span>
                  {clearing ? '正在清空...' : `清空已结束 (${finishedCount})`}
                </span>
              </button>
            )}
            {signedIn && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={syncing}
                onClick={onReconnect}
              >
                <RefreshCw size={14} className={syncing ? 'spin' : ''} />
                <span>同步队列</span>
              </button>
            )}
          </div>
        </div>
        {signedIn && canClearFinished && (
          <p className="downloads-clear-hint" data-testid="downloads-clear-hint">
            一键清空仅清理已完成与失败的历史记录，不影响下载中或排队中的任务，本地已保存的歌曲文件会完整保留。
          </p>
        )}
      </div>

      {watchError && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-left">
            <AlertCircle size={18} />
            <span>{formatErrorMessage(watchError)}</span>
          </div>
          <div className="status-banner-actions">
            {isAuthError(watchError) ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onRequireLogin}
              >
                重新登录
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onReconnect}
              >
                重新订阅
              </button>
            )}
          </div>
        </div>
      )}

      <div className="downloads-summary-row">
        <div className="summary-tile">
          <div className="summary-tile-label">全部任务</div>
          <div className="summary-tile-value" data-testid="downloads-total-count">
            {stats.total}
          </div>
        </div>
        <div className="summary-tile">
          <div className="summary-tile-label">正在下载</div>
          <div
            className="summary-tile-value crimson"
            data-testid="downloads-active-downloading-count"
          >
            {inFlightDownloadingCount}
          </div>
        </div>
        <div className="summary-tile">
          <div className="summary-tile-label">排队等待</div>
          <div
            className="summary-tile-value slate"
            data-testid="downloads-queued-count"
          >
            {stats.queued}
          </div>
        </div>
        <div className="summary-tile">
          <div className="summary-tile-label">已完成</div>
          <div className="summary-tile-value emerald">{stats.succeeded}</div>
        </div>
        <div className="summary-tile">
          <div className="summary-tile-label">失败</div>
          <div className="summary-tile-value">{stats.failed}</div>
        </div>
      </div>

      <div className="filter-pills" role="tablist" aria-label="下载状态筛选">
        {(
          [
            ['all', `全部 (${stats.total})`],
            ['downloading', `正在下载 (${inFlightDownloadingCount})`],
            ['queued', `排队等待 (${stats.queued})`],
            ['succeeded', `已完成 (${stats.succeeded})`],
            ['failed', `失败 (${stats.failed})`],
          ] as [FilterTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            className={`filter-pill ${filter === key ? 'active' : ''}`}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {filteredTasks.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <ArrowDownToLine size={24} />
          </div>
          <h2 className="empty-state-title">
            {tasks.length === 0 ? '暂无下载任务' : '该筛选下暂无任务'}
          </h2>
          <p className="empty-state-desc">
            {tasks.length === 0
              ? '在“我喜欢的音乐”、搜索或歌单中勾选曲目并点击“下载已选”后，任务会实时显示在此处。'
              : '可切换上方状态筛选查看其他任务。'}
          </p>
        </div>
      ) : (
        <div className="task-list" data-testid="download-task-list">
          {filteredTasks.map((task) => {
            const song = songCache.get(task.mid);
            const hasTotal =
              task.bytesTotal !== null && task.bytesTotal > 0;
            const percent =
              task.state === 'succeeded'
                ? 100
                : hasTotal
                  ? Math.min(
                      100,
                      Math.round((task.bytesDone / task.bytesTotal!) * 100)
                    )
                  : 0;
            const isIndeterminate =
              (task.state === 'downloading' && !hasTotal) ||
              task.state === 'processing';
            const qualityFallback =
              Boolean(task.qualityUsed) &&
              task.qualityUsed !== task.qualityRequested;
            const retryable = canRetryTask(task);
            const isQueued = task.state === 'queued';
            const isActivelyDownloading =
              task.state === 'downloading' || task.state === 'processing';

            return (
              <article
                key={task.taskId}
                className={`task-card ${
                  isActivelyDownloading
                    ? 'is-downloading'
                    : isQueued
                      ? 'is-queued'
                      : ''
                }`.trim()}
                data-task-id={task.taskId}
                data-batch-id={task.batchId}
                data-task-state={task.state}
              >
                <AlbumCover
                  coverUrl={song?.coverUrl ?? null}
                  coverKey={
                    song
                      ? `task:${getSongCoverIdentity(song)}`
                      : `task:mid:${task.mid}`
                  }
                  alt={song?.title ?? task.mid}
                  className="task-cover"
                  iconSize={20}
                />

                <div className="task-info">
                  <div className="task-title" title={song?.title ?? task.mid}>
                    {song?.title ?? `曲目 ${task.mid}`}
                  </div>
                  <div className="task-sub">
                    {song
                      ? `${formatArtists(song.artists)}${song.albumTitle ? ` · ${song.albumTitle}` : ''}`
                      : `MID: ${task.mid}`}
                  </div>
                  {task.outputPath && (
                    <div className="task-path" title={task.outputPath}>
                      保存位置：{task.outputPath}
                    </div>
                  )}
                  {task.state === 'failed' && (
                    <div
                      className="task-path"
                      style={{ color: 'var(--accent-crimson)' }}
                    >
                      失败原因：{formatTaskErrorCode(task.errorCode)}
                    </div>
                  )}
                </div>

                <div className="task-progress-col">
                  <div className="task-progress-meta">
                    <span>
                      {isQueued
                        ? '等待并发槽位，尚未开始下载'
                        : task.state === 'succeeded'
                          ? hasTotal
                            ? formatBytes(task.bytesTotal)
                            : formatBytes(task.bytesDone)
                          : task.state === 'processing'
                            ? '正在写入封面与歌词元数据...'
                            : hasTotal
                              ? `${formatBytes(task.bytesDone)} / ${formatBytes(task.bytesTotal)}`
                              : task.bytesDone > 0
                                ? `${formatBytes(task.bytesDone)} / 大小未知`
                                : '正在连接音频流...'}
                    </span>
                    <span>
                      {isQueued
                        ? '排队中'
                        : task.state === 'succeeded'
                          ? '100%'
                          : isIndeterminate
                            ? '...'
                            : `${percent}%`}
                    </span>
                  </div>
                  <div
                    className={`progress-track ${isQueued ? 'queued-idle' : ''}`}
                    aria-hidden="true"
                  >
                    {!isQueued && (
                      <div
                        className={`progress-fill ${
                          task.state === 'succeeded'
                            ? 'succeeded'
                            : task.state === 'processing'
                              ? 'processing indeterminate'
                              : isIndeterminate
                                ? 'indeterminate'
                                : ''
                        }`}
                        style={
                          isIndeterminate
                            ? undefined
                            : { width: `${percent}%` }
                        }
                      />
                    )}
                  </div>
                </div>

                <div className="task-badges">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className={`state-pill ${task.state}`}>
                      {isQueued && (
                        <Clock
                          size={11}
                          style={{ marginRight: 4, verticalAlign: '-1.5px' }}
                        />
                      )}
                      {task.state === 'downloading' && (
                        <Loader2
                          size={11}
                          className="spin"
                          style={{ marginRight: 4, verticalAlign: '-1.5px' }}
                        />
                      )}
                      {formatTaskStateLabel(task.state)}
                    </span>
                    {retryable && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ height: 24, padding: '0 9px', fontSize: 11.5 }}
                        disabled={retrying}
                        onClick={() => onRetryFailedTasks([task])}
                        aria-label={`重试下载 ${song?.title ?? task.mid}`}
                      >
                        <RotateCcw size={11} />
                        <span>重试</span>
                      </button>
                    )}
                  </div>
                  <span
                    className={`quality-tag ${qualityFallback ? 'hires' : 'standard'}`}
                    data-quality-fallback={qualityFallback ? 'true' : 'false'}
                    title={
                      qualityFallback
                        ? `首选 ${task.qualityRequested} 不可用，已自动回退为实际高音质 ${task.qualityUsed}`
                        : task.qualityUsed
                          ? `实际下载音质：${task.qualityUsed}`
                          : `首选音质：${task.qualityRequested}（开始下载时自动匹配最接近的高音质）`
                    }
                  >
                    {qualityFallback ? (
                      <>
                        <span>回退</span>
                        <span style={{ margin: '0 4px', opacity: 0.65 }}>·</span>
                        {formatQualityBadge(task.qualityRequested)}
                        <ArrowRight size={11} style={{ margin: '0 3px' }} />
                        {formatQualityBadge(task.qualityUsed!)}
                      </>
                    ) : task.qualityUsed ? (
                      formatQualityBadge(task.qualityUsed)
                    ) : (
                      `首选 ${formatQualityBadge(task.qualityRequested)}`
                    )}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
