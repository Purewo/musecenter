# MuseCenter · 净界 — 原生 Android 客户端

> 告别网页套壳，以 **Kotlin + Jetpack Compose + Media3 (ExoPlayer)** 全面重构的原生安卓音乐播放器。

## 核心亮点

- **「净界」双极美学**：晨光净界（浅色通透玻璃 + 柔和光晕）与深夜净界（深邃星河暗色），支持跟随系统自由切换。
- **全部 8 种播放舞台模式**（修复旧版手机端只能显示方形封面的问题）：
  - 方形封面（实时频谱）/ 歌手写真（声波）/ 炫音律动（双色霓虹脉冲与环形频谱）/ 弥散星空（3D 行星、轨道卫星、50 颗闪烁星辰与每 12 秒流星）/ AI 画报 / **风中信笺**（5 态拆信状态机 + 封面 HSL 自动取色信封）/ 光晕封面 / **炫胶唱片**（就绪门控的物理封套回弹抽碟动效）。
- **原生 Media3 音频引擎**：
  - 自定义 `FftAudioProcessor` 直接从 PCM 音频流提取 60 频段 FFT 频谱与 64 点波形（无 CORS 限制、无需录音权限）。
  - 512 MB LRU 磁盘流式缓存 + 后台 `MediaSessionService` 锁屏/通知栏控制 + 拔耳机自动暂停。
  - 原生支持 `redirect`（302 云盘直链加速，异常自动回退 `proxy` 中转）与 `proxy`（服务端中转）一键切换。
  - 原生离线曲库下载管理器，验证落盘后支持完全离线播放。
- **歌词与睡眠定时**：
  - 38% 黄金视区聚焦、手动滑动 3 秒自动恢复跟随、0.25s 预判高亮、点击任意行跳转、`纯音乐，请欣赏` 温柔空态。
  - 睡眠定时支持 15/30/45/60 分钟、自定义 1–180 分钟及「播完当前曲目」，到期前最后 5 秒音量柔和渐弱暂停。

## 构建与安装

需要 JDK 17+ 与 Android SDK (compileSdk 36)。

```bash
cd android
./gradlew assembleDebug
# Windows:
.\gradlew.bat assembleDebug
```

编译产物位于 `android/app/build/outputs/apk/debug/app-debug.apk`。
首次打开输入你的 MuseCenter 后端地址（支持 LAN HTTP / HTTPS，点击右侧按钮可实时测速 `/api/health`），即可登录或以访客模式浏览曲库。
