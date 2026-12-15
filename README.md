<p align="center"><img src="desktop-ui/src/assets/shiyin.png" width="96" alt="拾音图标"></p>

# 拾音 · Shiyin

用自己的 QQ 音乐账号听歌，查看同步歌词，把喜欢的歌曲按歌单或日期保存到本地。

**[下载 Android 安装包](https://github.com/renyumeng1/Shiyin/releases/download/v1.0.2/Shiyin-1.0.2.apk)** · [版本记录](https://github.com/renyumeng1/Shiyin/releases) · [反馈问题](https://github.com/renyumeng1/Shiyin/issues)

当前版本为 Android 1.0.2，支持 Android 8.0 及以上的 arm64-v8a 和 x86_64 设备。仓库同时包含 Windows 客户端源码，本次发布提供 APK。

## 第一次使用

1. 安装 APK，打开拾音，登录 QQ 音乐账号。
2. 在「下载设置」中选择保存目录，允许拾音向该文件夹写入。重启后会自动恢复目录。
3. 打开「每日推荐」「我喜欢的音乐」或「歌单与链接」。点歌名试听，勾选歌曲后点「下载已选」。想保存整张歌单时可以先全选。
4. 播放时点左下角封面打开歌词页。点任意带时间的歌词即可跳到对应位置，按系统返回键回到列表。

## 听歌与同步

- **试听和下载分别设置音质**。播放时可切换音质，所选音质不可用时会尝试相近档位。可用音源取决于账号权限和曲目。
- **喜欢与日推优先显示缓存**。切换页面时后台刷新，回到「我喜欢的音乐」时立即请求同步。停留在该页面时每 15 秒检查一次，新增红心显示时间也取决于 QQ 音乐的同步速度。
- **查看收藏的歌单**。在「歌单与链接」里直接打开已收藏的歌单，也可以粘贴分享链接或歌单 ID。
- **双语歌词**。原文和译文靠左对齐，当前行随播放高亮。翻译以曲目提供的内容为准。

## 文件与任务

| 来源 | 保存目录示例 |
| --- | --- |
| 每日推荐 | `每日推荐/2026-12-15/` |
| 我喜欢的音乐 | `我喜欢/` |
| 歌单 | `歌单名称/` |

下载并发数可设为 1 到 10。在「下载中心」点击「清空已结束」会移除成功和失败记录，保留本地歌曲以及排队和运行中的任务。

Android 版在设备上处理账号和曲库请求。登录凭据及列表首页缓存使用 Android Keystore 管理的密钥加密。反馈问题时请勿附上登录二维码、Cookie 或带签名的音频链接。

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
