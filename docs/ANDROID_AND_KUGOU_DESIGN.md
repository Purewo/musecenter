# MuseCenter 原生安卓（手机 / 平板 / 横屏）与外部源融合设计文档

> 这份文档系统记录了 MuseCenter 4.x 原生 Android 客户端（Kotlin + Jetpack Compose + Media3）、Web 竖屏分享页重构、以及后端「可插拔外部源（酷狗音乐）、双轨伴奏、歌曲评论、元数据刮削与歌词系统」的设计哲学、交互规范与技术实现，供后续维护者与协作者参考。

---

## 一、设计气质与交互原则

MuseCenter 的每一个交互都在追求**克制、通透、有温度**：

1. **一套 APK，全形态原生自适应**
   - 不做生硬的网页套壳，也不把桌面页面直接塞进小屏，而是通过 [`AdaptiveLayout.kt`](../android/app/src/main/java/com/musecenter/android/ui/theme/AdaptiveLayout.kt) 将窗口细分为 4 档：
     - `PHONE_PORTRAIT`（宽 `< 600dp`）：单手友好的底部悬浮果冻 Dock + 迷你黑胶播放岛 + 糖果黏土竖版登录页。
     - `PHONE_LANDSCAPE`（宽 `≥ 560dp` 且高 `< 520dp`）：针对低矮横屏特调——左侧超窄图标 `NavigationRail` 释放全部纵向高度，底部紧凑宽幅播放条，播放页采用左舞台自动缩放 + 右紧凑歌词与控台双栏。
     - `TABLET_PORTRAIT` / `TABLET_MEDIUM`（宽 `600..839dp` 且高 `≥ 520dp`）：平板竖屏专门走竖屏流式构图（而非强行横向挤压），大尺寸视觉舞台 + 动态多行歌词预览（按视口高度自适应 3 / 5 / 7 行）+ 宽度优雅约束的控台。
     - `TABLET_EXPANDED`（宽 `≥ 840dp` 且高 `≥ 520dp`）：大屏平板横屏，左侧磨砂展开侧栏（品牌头、主导航、喜欢/最近/离线快捷入口 + 用户真实歌单列表）+ 桌面级宽幅底部播放条 + 多列自适应网格（3–5 列）。
   - `MainActivity` 声明 `configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden"` 与 `resizeableActivity="true"`，横竖屏切换、折叠屏开合与分屏调整时零黑屏、零状态丢失。
   - **自动递增覆盖安装**：[`android/app/build.gradle.kts`](../android/app/build.gradle.kts) 按构建分钟自动生成递增 `versionCode` 与带时间戳的 `versionName`，每次导出 APK 均可直接覆盖安装，无需先卸载。

2. **极简克制的播放页顶栏与手势交互**（[`NowPlayingSheet.kt`](../android/app/src/main/java/com/musecenter/android/ui/player/NowPlayingSheet.kt)）
   - **极简顶栏**：
     - 去掉竖屏主唱片页与横屏影院模式左上角的向下收起箭头 `∨`（用户可下拉舞台或系统返回收起；竖屏仅在进入全屏歌词 / 搜歌词子视图时显示 `←` 逐层返回）。
     - 去掉顶部舞台特效胶囊右侧的小箭头 `⌄`，只保留清爽的 `✨ 炫胶唱片`（或其他当前特效名）。
     - 去掉右上角 `⋯` 菜单按钮外层的圆形底色，只留干干净净的三点图标。
     - **睡眠定时 `🌙` 移入 `⋯` 歌曲菜单**：平时完全隐身，仅在倒计时运行中时于顶栏左上角亮起紧凑的蓝色倒计时胶囊（支持点击修改或关闭）。
   - **分层逐级返回**：`播放队列 → 搜歌词面板 → 竖屏全屏歌词（先回到唱片页）→ 收起播放页回到上一页面`。
   - **舞台双向滑动切特效**：在视觉舞台上左右轻滑即可带阻尼跟手、触感反馈与 1.5 秒指示胶囊自然切换全部 **9 种视觉模式**；向下轻拉即可收起播放页。
   - **竖屏歌名右侧「黄金三键」**：`💬 评论`（后台预取并显示实时数量角标，如 `20w` / `999+`） + `🎤 伴奏`（柔和天蓝呼吸光晕） + `❤️ 喜欢`。
   - **横屏剧院顶栏**：正中央绝对居中 `播放 | 歌词` 切换胶囊，右上角排布 `💬 评论`、`🎤 伴奏`、`✨ 视觉特效` 与无外圈 `⋯`。
   - **歌名旁「云盘归属」云朵图标**：已在云盘曲库显示**实心蓝色云朵**；酷狗在线曲目显示**白色空心云朵**，轻点直接弹出选源转存到云盘。
   - **网页同款浮窗播放队列**：点击下一曲右侧队列图标滑出半透明黑曜石圆角浮窗（复刻 Web `PlaybackQueue.tsx`：共 N 首 + 时长/大小切换 + 清空 + 播放模式切换 + 队列内搜索 + 封面频谱条）。

3. **9 种净界播放舞台特效**（[`PlaybackModes.kt`](../android/app/src/main/java/com/musecenter/android/ui/player/PlaybackModes.kt)、[`GenerativeArt.kt`](../android/app/src/main/java/com/musecenter/android/ui/components/GenerativeArt.kt)）
   - **方形封面 / 歌手写真 / 炫音律动 / 弥散星空 / AI 画报 / 风中信笺 / 光晕封面 / 炫胶唱片 / 流彩彩胶（新增）**：
     - **流彩彩胶（`COLOR_VINYL`）**：从当前封面 10×10 采样提取 4 阶色板（通透基底 / 高饱和流彩 / 深色泼墨 / 边缘高光），按歌曲 ID 确定性生成独一无二的放射状泼墨与水彩晕染半透彩胶压片，叠加蚀刻微胶纹、不随碟片旋转的固定影棚扫光高光与真实中心轴孔。
     - **风中信笺（移动端重塑）**：柔和 Z 轴景深拆/封信动效（约 2.6–2.8 秒轻柔节奏），自动提取封面 HSL 匹配晴空蓝 / 紫藤夜 / 玫瑰粉信封。
     - **炫胶唱片**：去除放射频谱线，采用柔和封面染半透黑胶质感与实体封套回弹抽碟。
     - **光晕封面**：纯粹柔和的磨砂银瓷光晕圆盘，无遮挡黑洞。

4. **「多维陈列」：列表 ↔ 3D 封面流 ↔ 立体磁带墙**（[`MultiDimGallery.kt`](../android/app/src/main/java/com/musecenter/android/ui/components/MultiDimGallery.kt)）
   - 在 **我喜欢的音乐 / 所有歌单 / 专辑 / 歌手 / 最近播放 / 全部单曲** 均提供三态视图切换胶囊：
     - **经典列表**：标准高效单曲行。
     - **3D 立体封面流**：随居中封面实时联动全屏氛围柔光，上下专辑 3D 透视退后，居中唱片弹出悬浮播放/律动徽章。
     - **立体磁带墙**：未选中曲目以 3D 倾斜半透彩壳磁带脊叠放；采用高阻尼柔和滑动（`frictionMultiplier = 2.8f`）与 `130ms` 滑动驻停保护，快速划过稳稳叠滑不乱跳；每跨过一盘磁带触发细腻清脆的 `CLOCK_TICK` 机械「咯噔」微震；停下后以 `740ms` 复古缓动缓缓平铺展开成整盘半透亚克力磁带（含四角金属螺丝、封面染色壳体、上贴纸标签、透明带窗与**播放时真实转动的双齿轮卷轴**），界面纯粹无底部多余按钮，轻点磁带即刻开播。

5. **优雅的歌词匹配与乐观云端保存**（[`LyricsView.kt`](../android/app/src/main/java/com/musecenter/android/ui/player/LyricsView.kt)）
   - 严格区分「纯音乐（安静显示 `纯音乐，请欣赏`）」与「自动匹配失败（弹出 `点击搜索歌词`）」。
   - **零遮挡对比式搜歌词**：平板/横屏从右侧滑出紧贴边缘的搜索侧栏并同步左移歌词；手机竖屏采用**下半屏搜歌词 + 上半屏完整保留实时居中滚动歌词**，随时对照校对。
   - **乐观云朵保存/删除**：每条候选右侧配有云朵图标，点击空心白云立即点亮翠绿实心云并异步保存至云端，持久化已保存版本 hash（重搜不会误显示空心云），再次点击绿云立即删除云端歌词。

6. **日/夜主题切换仪式感、个人资料与全协议云盘**
   - **个人中心**（[`ProfileScreen.kt`](../android/app/src/main/java/com/musecenter/android/ui/screens/ProfileScreen.kt)、[`user.py`](../source_code/app/api/user.py)）：隐藏登录账号名，支持自定义昵称与系统相册裁剪上传头像（`PUT /api/user/profile`、`POST /api/user/avatar`、`GET /api/user/avatars/<filename>`）；分享链接自动带上昵称（`xxx分享：《歌名》- 歌手`）；精简多余说明文案，主题切换配全屏 1.55 秒「日出 / 星蚀 / 晨光棱镜」过渡特效（[`ThemeTransitionOverlay.kt`](../android/app/src/main/java/com/musecenter/android/ui/components/ThemeTransitionOverlay.kt)）。
   - **歌单管理与编辑元数据**：歌单支持长按或手柄拖拽实时排序并持久化后端；歌单 `⋯` 卡片升级为网页同款磨砂操作面板；原「刮削元数据 + 修改元数据」统一收敛为单一 **「编辑元数据」** 弹窗（内置智能刮削预览与一键填入）。
   - **全协议云盘添加**（[`CloudScreen.kt`](../android/app/src/main/java/com/musecenter/android/ui/screens/CloudScreen.kt)）：完整支持后端全部 5 种存储协议——**WebDAV / SMB / SFTP / FTP / 本地目录**，内置远程目录浏览与 SMB 共享发现。
   - **Web 竖屏分享页重构**（[`PublicShareView.tsx`](../frontend/components/share/PublicShareView.tsx)、[`PublicShareMobile.css`](../frontend/components/mobile/PublicShareMobile.css)）：保留桌面横屏不变，移动端竖屏全面焕新为深色模糊封面氛围 + 固定 `SleeveVinyl` 唱片 + 居中淡入淡出同步歌词 + 3D 蓝色穹顶播放键 + `xxx 分享` 顶栏胶囊（纯分享，不含搜索/歌单/转存）。

---

## 二、伴奏 / K 歌模式与系统级播放体验

### 1. 三级伴奏引擎（[`kugou_client.py`](../source_code/app/services/kugou_client.py)、[`MusePlaybackService.kt`](../android/app/src/main/java/com/musecenter/android/player/MusePlaybackService.kt)）
通过 `GET /api/kugou/accompany` 按优先级智能解析：
1. **酷狗 VIP 双轨原声/伴奏 MKV（`dual_mkv`）**：利用酷狗 `quality=acappella` 返回的 Matroska 容器（Track 0 = 192k 立体声纯伴奏，Track 1 = 192k 立体声纯人声），服务端与客户端零转码直解。
2. **官方伴奏 MP3（`accompany_only`）**：通过 `/audio/accompany/matching` 匹配官方伴奏。
3. **本地实时 DSP 伴唱引擎（`dsp_only`）**：无外部源或未匹配到伴奏时，无缝回退本地 3 频段 Mid/Side `VocalSuppressAudioProcessor`。

### 2. 零卡顿双轨同步与丝滑切歌
- **同进程双 ExoPlayer + PLL 微调锁相**：将人声副播放器直接托管在 `MusePlaybackService` 同一 Looper 线程内，副轨走独立直连 HTTP 数据源避免 `SimpleCache` 文件锁竞争；双轨同步 `STATE_READY` 后同时起播，运行时通过 ±2.5% 播放速率微调（PLL）平滑纠偏而非硬 `seekTo`，彻底消除人声卡顿。
- **人声比例记忆 & 静谧呼吸蓝光**：支持 `0%–100%` 连续调节人声比例及「纯伴奏 / 轻伴唱 / 半原唱 / 原唱 / 纯清唱」快捷档位，比例持久化于 DataStore，切歌自动沿用；播放页一键轻点斜向麦克风即可开启，开启态呈现柔和天蓝呼吸光晕（零刺眼红）；长按或在开启态轻点可打开控制面板并支持「换伴奏」关键词搜索。
- **系统通知栏上一曲/下一曲 & 提前预缓冲**：通过 `ForwardingPlayer` 向 Android 顶部媒体通知栏、锁屏与蓝牙耳机完整暴露 `上一曲` 与 `下一曲` 指令；在曲目剩余 `T-18s` 时后台预缓冲下一曲音频与伴奏流（`AudioCacheHolder.prewarmUrl`）并配合柔和淡入淡出，切歌丝滑无黑场。

---

## 三、酷狗歌曲评论与楼层回复

- **后端接口**（[`kugou.py`](../source_code/app/api/kugou.py)、[`kugou_client.py`](../source_code/app/services/kugou_client.py)）：
  - `GET /api/kugou/comments`：支持 `hot`（热评 `/comment/music/main`）、`topliked`（最赞 `/comment/rank/topliked`）、`newest`（最新 `/comment/rank/newest`），自动按歌名/歌手反查 `mixsongid + hash`，强制携带 `code=fc4be23b4e972707f36b8a828a93ba8a`。
  - `GET /api/kugou/comments/replies`：对接 `/comment/floor`（传入评论的 `special_child_id` 与 `tid`），自动剥离冗余的 `//@楼主` 引用尾巴，将楼中楼互相回复解析为清爽的 `replyToUser` + `replyToContent`。
  - **图片协议兼容**：`_safe_kugou_image_url` 对 `*.bssdl.kugou.com` 二级子域名保留 `http://`（规避酷狗 `*.kugou.com` 通配符证书不覆盖二级子域导致的 OkHttp 证书校验失败），其余图片域名升级为 `https://`。
- **安卓端体验与 120fps 零卡顿优化**（[`NowPlayingSheet.kt`](../android/app/src/main/java/com/musecenter/android/ui/player/NowPlayingSheet.kt)）：
  - 全面接入 `LocalMuseColors`（日间通透亮白卡片 / 夜间深海暗色）。
  - 点击评论卡片下方 `N 条回复 >` 在同一弹窗内丝滑滑入楼层回复视图（顶置原评论 + 楼层回复列表 + 加载更多，点 `←` 返回不丢滚动位置），评论配图支持点击全屏缩放。
  - 性能保障：`SongCommentItem / SongCommentsPage` 标注 `@Immutable`、`MuseApiClient` 标注 `@Stable`，彻底隔离播放进度 tick 引发的无效重组；头像与配图缩略图采用 `AsyncImage` + 显式尺寸降采样（`96×96` / `228×228`），避免 `SubcomposeAsyncImage` 与嵌套 `LazyRow` 掉帧。

---

## 四、可插拔「外部源」解耦架构

MuseCenter 核心与第三方音乐接口（如 `KuGouMusicApi`）保持**纯 HTTP 旁路插件式解耦**，不耦合源码、不共享数据库：

- **持久化配置表**：[`ExternalSourceConfig`](../source_code/app/models/external_source.py)（`external_source_configs` 表），按 `provider`（如 `kugou`）存储 `enabled` 和 `base_url`。可选会话文件由服务端进程配置。
- **管理接口**（[`external_sources.py`](../source_code/app/api/external_sources.py)）：
  - `GET /api/external-sources`：查询当前授权账号可用的外部源。仅授权账号具备管理员角色时可见绑定地址及探测状态。
  - `POST /api/external-sources/<provider>/test`（授权管理员）：测试获准回环地址的连通性、延迟和服务端 Cookie 文件状态。
  - `PUT /api/external-sources/<provider>`（授权管理员）：保存核准的回环地址并启用酷狗。指定 `?probe=0` 可仅保存绑定，此时响应中的 `online` 为 `false`，表示本次未探测。
  - `DELETE /api/external-sources/<provider>`（授权管理员）：解绑酷狗。
- **未绑定零延迟短路**：当外部源未绑定或被解绑时，`kugou_client.is_kugou_enabled()` 直接返回 `False`——在线搜歌返回空、歌词直接走原有聚合源、伴奏直接走本地实时 DSP、评论静默返回空，**0ms 短路不等待网络超时**。
- **安卓端入口**：在 **设置 → 外部源**（[`SettingsScreen.kt`](../android/app/src/main/java/com/musecenter/android/ui/screens/SettingsScreen.kt)）中直接查看酷狗在线状态，管理员点击「绑定 / 管理」填写服务地址、测试连接即可一键完成绑定或解绑。

---

## 五、统一搜索、酷狗直链与选源转存

1. **统一搜索**（[`SearchScreen.kt`](../android/app/src/main/java/com/musecenter/android/ui/screens/SearchScreen.kt)）：输入实时联想下拉提示，提交后本地曲库秒出并在后台无缝追加酷狗结果，统一 `SongListRow` 样式。
2. **直链播放与中转隔离**（[`PlayerController.kt`](../android/app/src/main/java/com/musecenter/android/player/PlayerController.kt)）：中转模式只管自有曲库；酷狗在线曲目通过 `GET /api/kugou/preview` 获取 MuseCenter 媒体引用，通过 `GET /api/kugou/media/{token}` 携带本人 Bearer 读取，音质降级链为 `viper_clear → high → flac → 320 → 128`（严格排除 `viper_tape`）。
3. **选源转存与元数据刮削**（[`kugou_transfer_service.py`](../source_code/app/services/kugou_transfer_service.py)、[`metadata_scraper.py`](../source_code/app/services/metadata_scraper.py)）：支持下载 → `mutagen` 写标签与 800px 封面 → 上传至所选可写存储源 → 自动入库并同步歌词；单曲与目录批量刮削结果通过 `MuseRepository.songUpdated` 实时广播刷新前端。

---

## 六、安卓端模块结构与本地构建

```text
android/app/src/main/java/com/musecenter/android/
├── MainActivity.kt                      # 自适应顶层壳（侧栏 / Rail / 底部 Dock / 主题过渡 / 全局弹窗与播放页）
├── data/
│   ├── model/Models.kt                  # 曲库、9 种背景模式、酷狗在线曲目、转存任务、刮削结果与 LRC 模型
│   ├── network/MuseApiClient.kt         # @Stable OkHttp 客户端（曲库/评论/回复/伴奏/外部源/刮削/转存/资料）
│   ├── preferences/AppPreferences.kt    # DataStore 偏好（默认服务器、主题、中转、伴奏人声比例、已存歌词 hash）
│   └── repository/MuseRepository.kt     # 状态仓与 songUpdated / playlistTrackRemoved 实时事件总线
├── player/
│   ├── PlayerController.kt              # Media3 控台、酷狗直链分流、伴奏控制、T-18s 预缓冲与睡眠定时
│   ├── MusePlaybackService.kt           # 前台 MediaSessionService、ForwardingPlayer 上下曲、同进程双轨 PLL 同步
│   ├── AudioCacheHolder.kt              # 512 MB ExoPlayer 缓存与后台预热（prewarmUrl）
│   └── VocalSuppressAudioProcessor.kt   # 本地 3 频段 Mid/Side 实时伴唱 DSP 兜底
└── ui/
    ├── theme/
    │   ├── Theme.kt                     # 净界日间 / 暗夜视觉主题与渐变
    │   └── AdaptiveLayout.kt            # 4 档屏幕自适应分类器与 CompositionLocal
    ├── components/
    │   ├── CommonComponents.kt          # 手机悬浮 Dock、迷你黑胶岛、统一 SongListRow、糖果气泡 Toast
    │   ├── AdaptiveChrome.kt            # 平板展开侧栏、紧凑 NavigationRail、桌面级宽幅播放条
    │   ├── GenerativeArt.kt             # 封面加载、HSL 信封取色、4 阶流彩彩胶取色板
    │   ├── MultiDimGallery.kt           # 多维陈列（3D 立体封面流 + 复古高阻尼立体磁带墙 + 机械微震反馈）
    │   ├── ThemeTransitionOverlay.kt    # 1.55s 日出 / 星蚀 / 晨光棱镜全屏主题切换特效
    │   └── SongSheets.kt                # 统一菜单（含睡眠定时/伴奏）、统一编辑元数据弹窗、选源转存弹窗
    ├── player/
    │   ├── NowPlayingSheet.kt           # 极简顶栏、9 态舞台、评论/楼层回复弹窗、伴奏面板、零遮挡搜歌词
    │   ├── PlaybackModes.kt             # 9 种视觉舞台（含流彩彩胶）+ 双向滑切特效 + 慢节奏风中信笺
    │   └── LyricsView.kt                # 极简同步歌词、自适应多行预览、纯音乐/未命中分流、点击跳转
    └── screens/                         # Auth / Home / Library / CollectionDetail / Search / Cloud / Profile / Settings
```

### 构建命令（JDK 21 + Android SDK 36）

```bash
cd android
./gradlew assembleDebug
# Windows:
.\gradlew.bat assembleDebug
# 输出产物：android/app/build/outputs/apk/debug/app-debug.apk
```


### 组织集成环境的外部源配置

服务端通过 `KUGOU_API_BASE_URL` 指定一个回环源，例如 `http://127.0.0.1:13500`。
显式端口限在 1024–65535。配置使用 `localhost` 时固定连接 IPv4，使用 `[::1]` 时固定连接 IPv6。
输入 `localhost` 会映射到当前核准的地址族。协议和端口必须匹配服务端配置。
`KUGOU_OWNER_USER_ID` 填写本人 MuseCenter 用户 ID。绑定、测试、解绑、刮削和转存还要求该账号具有管理员角色。
用至少 32 字节的独立随机值配置 `KUGOU_SIGNING_SECRET`。仅在未设置该变量时兼容原有的密钥选择，并仍要求至少 32 字节。显式配置为空或过短会禁用媒体。
原登录继续使用现有的 `JWT_SECRET_KEY` 或 `SECRET_KEY`。本人状态和授权管理员绑定不依赖媒体密钥。
授权管理员保存绑定后，业务请求才会访问酷狗。可选的 `KUGOU_COOKIES_FILE` 仅供核准的本机业务请求使用。
媒体回源由 `KUGOU_MEDIA_ORIGINS` 指定，以逗号分隔填写精确 HTTPS CDN origin。留空时关闭媒体回源。
媒体引用有效期一小时，每个请求仍会检查 Bearer、绑定和媒体回源配置。
`KUGOU_ALLOW_TRANSFER=1` 启用转存能力，`KUGOU_DEFAULT_TARGET_PATH` 默认为 `/`。预览隔离模式忽略这些酷狗环境配置。
相关测试使用模拟响应及合成素材。配置指定的本人账号可调用酷狗读取接口，且须具备管理员角色才可管理外部源和转存记录。公开分享沿用分享令牌。
