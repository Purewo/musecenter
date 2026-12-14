# Frontend Integration Guide - v3.6.9

## 1) 本版本说明
- 版本：v3.6.9
- 本版重点：新增单曲手动封面上传/删除能力，并正式引入 `coverSource` 返回字段。

## 2) 封面治理新增能力
### 2.1 单曲封面接口
- `POST /library/songs/{id}/cover`
  - 上传或替换单曲手动封面
  - 请求类型：`multipart/form-data`
  - 字段：`cover`（jpg/png）
- `DELETE /library/songs/{id}/cover`
  - 删除单曲手动封面
  - 删除后自动回退到自动来源（当前优先 embedded，无则 none）

### 2.2 返回字段增强
歌曲详情返回中新增：
- `coverSource`
  - 可能值：`manual | embedded | folder | remote | none`

说明：
- 当前阶段已实现 `manual` / `embedded` / `none`
- `folder` 为后续目录封面探测预留
- `remote` 为后续在线封面获取预留

## 3) 封面来源优先级
前端显示逻辑应理解为：
1. `manual`
2. `embedded`
3. `folder`
4. `remote`
5. `none`

## 4) 缓存目录治理
后端已将封面缓存能力重构为按“来源 + 实体”分层存储，当前主要使用：
- `cache/covers/manual/songs/`
- `cache/covers/embedded/songs/`

后续将继续扩展：
- `cache/covers/folder/songs/`
- `cache/covers/remote/songs/`
- album / artist / playlist 级目录

## 5) 前端接入建议
- 歌曲详情页可新增：
  - 上传封面
  - 删除手动封面
- 如 `coverSource=manual`，可在 UI 上提示“已手动覆盖”
- 如封面删除成功，应立即刷新歌曲详情，避免继续使用旧缓存视图

## 6) 文件上传约束
- 当前只接受：`jpg` / `jpeg` / `png`
- 非图片文件应在前端提交前拦截

## 7) 播放接口联调说明（补充）
- 当前播放接口仍沿用既有契约，无新增/删改路径：
  - `GET /player/stream?id={songId}`
  - `GET /player/stream?id={songId}&mode=proxy`
  - `GET /player/stream?id={songId}&mode=redirect`
- 后端当前实测结论：
  - `/api/player/stream` 已能返回 `206 Partial Content`
  - 上游 WebDAV 音频文件可正常读取
  - 当前问题更偏向“前端播放器接入验证 / 开发服务流式行为观察”，而不是接口契约缺失

### 建议前端联调方式
1. 先直接把 `<audio src="/api/player/stream?id={songId}&mode=proxy" controls>` 跑通，确认浏览器原生播放是否可用。
2. 如前端播放器对流式代理更敏感，可优先试 `mode=redirect`。
3. 重点观察浏览器 Network：
   - 是否收到 `206`
   - `Content-Type` 是否为音频类型
   - 是否存在浏览器侧中断/播放器解码报错
4. 当前阶段若播放异常，请优先记录：
   - 具体 songId
   - 使用的 mode（proxy / redirect）
   - 浏览器报错
   - Network 请求状态码与响应头

## 8) 兼容与后续规划
- 当前阶段仍不做在线封面抓取
- 下一阶段将推进：
  1. `folder cover` 自动探测
  2. 更完整的封面来源回退逻辑
  3. 未来 album / artist / playlist 级封面治理
