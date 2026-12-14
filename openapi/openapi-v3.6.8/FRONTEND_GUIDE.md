# Frontend Integration Guide - v3.6.8

## ⚠️ 当前阶段边界说明（请前端严格遵守）
- 当前阶段**不要开发后台 UI 页面**（包括监控后台可视化页面）。
- ` /ops/* ` 仅作为**最小排障数据面**，用于前端联调与问题定位。
- 在当前 base URL 已为 `.../api` 的情况下，前端应请求 `/ops/*`（最终完整 URL 仍为 `.../api/ops/*`）。
- 后续若进入后台建设阶段，会单独给出新的版本目标与UI范围。

## 1) 本版本说明
- 版本：v3.6.8
- 目标：与当前后端主干保持一致的接口契约
- 本版重点：补齐元数据编辑的**输入校验**与**字段权限分级**口径，避免前端误传导致 400/403。

## 2) 关键接口
- 播放流：`GET /player/stream?id={songId}&mode=redirect|proxy`
- 预览流：`GET /storage/preview/stream?token={token}&mode=redirect|proxy`
- 搜索：`GET /search?q={keyword}`

## 3) 接入注意事项
1. 所有业务响应统一结构：`{ code, message, data }`
2. `/player/stream` 可能返回 302（redirect 模式），前端需允许跟随跳转
3. 需要强制后端代理时使用 `mode=proxy`
4. 分页参数统一 `page`、`pageSize`
5. `Song.id` 作为字符串处理

## 4) 本地与公网验收
- 本地：`http://localhost:5003`
- 公网（Lucky）：`https://pw.pioneer.fan:83`

## 5) 兼容策略
- 如发现字段变更，以同版本 OpenAPI json 为准
- 新版本发布时，不覆盖旧版本，按版本目录并存

## 6) OpenAPI 分发接口
- `/api/openapi/versions`
- `/api/openapi/json/latest`
- `/api/openapi/json/{version_id}`
- `/api/openapi/doc/latest`
- `/api/openapi/doc/{version_id}`
- 新增项目总览文档接口：`/api/openapi/project/latest`、`/api/openapi/project/{version_id}`

## 7) 契约注意事项（v3.6.8）
- Auth 接口 `/auth/login`、`/auth/logout` 当前为 pending，前端不要接入生产调用。
- `/search` 与 `/search/` 当前均兼容；建议前端统一使用无尾斜杠 `/search`。
- 版本发布门禁：每次变更必须同时提供 OpenAPI JSON + FRONTEND_GUIDE + PROJECT_BRIEF。

## 8) 可观测数据面接口（v3.6.8）
- `GET /api/ops/health/summary`：服务运行摘要（启动时间、uptime、扫描态、存储连接概览）
- `GET /api/ops/library/summary`：媒体库质量摘要（总量、缺失封面/歌手/专辑、按源分布）
- `GET /api/ops/storage/summary`：存储源类型与状态矩阵
- `GET /ops/errors/recent`：查看最近错误事件（时间/路径/方法/状态/简要消息）

说明：本项目仅提供监控数据接口，不提供后台 UI 页面。

## 9) 元数据编辑接口（v3.6.8）
- `PATCH /library/songs/{id}/metadata`
- `POST /library/songs/metadata/batch`
- `GET /library/songs/{id}/metadata/audits?limit=20`
- `POST /library/songs/{id}/metadata/rollback/{auditId}`

请求约束：
- 当前仅支持 `mode=db_only`（只更新数据库，不回写源文件标签）。
- 变更请求建议带 `X-Actor`，用于记录操作人。
- 如需修改受限字段，请带 `X-Role`。

### 字段权限矩阵
- 普通用户（默认 `X-Role: user`）：
  - 允许：`title` `artist` `album` `genre`
  - 禁止：`year` `trackNumber`
- 管理员（`X-Role: admin|maintainer`）：
  - 允许：`title` `artist` `album` `genre` `year` `trackNumber`

### 字段校验规则
- `title`：`string | null`，自动 trim，最大长度 256
- `artist`：`string | null`，自动 trim，最大长度 256
- `album`：`string | null`，自动 trim，最大长度 256
- `genre`：`string | null`，自动 trim，最大长度 64
- `year`：`string | integer | null`，最终必须是 4 位数字（如 `2024`）
- `trackNumber`：`integer | null`，取值范围 `0~999`，`null` 按 `0` 处理
- 未声明字段：直接拒绝

### 错误口径
- `400`：请求格式错误、字段类型错误、超长、未知字段、非法 year/trackNumber
- `403`：尝试编辑当前角色无权限字段

## 10) 前端实现建议
- 元数据编辑表单应按角色动态禁用字段：
  - 普通用户隐藏或禁用 `year`、`trackNumber`
  - 管理员显示全部字段
- 提交前做本地预校验，减少不必要的 400
- 如果前端没有明确角色信息，默认按普通用户处理，避免误放开受限字段
