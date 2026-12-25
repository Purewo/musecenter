# MuseCenter 原生安卓（手机 / 平板 / 横屏）与酷狗融合设计文档

> 这份文档记录了 MuseCenter 4.x 原生 Android 客户端（Kotlin + Jetpack Compose + Media3）以及后端酷狗融合、元数据刮削与歌词系统的设计哲学、交互规范与技术实现，供后续维护者与协作者参考。

---

## 一、设计气质与交互原则

MuseCenter 的每一个交互都在追求**克制、通透、有温度**：

1. **一套 APK，全形态原生自适应**
   - 不做生硬的网页套壳，也不把桌面页面直接塞进小屏，而是通过 [`AdaptiveLayout.kt`](../android/app/src/main/java/com/musecenter/android/ui/theme/AdaptiveLayout.kt) 将窗口细分为 4 档：
     - `PHONE_PORTRAIT`（宽 `< 600dp`）：单手友好的底部悬浮果冻 Dock + 迷你黑胶播放岛 + 糖果黏土竖版登录页。
     - `PHONE_LANDSCAPE`（宽 `≥ 560dp` 且高 `< 520dp`）：针对低矮横屏特调——左侧超窄图标 `NavigationRail` 释放全部纵向高度，底部紧凑宽幅播放条，播放页采用左舞台自动缩放 + 右紧凑歌词与控台双栏。
     - `TABLET_MEDIUM`（宽 `600..839dp` 且高 `≥ 520dp`）：折叠屏展开 / 竖屏平板，左侧紧凑 Rail + 桌面级可拖拽底部播放条 + 剧院双栏播放页。
     - `TABLET_EXPANDED`（宽 `≥ 840dp` 且高 `≥ 520dp`）：大屏平板横屏，左侧磨砂展开侧栏（品牌头、主导航、喜欢/最近/离线快捷入口 + 用户真实歌单列表）+ 桌面级宽幅底部播放条 + 多列自适应网格（3–5 列）。
   - `MainActivity` 声明 `configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden"` 与 `resizeableActivity="true"`，横竖屏切换、折叠屏开合与分屏调整时零黑屏、零状态丢失。

2. **大屏布局的克制美学**
   - **搜索入口统一归位右上角**：平板展开侧边栏只保留清爽导航与歌单，不堆砌搜索框；首页右上角头像旁、曲库页右上角 `+` 旁统一采用圆形磨砂搜索按钮，与手机端视觉语言一脉相承。
   - **列表页通透全宽**：平板端进入歌单、专辑、收藏或存储源列表时，不采用占宽度的三栏夹心大卡片，而是采用「顶部紧凑横向横幅（封面 + 标题 + 播放全部 + 筛选/排序/更多）+ 下方全宽舒展歌曲列表」。
   - **登录页青春黏土卡片**：保留网页版的青春粉蓝渐变氛围与倾斜果冻音符徽章，去掉冗余的服务器配置入口（默认直连配置后端），在宽屏下自动舒展为左右双栏卡片。

3. **沉浸播放页与剧院模式**
   - **8 种净界视觉舞台**（[`PlaybackModes.kt`](../android/app/src/main/java/com/musecenter/android/ui/player/PlaybackModes.kt)）：
     - 炫胶唱片：去掉杂乱的放射频谱线，采用柔和半透明封面染黑胶质感与干净的中心画芯。
     - 光晕封面：纯粹柔和的磨砂银瓷光晕圆盘，无遮挡黑洞。
     - 风中信笺（移动端重塑）：针对移动端屏幕专门编排的柔和 Z 轴景深动效——暂停时封面缓缓向远处轻退，尺寸契合时信封温柔包合封口；恢复播放时缓缓拆封绽放（约 2.6–2.8 秒轻柔节奏）。
     - 所有舞台内置 `BoxWithConstraints` 智能等比缩放，大平板舒展放大、手机横屏绝不裁切。
   - **立体 3D 玻璃控台**：播放/暂停采用穹顶高光玻璃球体按钮，辅以精细发光珍珠进度条与带阻尼回弹的磨砂圆形副按钮。
   - **平板 / 横屏剧院顶栏与控台构图**（[`NowPlayingSheet.kt`](../android/app/src/main/java/com/musecenter/android/ui/player/NowPlayingSheet.kt)）：
     - 左侧：收起按钮 `⌄`。
     - 正中央（绝对居中 `Alignment.Center`）：`播放 | 歌词` 磨砂切换胶囊（无数字角标，视觉纯粹）。
     - 右上角：风格统一的纯图标圆钮三件套——`✨`（切换播放样式）、`🌙`（睡眠定时）、`⋯`（歌曲更多操作与歌词编辑）。
     - **歌名旁「云盘归属」小云朵图标**：已在云盘曲库的歌曲显示**实心蓝色云朵**；酷狗在线直链歌曲显示**白色空心云朵**，轻点直接弹出选源转存到云盘弹窗。
     - **网页同款浮窗播放队列**：点击下一曲右侧的队列图标，从右下角滑出半透明黑曜石圆角磨砂浮窗（复刻 Web `PlaybackQueue.tsx`：标题 + 共 N 首 + 时长/大小切换 + 清空 + 播放模式切换与展开式队列内搜索 + 封面缩略图与活跃频谱条）。
     - 歌词区去除来源水印与多余悬浮按钮，当前高亮行精准对齐视觉中心（约 42%–45% 视口高度，与左侧唱片重心齐平）。

4. **优雅的歌词对比匹配与乐观保存/删除闭环**
   - **严格区分「纯音乐」与「匹配失败」**（[`LyricsView.kt`](../android/app/src/main/java/com/musecenter/android/ui/player/LyricsView.kt)）：
     - 若后端返回明确标注为纯音乐的歌词（如 `纯音乐，请欣赏`、`没有填词`、`Instrumental` 且行数 ≤ 3），视为正常匹配结果，安静展示「纯音乐，请欣赏」，不报错。
     - 仅在真正未搜到歌词或接口失败时，展示「暂未自动匹配到歌词」并弹出醒目的 **「点击搜索歌词」** 按钮。
   - **零遮挡对比式右侧歌词搜索侧栏**：
     - 点击顶部居中胶囊的 **「歌词」**（或匹配失败时的「点击搜索歌词」），平板/横屏下左侧视觉舞台与中间滚动歌词平滑左移让位，右侧紧贴边缘展开紧凑搜索侧栏，**绝不遮挡正在滚动的歌词**，方便用户边看实时歌词边逐条对比版本。
     - 候选列表清晰展示 **专辑海报 + 歌名 + 歌手/专辑 + 时长**；点击曲目即按精准 `hash + duration` 拉取并实时滚动预览。
   - **每条候选右侧「乐观云朵」保存/删除切换**：
     - 每条歌词搜索结果右侧配有一枚小云朵图标：点击白色空心云朵**前端先行立即点亮为实心翠绿云朵**并后台提交永久保存，成功后轻提示；再次点击实心绿云**立即切回空心白云**并后台删除已保存歌词（若请求异常自动回滚状态并提示）。

---

## 二、统一搜索、酷狗直链与选源转存

### 1. 统一搜索体验（[`SearchScreen.kt`](../android/app/src/main/java/com/musecenter/android/ui/screens/SearchScreen.kt)）
- 取消割裂的「本地 / 在线」切换栏：
  - 输入关键词时，搜索框下方实时弹出柔和圆角联想卡片（首行支持一键「搜索『关键词』」，下方列出曲库歌手与曲目联想）。
  - 提交搜索后，**本地曲库结果秒出**，同时后台静默并发请求酷狗在线搜索并无缝追加在下方，复用完全统一的 `SongListRow` 视觉样式。
- 点击酷狗在线曲目的 `⋯` 菜单，弹出与本地歌曲一致的操作面板，增加 **「转存到云盘」** 按钮。

### 2. 直链播放与中转隔离（[`PlayerController.kt`](../android/app/src/main/java/com/musecenter/android/player/PlayerController.kt)）
- 播放设置中的「中转播放模式」**只管自有曲库数据**。
- 来自酷狗的在线歌曲（`song.isKugouOnline == true`）无论中转开关是否开启，始终通过 `GET /api/kugou/preview` 获取酷狗 CDN 直链直接播放，不经服务器流量中转，同时自动调用 `/api/lyrics/search` 同步滚动歌词。
- 音质解析遵循严格降级链：
  ```text
  viper_clear（蝰蛇超清） → high（Hi-Res） → flac（无损） → 320（HQ） → 128（标准）
  ```
  **显式排除 `viper_tape`（蝰蛇母带）**，并校验时长防误选 30 秒试听片段。

### 3. 选源转存管道（[`kugou_transfer_service.py`](../source_code/app/services/kugou_transfer_service.py)）
- 转存不强制单独建转存目录，与普通上传共用同一套「选择目标可写存储源 + 目录（默认 `/` 根目录）」交互模型。
- 服务端异步执行完整流水线：
  1. 解析最高可用音质并下载音频流（支持备用 CDN 自动切换）。
  2. 拉取专辑详情与高清封面（800px），通过 [`audio_tagger.py`](../source_code/app/services/audio_tagger.py)（`mutagen`）将歌名、歌手、专辑、年份、流派与高清封面写入音频内嵌标签。
  3. 清洗目标路径（自动剥离 `webdav://` 等虚拟协议头与重复 `root_path`）后，复用 `_process_one_upload()` 上传至所选 WebDAV / 本地存储源（WebDAV `PUT` 内置瞬时 `SSLError / ConnectionError` 新连接重试）。
  4. 自动入库 `MediaFile` 并抓取保存 LRC 歌词；客户端可在「云盘 → 传输与本机离线」实时查看进度。

---

## 三、后端智能元数据刮削与酷狗优先歌词

### 1. 智能元数据刮削（[`metadata_scraper.py`](../source_code/app/services/metadata_scraper.py)、[`scraper.py`](../source_code/app/api/scraper.py)）
- **单曲刮削**（`POST /api/library/songs/<id>/scrape`）：支持 `dryRun` 预览匹配结果与置信度打分（双向兼容 `"歌手 - 歌名"` 与 `"歌名 - 歌手"` 文件名），确认后以 `db_only` 模式落库并写入 `MetadataEditAudit` 审计记录，保护手动上传封面。
- **目录 / 存储源批量刮削**（`GET /api/library/scrape/directories`、`POST /api/library/actions/scrape`、`GET /api/library/scrape/status`、`POST /api/library/actions/scrape/stop`）：目录列表自动归一化为存储源相对路径，后台任务状态持久化至 SQLite `ScrapeState`，兼容 Gunicorn 多 Worker。
- **前端实时无感刷新**：安卓端通过 `MuseRepository.songUpdated` 与 `playlistTrackRemoved` `SharedFlow` 广播变更，刮削或修改元数据后所有已打开列表与当前播放器即时刷新，无需退出重进。

### 2. 酷狗优先 + 原聚合源兜底歌词（[`lyrics_service.py`](../source_code/app/services/lyrics_service.py)、[`kugou_client.py`](../source_code/app/services/kugou_client.py)）
歌词查找按以下严格优先级执行：
1. **手动 / 已云端保存歌词（`Manual`）**：直接读取本地歌词缓存，原样保留。
2. **酷狗歌词（`KuGou`，默认在线主源）**：通过 `KuGouMusicApi` `/search/lyric`（传 `keywords` + `duration` + `man=yes`）优选官方完整时长版本，避免匹配到 30 秒铃声版；无时长时先快速解析酷狗原曲时长再拉词。
3. **原有聚合源回退（`Aggregated`）**：酷狗未命中或上游不可用时，无缝回退 `syncedlyrics`（`NetEase / Musixmatch / LRCLIB`）。

---

## 四、安卓端模块结构与本地构建

```text
android/app/src/main/java/com/musecenter/android/
├── MainActivity.kt                      # 自适应顶层壳（侧栏 / Rail / 底部 Dock / 全局弹窗与播放页）
├── data/
│   ├── model/Models.kt                  # 曲库、酷狗在线曲目、转存任务、刮削结果与 LRC 解析模型
│   ├── network/MuseApiClient.kt         # OkHttp 统一客户端（含酷狗搜索/直链/转存/刮削/精准歌词）
│   ├── preferences/AppPreferences.kt    # DataStore 本地偏好（默认服务器、主题、中转模式、播放模式）
│   └── repository/MuseRepository.kt     # 状态仓与 songUpdated / playlistTrackRemoved 实时事件总线
├── player/
│   ├── PlayerController.kt              # Media3 ExoPlayer 控制、酷狗直链分流、实时歌词预览与睡眠定时
│   └── MusePlaybackService.kt           # 前台 MediaSessionService 与系统通知栏控台
└── ui/
    ├── theme/
    │   ├── Theme.kt                     # 净界日间 / 暗夜视觉主题与渐变
    │   └── AdaptiveLayout.kt            # 4 档屏幕自适应分类器与 CompositionLocal
    ├── components/
    │   ├── CommonComponents.kt          # 手机悬浮 Dock、迷你黑胶岛、统一 SongListRow、糖果气泡 Toast
    │   ├── AdaptiveChrome.kt            # 平板展开侧栏、紧凑 NavigationRail、桌面级宽幅播放条
    │   └── SongSheets.kt                # 统一操作菜单、单曲刮削预览弹窗、选源转存弹窗
    ├── player/
    │   ├── NowPlayingSheet.kt           # 竖屏 / 剧院双栏播放页、小云朵保存图标、右侧歌词匹配侧栏
    │   ├── PlaybackModes.kt             # 8 种视觉舞台 + 智能尺寸缩放 + 移动端慢节奏风中信笺
    │   └── LyricsView.kt                # 极简同步歌词、纯音乐/未命中分流、点击跳转
    └── screens/                         # Auth / Home / Library / CollectionDetail / Search / Cloud / Profile / Settings
```

### 构建命令（JDK 21 + Android SDK 36）

```bash
cd android
./gradlew assembleDebug
# 输出产物：android/app/build/outputs/apk/debug/app-debug.apk
```
