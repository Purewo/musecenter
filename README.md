# MuseCenter · 净界

> 让音乐不再是商品，而是情感和回忆交织的星河。

MuseCenter 是一个面向**个人 / 家庭影音中心**的音乐播放系统。  
她不追逐推荐流量，不打造爆款歌单——她只想做一个安静的地方，  
让每一个爱音乐的人在这里找到自己的"净界"。

---

## 项目气质

每一个细节都不是装饰，是写给听众的小心意：

- **风中信笺**模式播放时，一封信会从空中飘落、对齐、被拆开，信纸缓缓飘出；暂停时，信纸会按照真实动作分两步——先对齐、再放回信封。这套动画背后是一个完整的状态机：`intro → sealed → opening → extracted → closing`。
- **信封颜色**根据封面图自动选配：从封面取一像素，转换 HSL，根据色相和明度决定该送出"晴空蓝"、"紫藤夜"还是"玫瑰粉"。
- **弥散星空**模式下每隔 12 秒会有一颗流星斜斜划过整个屏幕。可遇不可求。
- **炫胶唱片**模式启动时，唱片用 `cubic-bezier(0.18, 0.89, 0.32, 1.28)` 从套子里"咯噔"一声滑出来——和现实中抽出一张黑胶完全一样的回弹感。
- **歌词跟随**默认自动滚动，但用户手动滚动时会暂停 3 秒；3 秒不动作，歌词温柔地回到当前行——"如果你需要我，我就回来"。
- **没有歌词的纯音乐**不会显示 "No lyrics available."，而是 **"纯音乐，请欣赏"**。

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

### 歌单与互动
- 个人歌单 / 收藏 / 最近播放
- 上传与上传历史（成功 / 失败 / 错误信息）
- 元数据编辑、封面替换、歌词上传
- 右键菜单：立即播放 / 下一首播放 / 添加到 / 伴奏模式（待实现）/ 下载 / 分享 / 修改元数据 / 歌曲信息

### 桌面 / 移动双形态
- 桌面：玻璃态浅色库视图 + 深紫沉浸播放页
- 移动：独立的 `mobile/*` 组件群，导航栏 / 主页 / 库 / 搜索 / 播放器全部重做，不是简单 responsive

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

---

## 目录结构

```text
musecenter/
├── source_code/           # Flask 后端
│   ├── app/
│   │   ├── api/           # 蓝图：library / lyrics / player / playlist / storage / user / admin / auth
│   │   ├── models/        # SQLAlchemy 模型
│   │   ├── services/      # 业务层：storage_engine / webdav_client / health_monitor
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
├── openapi/               # OpenAPI 接口契约（按版本归档）
├── docs/                  # 项目进度 · 踩坑记录
└── image/                 # 项目截图
```

---

## 快速启动

### 后端

```bash
cd source_code
python -m venv venv
source venv/bin/activate     # Windows: venv\Scripts\activate
pip install -r requirements.txt

# 创建本地配置（复制示例并填写真实凭据）
# config_local.py 已被 .gitignore 排除，不会被提交
cp config_local.example.py config_local.py

# 数据库迁移
flask --app run.py db upgrade

python run.py
# → http://127.0.0.1:5003
```

### 前端

```bash
cd frontend
npm install
npm run dev
# → http://127.0.0.1:5173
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
