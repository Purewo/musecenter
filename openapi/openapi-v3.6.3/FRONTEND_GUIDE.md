# Frontend Integration Guide - v3.6.3

## 1) 本版本说明
- 版本：v3.6.3
- 目标：与当前后端主干保持一致的接口契约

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
- 公网（Lucky）：`https://music.example.com`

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

## 7) 契约注意事项（v3.6.3）
- Auth 接口 `/auth/login`、`/auth/logout` 当前为 pending，前端不要接入生产调用。
- `/search` 与 `/search/` 当前均兼容；建议前端统一使用无尾斜杠 `/search`。
- 版本发布门禁：每次变更必须同时提供 OpenAPI JSON + FRONTEND_GUIDE + PROJECT_BRIEF。
