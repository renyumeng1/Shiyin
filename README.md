<p align="center"><img src="desktop-ui/src/assets/shiyin.png" width="96" alt="拾音图标"></p>

# 拾音 · Shiyin

**批量下载 QQ 音乐的「每日推荐 30 首」和「我喜欢的音乐」，把歌词和专辑封面一起存进音乐文件。**

QQ 音乐客户端下载的部分歌曲采用加密格式，换到其他播放器时往往无法直接打开。拾音通过你的 QQ 音乐账号获取可用音源，保存为 MP3、FLAC 等常见格式，方便你在本地播放器里收听。

下载时，拾音会把能获取到的**歌词和专辑封面写入音频文件的元数据**。把歌曲复制到另一台设备时，只需带走音乐文件，支持读取内嵌标签的播放器就能显示封面和歌词。

**[下载 Windows x64 安装包](https://github.com/renyumeng1/Shiyin/releases/download/v1.0.2/Shiyin-1.0.2-x64-setup.exe)** · **[下载 Android 安装包](https://github.com/renyumeng1/Shiyin/releases/download/v1.0.2/Shiyin-1.0.2.apk)** · [版本记录](https://github.com/renyumeng1/Shiyin/releases) · [反馈问题](https://github.com/renyumeng1/Shiyin/issues)

当前版本为 1.0.2。Windows 用户运行 x64 安装程序，Android 用户安装 APK，支持 Android 8.0 及以上的 arm64-v8a 和 x86_64 设备。

## 下载日推和红心歌曲

首次打开拾音，登录 QQ 音乐账号，在「下载设置」里选好保存目录和下载音质。下次打开时会自动恢复目录。

- **保存今天的 30 首日推**。打开「每日推荐」，点「全选」再点「下载已选」。拾音按日期建立文件夹，隔天也能找到昨天听过的歌。
- **下载「我喜欢的音乐」**。打开红心列表，可以先试听、跨页勾选，再点「下载已选」。想把整份收藏存到本地，也可以直接全选。歌曲统一保存在 `我喜欢/` 文件夹中。

可下载的曲目和音质取决于账号权限。已有的 QQ 音乐加密文件无需导入，直接在拾音里选择对应歌曲重新下载即可。

## 听歌与同步

- **试听和下载分别设置音质**。播放时可切换音质，所选音质不可用时会尝试相近档位。可用音源取决于账号权限和曲目。
- **喜欢与日推优先显示缓存**。切换页面时后台刷新，回到「我喜欢的音乐」时立即请求同步。停留在该页面时每 15 秒检查一次，新增红心显示时间也取决于 QQ 音乐的同步速度。
- **查看收藏的歌单**。在「歌单与链接」里直接打开已收藏的歌单，也可以粘贴分享链接或歌单 ID。
- **双语歌词**。播放时点左下角封面打开歌词页。原文和译文靠左对齐，当前行随播放高亮，点歌词即可跳到对应位置。

## 文件与任务

| 来源 | 保存目录示例 |
| --- | --- |
| 每日推荐 | `每日推荐/2026-12-15/` |
| 我喜欢的音乐 | `我喜欢/` |
| 歌单 | `歌单名称/` |

下载并发数可设为 1 到 10。在「下载中心」点击「清空已结束」会移除成功和失败记录，保留本地歌曲以及排队和运行中的任务。

登录凭据及列表首页缓存在本机加密保存，Windows 使用 DPAPI，Android 使用由 Android Keystore 管理的密钥。反馈问题时请勿附上登录二维码、Cookie 或带签名的音频链接。

## 从源码构建 Windows

在 Windows x64 上准备好 Node.js 22、uv、Rust MSVC 工具链、Visual Studio C++ 构建工具和 WebView2。打开 PowerShell，在仓库根目录运行以下命令。

```powershell
.\desktop\build-windows.ps1
```

默认输出目录为 `src-tauri/target/release/bundle/nsis/`。本次 Windows 版本的源码见 [v1.0.2-windows](https://github.com/renyumeng1/Shiyin/tree/v1.0.2-windows)。

## 从源码构建 Android

以下命令在 Windows PowerShell 的仓库根目录执行。准备好 Git、Node.js 22、uv、JDK 17 和 Android SDK 37，确保可以从命令行运行 `java` 和 `keytool`。若 SDK 未安装在默认目录，请先设置 `ANDROID_HOME`。

```powershell
uv sync --frozen --no-install-project --python 3.12
npm.cmd --prefix desktop-ui ci
npm.cmd --prefix desktop-ui test
.\.venv\Scripts\python.exe -m unittest desktop.test_service desktop.test_mobile
.\android\build.ps1
```

安装包生成在 `android/build/outputs/apk/release/Shiyin-release.apk`。构建脚本首次运行时会在当前用户的 `.android/shiyin` 下创建本地签名密钥。请妥善备份。自行构建的 APK 与发布包签名不同，无法直接覆盖安装。

## 项目结构与来源

- `android/` 包含 Android 宿主、系统目录授权和本地服务。
- `desktop-ui/` 是 Android 和 Windows 共用的 React 界面。
- `desktop/` 包含账号、曲库、下载服务及 Windows 构建脚本，`src-tauri/` 是 Windows 客户端。
- `api/`、`downloader/`、`decryptor/` 和 `utils/` 包含音乐接口、下载和文件处理代码。

拾音由 Amamiyaren 维护，基于 [march7903/musicdown](https://github.com/march7903/musicdown) 和 [renyumeng1/musicdown](https://github.com/renyumeng1/musicdown) 的代码开发。感谢上游项目和依赖库的贡献者。

拾音是第三方客户端。请仅下载你有权保存的音乐，遵守平台服务条款和版权要求。
