# MuseCenter · 净界

> 让音乐不再是商品，而是情感和回忆交织的星河。

MuseCenter 是一个面向**个人 / 家庭影音中心**的音乐播放系统。  
她不追逐推荐流量，不打造爆款歌单——她只想做一个安静的地方，  
让每一个爱音乐的人在这里找到自己的"净界"。

---

## 项目气质

每一个细节都不是装饰，是写给听众的小心意：

- **风中信笺**模式播放时，桌面端一封信会从空中飘落、对齐、被拆开；原生安卓端专门编排了柔和的 Z 轴景深动效——暂停时封面缓缓向远处轻退、信封温柔包合封口，播放时缓缓拆封绽放。这套动画背后是一个完整的状态机：`intro → sealed → opening → extracted → closing`。
- **信封颜色**根据封面图自动选配：从封面取一像素，转换 HSL，根据色相和明度决定该送出"晴空蓝"、"紫藤夜"还是"玫瑰粉"。
- **弥散星空**模式下每隔 12 秒会有一颗流星斜斜划过整个屏幕。可遇不可求。
- **炫胶唱片**模式启动时，唱片用 `cubic-bezier(0.18, 0.89, 0.32, 1.28)` 从套子里"咯噔"一声滑出来——和现实中抽出一张黑胶完全一样的回弹感。
- **歌词跟随**默认自动滚动，但用户手动滚动时会暂停 3 秒；3 秒不动作，歌词温柔地回到当前行——"如果你需要我，我就回来"。
- **没有歌词的纯音乐**不会显示 "No lyrics available."，而是 **"纯音乐，请欣赏"**；只有真正自动匹配失败时，才会温柔提示点击搜索歌词，从右侧滑出带海报的匹配侧栏实时预览，确认后轻点歌名旁的**白色空心小云朵**即可永久保存并点亮为**实心翠绿云朵**。

---

## 功能概览

### 播放体验
- 8 种播放页背景模式：方形封面 / 歌手写真 / 炫音律动 / 弥散星空 / AI 画报 / 风中信笺 / 光晕封面 / 炫胶唱片
- 实时音频可视化（频谱 / 圆环 / 波形）
- 沉浸式全屏模式（适配 TV）
- 歌词点击跳转、源标识（用户上传 / 自动获取）
- HQ / SQ 音质标识，FLAC 支持

### 曲库与存储
- 多源云盘接入：本地 / WebDAV / SMB（统一 `StorageEngine` 抽象）
- WebDAV 客户端实现 **Happy Eyeballs (RFC 8305)**：IPv4/IPv6 并发尝试，250ms 间隔，避免 IPv6 仅 DNS 配置时的 ~15s 阻塞
- **302 直链捕获**（`allow_redirects=False`）：上游 Alist / OpenList 返回的直链可被前端直接消费，后端不做反向代理转发
- DNS 解析结果缓存 5 分钟
- 按字节范围 Range 流式传输

### 歌单、搜索与互动
- 个人歌单 / 收藏 / 最近播放
- **统一搜索 + 酷狗直链与选源转存**：输入实时下拉提示，本地曲库秒出并在后台无缝追加酷狗结果；酷狗在线曲目独立走直链播放（不受中转设置影响），支持从 `⋯` 菜单直接选源转存到云盘（下载 → 写入内嵌标签与高清封面 → 上传入库 + 同步歌词）
- **智能元数据刮削**：支持单曲预览刮削与按存储源/目录批量刮削（`db_only` + 审计日志回滚）
- **酷狗优先歌词与云朵保存**：默认优先匹配酷狗官方完整时间轴歌词，未命中自动回退原有聚合源；支持右侧歌词搜索侧栏实时预览与一键点亮小绿云永久保存
- 上传与上传历史（成功 / 失败 / 错误信息）
- 元数据编辑、封面替换、歌词上传

### 全端多形态（桌面 Web / 原生安卓手机、横屏与平板）
- **桌面 Web**：玻璃态浅色库视图 + 深紫沉浸播放页
- **原生安卓 (`android/`)**：一套 APK 自动适配**手机竖屏 / 手机横屏 / 折叠屏 / 平板大屏**（平板展开侧栏 + 桌面宽幅播放条 + 居中胶囊双栏剧院播放页），完整设计详见 [ANDROID_AND_KUGOU_DESIGN.md](docs/ANDROID_AND_KUGOU_DESIGN.md)

---

## 技术栈

### 后端 (`source_code/`)
| 类目 | 选型 |
| --- | --- |
| 语言 / 框架 | Python 3.x · Flask |
| ORM / 迁移 | SQLAlchemy · Alembic |
| 鉴权 | JWT (HS256) |
| 网络层 | requests + 自定义 urllib3 适配器（Happy Eyeballs） |
| 元数据解析 | mutagen (FLAC/MP3/M4A/OGG) |
| 测试 | pytest |
| API 契约 | OpenAPI 3.x，每次接口变更新建版本目录 |

### 前端 (`frontend/`)
| 类目 | 选型 |
| --- | --- |
| 语言 / 框架 | TypeScript · React 19 |
| 构建 | Vite 6 |
| 样式 | Tailwind（utility class 直写）|
| 动画 | framer-motion + CSS keyframes |
| 图标 | lucide-react |

### 原生安卓 (`android/`)
| 类目 | 选型 |
| --- | --- |
| 语言 / UI | Kotlin 2.1 · Jetpack Compose (Material 3) |
| 播放引擎 | AndroidX Media3 ExoPlayer + MediaSessionService |
| 网络 / 图片 | OkHttp 4 · Coil 3 · DataStore |
| 适配形态 | 手机竖屏 / 手机横屏 / 折叠屏 / 平板（三档自适应） |

---

## 目录结构

```text
musecenter/
├── source_code/           # Flask 后端
│   ├── app/
│   │   ├── api/           # 蓝图：library / lyrics / player / playlist / storage / kugou / scraper / user / admin / auth
│   │   ├── models/        # SQLAlchemy 模型（含转存任务、刮削状态、元数据审计）
│   │   ├── services/      # 业务层：storage_engine / webdav_client / kugou_client / metadata_scraper / lyrics_service
│   │   └── utils/         # cache / common / crypto / auth / jwt
│   ├── migrations/        # Alembic 迁移脚本
│   ├── tests/             # pytest 套件
│   ├── config.py
│   └── run.py
│
├── frontend/              # React + Vite 前端
│   ├── App.tsx
│   ├── components/
│   │   ├── NowPlaying.tsx              # 播放页主组件
│   │   ├── NowPlayingBackgrounds.tsx   # 8 种背景模式 + 信件状态机
│   │   ├── visualizers/                # 实时频谱 / 圆环 / 波形
│   │   ├── cloud/                      # 云盘浏览
│   │   ├── mobile/                     # 移动端独立组件
│   │   └── common/
│   ├── hooks/             # useLibrary / usePlayer / useFavorites ...
│   ├── contexts/          # PlayerContext / ToastContext
│   └── utils/             # apiClient / audioPlayer / generativeArt
│
├── android/               # 原生安卓客户端（手机 / 横屏 / 平板合一）
│   └── app/src/main/java/com/musecenter/android/
│       ├── data/          # 模型、OkHttp API 客户端、离线下载、状态仓库
│       ├── player/        # Media3 播放控制器、前台媒体服务
│       └── ui/            # 自适应布局、侧栏/宽幅播放条、剧院播放页、8 大视觉舞台
│
├── openapi/               # OpenAPI 接口契约（按版本归档）
└── docs/                  # 架构、接口与原生客户端设计文档（含 ANDROID_AND_KUGOU_DESIGN.md）
```

---

## 快速启动

### 后端

```bash
cd source_code
python -m venv venv
source venv/bin/activate     # Windows: venv\Scripts\activate
pip install -r requirements.txt

# 可选的本地覆盖文件 config_local.py 已加入 .gitignore。

# 数据库迁移
flask --app run.py db upgrade

python run.py
# → http://127.0.0.1:5003
```

持久部署应通过环境变量 `SECRET_KEY` 提供固定随机密钥。跨域前端通过 `MUSECENTER_CORS_ORIGINS` 配置。

### 前端

```bash
cd frontend
npm install
npm run dev
# → http://127.0.0.1:5173
```

### 原生安卓端

```bash
cd android
./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

---

## 关于"净界"

净界，是项目里唯一一个出厂内置的歌单名。  
也是这个项目的精神底色——

> 这不仅仅是一个网站，  
> 更是很多人梦开始的地方，  
> 是很多人心灵的归宿，  
> 也是像我一样的人冥想的净界。

如果你也在找这样一个地方，欢迎她进入你的桌面、你的耳机、你的某个深夜。

---

## License

本项目代码用于个人爱好与学习交流。  
音乐文件本身的版权归原作者与发行方所有，请通过合法渠道获取。
