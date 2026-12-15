import { Check, FolderOpen, Minus, Moon, Plus, Sun } from 'lucide-react';
import { Destination, Quality } from '../api/contract';
import {
  MAX_CONCURRENCY,
  MIN_CONCURRENCY,
  clampConcurrency,
} from '../state/downloads';
import { QUALITY_OPTIONS } from '../utils/format';

export type ThemeMode = 'dark' | 'light';

const CONCURRENCY_PRESETS = [1, 2, 4, 6, 8, 10] as const;

export interface SettingsViewProps {
  quality: Quality;
  playQuality: Quality;
  supportsPlayQuality?: boolean;
  concurrency: number;
  destination: Destination | null;
  theme: ThemeMode;
  onQualityChange: (quality: Quality) => void;
  onPlayQualityChange: (quality: Quality) => void;
  onConcurrencyChange: (concurrency: number) => void;
  onChooseDestination: () => void;
  onThemeChange: (theme: ThemeMode) => void;
}

export function SettingsView({
  quality,
  playQuality,
  supportsPlayQuality = false,
  concurrency,
  destination,
  theme,
  onQualityChange,
  onPlayQualityChange,
  onConcurrencyChange,
  onChooseDestination,
  onThemeChange,
}: SettingsViewProps) {
  const safeConcurrency = clampConcurrency(concurrency);

  return (
    <section aria-label="下载设置">
      <div className="view-header-bar">
        <div>
          <h1 className="view-title">下载设置</h1>
          <p className="view-subtitle">
            配置保存目录、并发数量、下载音质、试听音质与界面主题外观
          </p>
        </div>
      </div>

      <div className="settings-stack">
        <div className="panel-card">
          <h2 className="panel-title">保存目录</h2>
          <p className="panel-desc">
            仅使用经系统目录选择器授权的根目录；下载时会自动按来源分类存放到子目录，文件处理完成并确认落盘后才标记为下载成功。
          </p>
          <div className="inline-input-bar">
            <input
              type="text"
              readOnly
              className="inline-text-input"
              value={destination ? destination.displayPath : ''}
              placeholder="尚未选择保存目录，下载前请先授权目录"
              aria-label="当前保存目录"
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onChooseDestination}
            >
              <FolderOpen size={14} />
              <span>选择目录</span>
            </button>
          </div>
          <div className="dir-layout-hints" data-testid="dir-layout-hints">
            <span className="dir-layout-label">自动分类子目录：</span>
            <span className="dir-layout-pill">我喜欢</span>
            <span className="dir-layout-pill">每日推荐/日期</span>
            <span className="dir-layout-pill">歌单名</span>
            <span className="dir-layout-note">（对应各下载来源自动归档）</span>
          </div>
        </div>

        <div className="panel-card">
          <div className="concurrency-header-row">
            <div>
              <h2 className="panel-title">同时下载数量</h2>
              <p className="panel-desc" style={{ marginBottom: 0 }}>
                控制同时下载的歌曲并发数（{MIN_CONCURRENCY}–{MAX_CONCURRENCY}，默认 4），超出并发数的任务将先排队等待；建议 3–6，过高可能触发限流。
              </p>
            </div>
            <div className="concurrency-stepper" aria-label="调整同时下载数量">
              <button
                type="button"
                className="stepper-btn"
                aria-label="减少并发数"
                disabled={safeConcurrency <= MIN_CONCURRENCY}
                onClick={() => onConcurrencyChange(safeConcurrency - 1)}
                data-testid="concurrency-dec-btn"
              >
                <Minus size={14} />
              </button>
              <span
                className="concurrency-value"
                data-testid="concurrency-value"
              >
                {safeConcurrency}
              </span>
              <button
                type="button"
                className="stepper-btn"
                aria-label="增加并发数"
                disabled={safeConcurrency >= MAX_CONCURRENCY}
                onClick={() => onConcurrencyChange(safeConcurrency + 1)}
                data-testid="concurrency-inc-btn"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>

          <div className="concurrency-control-body">
            <input
              type="range"
              min={MIN_CONCURRENCY}
              max={MAX_CONCURRENCY}
              step={1}
              value={safeConcurrency}
              onChange={(e) => onConcurrencyChange(Number(e.target.value))}
              className="concurrency-slider"
              aria-label="同时下载数量滑块"
              data-testid="concurrency-slider"
            />
            <div className="concurrency-presets" role="group" aria-label="常用并发档位">
              {CONCURRENCY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`preset-pill ${safeConcurrency === preset ? 'active' : ''}`}
                  aria-pressed={safeConcurrency === preset}
                  onClick={() => onConcurrencyChange(preset)}
                >
                  {preset} 首
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="panel-card">
          <h2 className="panel-title">首选音质</h2>
          <p className="panel-desc">
            优先下载所选规格；若目标曲目缺少该规格或列表未标注音质，将自动选择最接近的高音质并在下载中心标明实际回退格式。
          </p>
          <div className="quality-grid" role="radiogroup" aria-label="首选音质">
            {QUALITY_OPTIONS.map((opt) => {
              const selected = opt.value === quality;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`quality-card ${selected ? 'selected' : ''}`}
                  onClick={() => onQualityChange(opt.value)}
                >
                  <div className="quality-card-top">
                    <span className="quality-card-name">{opt.label}</span>
                    {selected ? (
                      <Check size={15} color="var(--accent-crimson)" />
                    ) : (
                      <span className={`quality-tag ${opt.tier}`}>
                        {opt.shortLabel}
                      </span>
                    )}
                  </div>
                  <span className="quality-card-detail">{opt.detail}</span>
                </button>
              );
            })}
          </div>
        </div>

        {supportsPlayQuality && (
          <div className="panel-card">
            <h2 className="panel-title">在线试听音质</h2>
            <p className="panel-desc">
              独立于下载音质持久化保存，调整后立即切换当前播放曲目音质并尽可能保持播放进度；若该规格暂不可播，将自动回退并显示实际可播音质。
            </p>
            <div
              className="quality-grid"
              role="radiogroup"
              aria-label="在线试听音质"
              data-testid="play-quality-radiogroup"
            >
              {QUALITY_OPTIONS.map((opt) => {
                const selected = opt.value === playQuality;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`quality-card ${selected ? 'selected' : ''}`}
                    onClick={() => onPlayQualityChange(opt.value)}
                  >
                    <div className="quality-card-top">
                      <span className="quality-card-name">{opt.label}</span>
                      {selected ? (
                        <Check size={15} color="var(--accent-crimson)" />
                      ) : (
                        <span className={`quality-tag ${opt.tier}`}>
                          {opt.shortLabel}
                        </span>
                      )}
                    </div>
                    <span className="quality-card-detail">{opt.detail}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="panel-card">
          <h2 className="panel-title">界面外观</h2>
          <p className="panel-desc">
            在深色剧场与浅色纯净之间即时切换，适配不同光线下的长列表浏览。
          </p>
          <div className="theme-options" role="radiogroup" aria-label="界面外观">
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'dark'}
              className={`theme-card ${theme === 'dark' ? 'selected' : ''}`}
              onClick={() => onThemeChange('dark')}
            >
              <Moon size={18} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>深色剧场</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  沉稳暗炭底色，突出专辑封面质感
                </div>
              </div>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={theme === 'light'}
              className={`theme-card ${theme === 'light' ? 'selected' : ''}`}
              onClick={() => onThemeChange('light')}
            >
              <Sun size={18} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>浅色纯净</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  柔和云白画布，日间阅读清晰通透
                </div>
              </div>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
