# musicdown Windows 桌面接口 v1

## 平台与分工

Windows x64 首版选 Rust + Tauri 2。Rust 管理会话代次、列表快照、下载队列和进度，独立核心不依赖窗口或平台路径。Windows 用随包分发的 Python 子进程复用 QQ 音乐和音频处理，通过私有标准输入输出交换带请求 ID 的 JSON 行。只启动应用自带程序，无需用户安装 Python。代价是包体增加、子进程生命周期及两端错误映射需要测试。沿用 PySide6 改动最少，但保留了窗口与任务调度的耦合。首版全量重写 QQ 协议会把登录和音频处理也纳入迁移风险。

Android 后续复用 Rust 核心和下述数据契约。把账号服务、媒体获取及写入、凭据存储抽象为适配器，移动端替换 Python 子进程、Windows 凭据库与目录选择，实现原生授权存储。首版验收 Windows 安装包及 WebView2 环境。参考 [Tauri 环境要求](https://v2.tauri.app/start/prerequisites/) 和 [Channels](https://v2.tauri.app/develop/calling-frontend/#channels)。

Codex 负责非 UI 实现、打包和结果验证。全部界面设计、实现、文案及视觉检查仅由 Antigravity 的 Gemini 4 Neon 独立完成，不可用时暂停 UI。由其参考 [AlgerMusicPlayer](https://github.com/algerkong/AlgerMusicPlayer) 和网易云音乐，使用真实专辑封面。关于页开发者仅 Amamiyaren。发行前核对实际引入的代码、素材和依赖许可，保留要求的版权、许可及归属声明。现有 Web 和 Telegram 入口保持独立。

## 现有能力与接入点

| 代码 | 已有行为与迁移边界 |
| --- | --- |
| main.py、ui/mainui.py、PACKAGING.md | PySide6、线程任务、表格选曲、批量下载、进度，已有 Nuitka 打包流程。窗口对象不进入子进程。 |
| ui/login_dialog.py、api/qqmusic.py | QQ / WX 扫码、手机号流程、会话信息。现有手机号调用缺少验证码回调，迁移时拆开发送与验证。凭据存在不能直接判定仍有效。 |
| api/qqmusic.py | 歌曲、专辑、歌单搜索与详情，歌单链接解析，每日推荐及备用链接。普通歌单按 100 首分页，缺总数时会提前结束。需新增当前账号收藏入口。 |
| api/qm.py、downloader/music_downloader.py、utils/quality.py | 专辑图地址、音质回退、字节回调、封面与歌词写入。保留首选与实际音质，传输结束后仍有文件处理。 |

## Tauri 命令约定

命令名用 snake_case。下列花括号是 invoke 的顶层参数，无参传空对象。字段用 camelCase，ID 均为字符串，? 表示可省略，null 表示未知。成功直接返回数据，失败拒绝并返回 `{code,retryable}`。错误码包括 AUTH_REQUIRED、AUTH_EXPIRED、RATE_LIMITED、NETWORK、INCOMPLETE_PAGE、STALE_LIST、INVALID_SELECTION、UNAVAILABLE、IO。错误不透传服务端原文。

### 登录

- `session_get()`、`logout()` → Session = `{state: signedOut|signedIn, sessionId: string|null, displayName: string|null}`。sessionId 是本地代次标识。退出、失效或换号时撤销旧快照，丢弃迟到响应，停止旧账号待执行任务，禁止用新账号续跑。
- `login_start({method: QQ|WX|phone, phone?, countryCode?})` → Login = `{loginId,state: waiting|scanned|codeSent|expired|signedIn,qrDataUrl: string|null,session: Session|null}`。手机号模式传号码字符串和数字区号，默认 86。
- `login_poll({loginId})`、`login_verify({loginId,code})` → Login，验证码按字符串处理。取消用 `login_cancel({loginId})` → null。二维码仅短时驻留内存。会话密钥仅在本机后端受保护存储，禁止将凭据、验证码、签名媒体链接写入日志、命令行、提交、安装包或报告。只向登录及业务所需的 QQ 服务发送必要认证信息。

### 曲库与封面

- `favorites_page({sessionId,cursor?})` → Page<Song> = `{listId,items,total: number|null,nextCursor: string|null}`。首次省略 cursor，后续原样回传 nextCursor，直到 null。listId 在同一轮内固定。游标绑定代次、查询和页码，重复请求同一页不重复追加。
- 锁文件与本机 qqmusic-api-python 0.4.1 的 user.py 已核对。用当前有效 credential.musicid 调用 user.get_euin，再以该账号调用 user.get_fav_song(euin, page=1, num=100, credential=credential)，逐页递增。该方法使用 dirid 201。禁止接收外部账号 ID、靠名称猜测或改用收藏歌单列表。空 euin 返回认证或账号解析错误。
- 读取 songlist、total_song_num。按原始页位置推进，按歌曲 mid 首次出现顺序去重。可信总数达到后结束。SDK 缺总数时会补 0，有歌曲时视为未知，继续到有效空页。确认响应有效且登录有效后才接受空收藏。提前空页、重复整页无进展、结构异常或总数矛盾返回 INCOMPLETE_PAGE，保留已读页并允许重试。加载只取元数据与封面，不获取音频或创建任务。
- Song = `{mid,title,artists: string[],albumMid: string|null,albumTitle: string|null,coverUrl: string|null,qualities: Quality[]|null}`。以 album.mid 构造 api/qm.py 的 QQ 专辑 HTTPS 图地址，缓存按 albumMid 隔离。缺图返回 null，加载失败按缺图处理，不借用其他专辑图。音质未知与空数组分开。
- `search({sessionId,kind: song|album|playlist,keyword,cursor?})` → Page<Song> 或 Page<Collection>。Collection = `{id,title,coverUrl: string|null}`。专辑 id 为 albumMid，歌单 id 为 disstid。
- `collection_page({sessionId,kind: album|playlist|daily,id?,shareUrl?,cursor?})` → Page<Song>。首次专辑传 id，歌单传 id 或 QQ 分享链接，每日推荐可带备用链接。后续保持查询参数不变。链接只允许受支持的 QQ 音乐域名并校验重定向。

### 选曲与下载

1. 每轮新列表从空集合开始，按 listId 和 mid 维护选择。翻页保留选择，新页默认未选。全选覆盖当前查询的全部页，先读完再一次性应用，失败保留原选择。取消全选清空并使在途全选失效。刷新或换号清空。选曲操作不创建任务。
2. `destination_choose()` → `{destinationId,displayPath}` 或取消时 null。后端只接受已授权的目标标识。Quality 取 MASTER、ATMOS_2、ATMOS_51、flac、320、128、m4a，均为字符串。
3. `download_start({sessionId,listId,selectedMids: string[],quality,destinationId,requestId})` → `{batchId: string|null,tasks: Task[]}`。点击时冻结所选 ID。空选不调用，后端收到空数组也返回 `{"batchId":null,"tasks":[]}`，不建目录、批次或任务。非空时先校验全部 ID 属于本轮已加载歌曲，任一非法则整批拒绝。按 mid 去重，一首一任务。同一会话相同 requestId 重试返回原批次，参数冲突拒绝。绝不将缺省选择扩展成整表。
4. `download_list({sessionId,batchId?})` → Task[]。`download_watch({sessionId,onProgress})` → null，注册 Tauri Channel<Task>，先订阅再查快照，重连同理。每次更新发送完整 Task，按 taskId 取最大 seq，替换旧订阅，退出时释放。
5. Task = `{batchId,taskId,mid,seq,state,bytesDone,bytesTotal: number|null,qualityRequested,qualityUsed: Quality|null,outputPath: string|null,errorCode: string|null}`。seq 和字节数为非负整数。state 依次为 queued、downloading、processing、succeeded，任一非终态可转 failed。总字节未知时传 null。沿用既有音质回退，报告实际格式。完成处理并确认文件落盘才成功，失败清理本次残片，保留同名已有文件。

## 后端接入

- Rust 路径依赖为 `desktop/core`。宿主用受信任的随包程序构造 `Pipe::spawn(&mut command)`，交给 `Runtime::spawn(pipe)`，应用内共享同一个 Runtime。开发环境从仓库根目录运行 `python -m desktop.worker`。子进程使用标准管道，打包时保留管道，用 Rust 的 CREATE_NO_WINDOW 隐藏控制台。
- 在阻塞线程上调用 `runtime.submit(move |core| core.invoke(&command, args))`，失败用 `musicdown_core::error` 映射。目录选择成功后在宿主调用 `core.authorize(path)`。订阅调用 `core.watch(&session_id, move |task| { let _ = channel.send(task); })`。以上两个入口都通过 submit 执行。任务串行下载，每首之间优先处理等待中的命令。回调只发送事件，避免在回调中同步调用 submit。
- Windows 账号初次从用户数据目录的 `config/credential.json` 只读载入。新登录、刷新和退出用当前 Windows 用户的 DPAPI 写入 `config/desktop.dpapi`。退出后保留加密的空状态，防止再次导入旧账号。
- 实际收藏中存在有标题但没有 MID 的记录。保留原始顺序与总数，这些记录返回 `mid: ""` 和 `qualities: []`，按列表位置区分，不可勾选，全选时跳过。其他歌曲按非空 MID 去重。下载请求含空 MID 时整批拒绝。
- 分页失败时重发原游标。下载提交响应丢失时重用原 requestId。任务已经失败时用新 requestId 仅提交失败歌曲，原批次保留结果。
- 仓库根目录运行 `python -m unittest desktop.test_service` 和 `cargo test --manifest-path desktop/core/Cargo.toml`。真实账号测试需设置 `MUSICDOWN_PYTHON` 为项目解释器绝对路径，再运行 `cargo test --manifest-path desktop/core/Cargo.toml --test live -- --ignored --nocapture`。设置 `MUSICDOWN_TEST_DOWNLOAD=1` 会下载首尾可选歌曲并自动清理独立临时目录。另设 `MUSICDOWN_VERIFY_AUDIO=1` 使用 PATH 中的 ffmpeg 和 ffprobe 验证解码与元数据。

## 后续验收

- 使用固定数据覆盖 0、100、201 首、跨页重复、总数缺失、途中失败重试及换号。验证全选覆盖末页，取消全选后迟到响应不恢复选择，空选任务增量为零。
- 在真实 Windows 桌面客户端登录本人账号，与 QQ 音乐核对收藏总数、首尾页及真实封面。验证加载不下载，跨页选两首后仅产生对应两项，复核进度、实际音质、可解码音频及元数据。回归搜索、专辑、歌单、每日推荐和登录失效。
- 每次实测使用独立临时目录，记录脱敏结果，核实目录归属后删除本次音频、封面和残片。不得发布或上传凭据。界面相关检查由指定负责人执行。
