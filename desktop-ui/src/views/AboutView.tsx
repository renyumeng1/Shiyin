import shiyinIcon from '../assets/shiyin.png';

interface LicenseEntry {
  name: string;
  license: string;
  notice: string;
}

const LICENSE_NOTICES: readonly LicenseEntry[] = [
  {
    name: 'React & React DOM',
    license: 'MIT License',
    notice: 'Copyright (c) Meta Platforms, Inc. and affiliates. Used for the desktop user interface.',
  },
  {
    name: '@tauri-apps/api & Tauri 2',
    license: 'Apache-2.0 / MIT',
    notice: 'Copyright (c) Tauri Programme within The Commons Conservancy. Desktop runtime and IPC bridge.',
  },
  {
    name: 'lucide-react',
    license: 'ISC License',
    notice: 'Copyright (c) Lucide Contributors. Portions derived from Feather Icons (MIT).',
  },
  {
    name: 'Vite',
    license: 'MIT License',
    notice: 'Copyright (c) Yuxi (Evan) You and Vite contributors. Frontend build tooling.',
  },
  {
    name: 'TypeScript',
    license: 'Apache-2.0 License',
    notice: 'Copyright (c) Microsoft Corporation. Static type checking and language tooling.',
  },
];

export interface AboutViewProps {
  isAndroid?: boolean;
}

export function AboutView({ isAndroid = false }: AboutViewProps = {}) {
  return (
    <section aria-label="关于 拾音">
      <div className="view-header-bar">
        <div>
          <h1 className="view-title">关于</h1>
          <p className="view-subtitle">版本信息、开发者归属与第三方开源许可声明</p>
        </div>
      </div>

      <div className="settings-stack">
        <div className="about-hero-card">
          <img
            src={shiyinIcon}
            alt="拾音 应用图标"
            className="about-crest-img"
            draggable={false}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2
              style={{
                margin: 0,
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: '0.01em',
              }}
              data-testid="about-brand-title"
            >
              拾音
            </h2>
            <p
              style={{
                margin: '4px 0 0',
                fontSize: 13.5,
                color: 'var(--text-secondary)',
              }}
            >
              {isAndroid
                ? '面向 Android 打造的拾音音乐客户端，支持 QQ 音乐“我喜欢的音乐”缓存秒开与静默刷新、每日推荐、账号收藏歌单、曲库搜索、在线试听与沉浸同步歌词、多音质并发下载及目录恢复管理。'
                : '基于 Rust + Tauri 2 构建的 Windows 音乐桌面客户端，支持 QQ 音乐“我喜欢的音乐”分页浏览与精细选曲、每日推荐、曲库搜索、歌单解析、在线直接试听及多音质并发下载管理。'}
            </p>
            <div className="about-meta-grid">
              <div className="about-meta-item">
                <div className="about-meta-label">开发者</div>
                <div className="about-meta-value" data-testid="about-developer">
                  Amamiyaren
                </div>
              </div>
              <div className="about-meta-item">
                <div className="about-meta-label">
                  {isAndroid ? 'Android 版本' : '桌面界面版本'}
                </div>
                <div className="about-meta-value" data-testid="about-version">
                  {isAndroid ? 'v1.0.2' : 'v1.0.1'}
                </div>
              </div>
              <div className="about-meta-item">
                <div className="about-meta-label">运行架构</div>
                <div className="about-meta-value" data-testid="about-runtime">
                  {isAndroid ? 'Android WebView' : 'Rust + Tauri 2 (Windows x64)'}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="panel-card">
          <h2 className="panel-title">第三方开源许可与版权声明</h2>
          <p className="panel-desc">
            本应用界面遵循各开源组件许可证要求，保留其版权、许可及归属声明。发行打包时请随附完整依赖许可文本。
          </p>
          <div className="license-list" data-testid="about-licenses">
            {LICENSE_NOTICES.map((entry) => (
              <div key={entry.name} className="license-item">
                <div>
                  <div className="license-pkg">{entry.name}</div>
                  <div className="license-notice">{entry.notice}</div>
                </div>
                <span className="license-badge">{entry.license}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="panel-card">
          <h2 className="panel-title">隐私与凭据安全说明</h2>
          <p className="panel-desc" style={{ marginBottom: 0 }}>
            账号登录会话与凭据仅由本机 Rust 后端受保护管理，界面不持久化凭据、验证码或签名媒体链接；专辑封面均直接读取曲目对应的真实封面资源。
          </p>
        </div>
      </div>
    </section>
  );
}
