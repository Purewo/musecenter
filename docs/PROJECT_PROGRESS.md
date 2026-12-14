# PROJECT_PROGRESS.md

> 用于记录“做了什么、现在到哪一步、下一步做什么”。
> 每次有效开发都要追加一条，不覆盖历史。

---

## 2026-03-05

### 本次目标
- 项目结构重整后完成接管前阅读与理解。

### 已完成
- 确认项目结构拆分：
  - `source_code/`（代码）
  - `openapi/`（文档）
- 读取核心代码与接口定义，建立架构认知。
- 建立正式维护文档基线：
  - `README.md`
  - `docs/PROJECT_PROGRESS.md`
  - `docs/DEV_PITFALLS.md`

### 当前状态
- 进入“正式项目维护模式”。
- 已补充部署与验收约定：本地 `5003` + Lucky 公网 `https://pw.pioneer.fan:83`。
- 下一步优先产出《接口契约差异清单（代码 vs OpenAPI）》。

### 下一步计划
1. 梳理代码路由与 OpenAPI 路由的一致性（路径/参数/返回结构）。
2. 输出差异清单并分级：P0/P1/P2。
3. 按优先级执行修复，并同步新版本 OpenAPI 文件。

### 风险/阻塞
- 暂无阻塞。

---

## 2026-03-05（启动与基础联通验收）

### 本次目标
- 启动后端并验证基础接口（本地 + 公网）可用性。

### 已完成
- 后端已启动并监听 `0.0.0.0:5003`。
- 本地验收通过：
  - `GET /api/health`
  - `GET /api/storage/sources`
  - `GET /api/library/status`
  - `GET /api/home/stats`
  - `GET /api/search/hot`
- 公网验收通过（Lucky）：
  - `GET https://pw.pioneer.fan:83/api/health`
  - `GET https://pw.pioneer.fan:83/api/home/stats`

### 当前状态
- 服务运行正常，基础 API 可用。
- 可进入下一步：接口契约差异清单与逐项修正。

### 下一步计划
1. 输出《代码 vs OpenAPI 差异清单》。
2. 按 P0/P1/P2 分级修正并同步新 OpenAPI 版本文件。

---

## 2026-03-05（契约一致性初检）

### 本次目标
- 检查代码路由与 OpenAPI v3.6.0 是否严格一致。

### 检测结果
- 归一化后（考虑 `/api` 前缀与路径参数名差异）总体一致性较高。
- 明确不一致项：
  1. OpenAPI 有但代码无：`POST /auth/login`、`POST /auth/logout`
  2. OpenAPI 为 `/search`，代码声明为 `/search/`（当前 `strict_slashes=False`，实际可兼容）
  3. 代码额外接口：`PUT /playlists/{id}/tracks/reorder`（当前返回“Not fully implemented”）

### 当前状态
- 核心已实现接口与文档基本对齐。
- 需要处理 Auth 占位接口与文档口径统一问题。

### 下一步计划
1. 输出正式《差异清单》并分级（P0/P1/P2）。
2. 确认处理策略：补实现 Auth 或在 OpenAPI 标注 pending/移除。
3. 生成下一版 OpenAPI 文件并同步变更日志。

---

## 2026-03-05（OpenAPI 分发接口落地）

### 本次目标
- 开放统一接口，供前端快速获取最新 OpenAPI 与对应接入文档。

### 已完成
- 新增后端接口（前缀 `/api/openapi`）：
  - `GET /api/openapi/json/latest`
  - `GET /api/openapi/json/{version_id}`
  - `GET /api/openapi/doc/latest`
  - `GET /api/openapi/doc/{version_id}`
  - `GET /api/openapi/versions`
- 新增文档：`openapi/openapi-v3.6.0/FRONTEND_GUIDE.md`
- 已联通验证：`json/latest`、`doc/latest`、`versions` 返回正常。

### 当前状态
- OpenAPI 与前端接入文档可按版本分发。
- 后续每次接口改动需同步产出：
  1) 新版本 OpenAPI JSON
  2) 同版本 `FRONTEND_GUIDE.md`

### 下一步计划
1. 把上述接口补入下一版 OpenAPI 文件（版本递增）。
2. 完成“差异清单”并形成正式修订计划。

---

## 2026-03-05（OpenAPI v3.6.1 发布）

### 本次目标
- 将 `/api/openapi/*` 分发接口纳入新版本 OpenAPI，并补齐同版本前端接入文档。

### 已完成
- 新建版本目录：`openapi/openapi-v3.6.1/`
- 新建文档：
  - `openapi-v3.6.1.json`
  - `FRONTEND_GUIDE.md`
- 新增接口定义：
  - `/openapi/versions`
  - `/openapi/json/latest`
  - `/openapi/json/{versionId}`
  - `/openapi/doc/latest`
  - `/openapi/doc/{versionId}`
- 联通验证通过：`/api/openapi/json/latest` 已返回 `3.6.1`

### 当前状态
- OpenAPI 分发能力已形成版本化闭环（JSON + 前端指南）。

---

## 2026-03-05（OpenAPI v3.6.2 发布）

### 本次目标
- 增加“项目架构/目标/进度规划”文档分发接口，便于前端快速对齐项目认知。

### 已完成
- 新增后端接口：
  - `GET /api/openapi/project/latest`
  - `GET /api/openapi/project/{version_id}`
- 新建版本：`openapi-v3.6.2`
  - `openapi/openapi-v3.6.2/openapi-v3.6.2.json`
  - `openapi/openapi-v3.6.2/FRONTEND_GUIDE.md`
  - `openapi/openapi-v3.6.2/PROJECT_BRIEF.md`
- 联通验证通过：`/api/openapi/project/latest` 可返回 Markdown。

### 当前状态
- 前端可通过 API 直接获取：
  1) OpenAPI JSON
  2) Frontend 接入指南
  3) 项目总览（架构/目标/进度/规划）

---

## 2026-03-05（契约差异清单落地）

### 本次目标
- 直接执行第二步：产出“代码 vs OpenAPI”正式差异清单（P0/P1/P2）。

### 已完成
- 新增文档：`docs/CONTRACT_DIFF_CHECKLIST.md`
- 清单内容包含：
  - Auth 策略性未实现（P0）
  - `/search` 与 `/search/` 规范差异（P1）
  - 版本三件套发布门禁建议（P1）
  - tracks/reorder 占位接口策略（P2）

### 当前状态
- 差异已收敛为可执行任务列表，可直接进入逐项修订阶段。

---

## 2026-03-05（OpenAPI v3.6.3 发布｜治理收敛）

### 本次目标
- 按差异清单推进治理项：Auth pending 标注、搜索路径兼容说明、发布门禁文档化。

### 已完成
- 新建版本：`openapi-v3.6.3`
  - `openapi/openapi-v3.6.3/openapi-v3.6.3.json`
  - `openapi/openapi-v3.6.3/FRONTEND_GUIDE.md`
  - `openapi/openapi-v3.6.3/PROJECT_BRIEF.md`
- `POST /auth/login`、`POST /auth/logout` 已在 OpenAPI 显式标记 `x-status: 1-pending`
- 增加 `/search` 与 `/search/` 兼容口径说明
- 明确发布门禁：JSON + FRONTEND_GUIDE + PROJECT_BRIEF

### 验证结果
- `/api/openapi/json/latest` 当前版本：`3.6.3`
- pending 标注已生效
- latest 文档已更新为 v3.6.3

### 当前状态
- 契约治理项已落地，进入下一阶段（可观测数据面设计与接口草案）。

---

## 2026-03-05（OpenAPI v3.6.4 发布｜可观测数据面）

### 本次目标
- 推进可观测能力：先提供后端监控数据 API（不做 UI）。

### 已完成
- 新增后端接口（`/api/ops`）：
  - `GET /api/ops/health/summary`
  - `GET /api/ops/library/summary`
  - `GET /api/ops/storage/summary`
- 新建版本：`openapi-v3.6.4`（三件套齐全）
  - `openapi/openapi-v3.6.4/openapi-v3.6.4.json`
  - `openapi/openapi-v3.6.4/FRONTEND_GUIDE.md`
  - `openapi/openapi-v3.6.4/PROJECT_BRIEF.md`

### 验证结果
- 新增 `/api/ops/*` 接口本地返回正常。
- `/api/openapi/json/latest` 当前版本：`3.6.4`。
- `/api/openapi/versions` 已显示 v3.6.4 且三件套齐全。

### 当前状态
- 可观测数据面第一阶段已落地，可供前端后台页直接接入。

---

## 2026-03-05（OpenAPI v3.6.5 发布｜排障能力增强）

### 本次目标
- 在可观测数据面基础上，补齐最小错误聚合能力，提升联调排障效率。

### 已完成
- 新增后端接口：`GET /api/ops/errors/recent`
- 请求计数与错误计数已接入 `/api/ops/health/summary`
- 发布 `openapi-v3.6.5` 三件套：
  - `openapi/openapi-v3.6.5/openapi-v3.6.5.json`
  - `openapi/openapi-v3.6.5/FRONTEND_GUIDE.md`
  - `openapi/openapi-v3.6.5/PROJECT_BRIEF.md`

### 验证结果
- `/api/ops/errors/recent` 可正常返回。
- `/api/openapi/json/latest` 当前版本：`3.6.5`。

### 当前状态
- 可观测最小清单（health/library/storage/errors）已形成闭环。

---

## 2026-03-05（OpenAPI v3.6.6 发布｜元数据编辑能力）

### 本次目标
- 推进 M2 核心能力：打通用户可编辑元数据接口（先 db_only）。

### 已完成
- 新增后端接口：
  - `PATCH /api/library/songs/{id}/metadata`
  - `POST /api/library/songs/metadata/batch`
- 当前支持模式：`mode=db_only`（仅更新数据库，不回写源文件）
- 可编辑字段：`title` `artist` `album` `year` `genre` `trackNumber`
- 发布 `openapi-v3.6.6` 三件套：
  - `openapi/openapi-v3.6.6/openapi-v3.6.6.json`
  - `openapi/openapi-v3.6.6/FRONTEND_GUIDE.md`
  - `openapi/openapi-v3.6.6/PROJECT_BRIEF.md`

### 验证结果
- 单曲 PATCH 与批量 POST 本地验证通过。
- `/api/openapi/json/latest` 当前版本：`3.6.6`。

### 当前状态
- 元数据人工修正能力已可用，进入下一步（审计与回滚策略）。

---

## 2026-03-05（OpenAPI v3.6.7 发布｜元数据审计与回滚）

### 本次目标
- 为元数据编辑补齐治理能力：可追溯（审计）+ 可撤销（回滚）。

### 已完成
- 新增模型：`metadata_edit_audit`（记录 songId/mode/actor/changes/createdAt）
- 新增后端接口：
  - `GET /api/library/songs/{id}/metadata/audits`
  - `POST /api/library/songs/{id}/metadata/rollback/{auditId}`
- 元数据编辑接口响应新增 `auditId`
- 支持 `X-Actor` 记录操作人（默认 `default-user`）
- 发布 `openapi-v3.6.7` 三件套：
  - `openapi/openapi-v3.6.7/openapi-v3.6.7.json`
  - `openapi/openapi-v3.6.7/FRONTEND_GUIDE.md`
  - `openapi/openapi-v3.6.7/PROJECT_BRIEF.md`

### 验证结果
- 单曲编辑 -> 审计查询 -> 回滚链路本地验证通过。
- `/api/openapi/json/latest` 当前版本：`3.6.7`。

### 当前状态
- 元数据编辑能力从“可改”升级为“可改 + 可追溯 + 可回滚”。

### 今日收尾
- 今日开发到此结束，当前稳定基线版本：`v3.6.7`。
- 明日续做方向：元数据编辑输入校验与字段权限分级策略。

### 决策记录（与你确认）
- `PUT /playlists/{id}/tracks/reorder`（歌单内歌曲重排）当前阶段**暂不实现/不验收**。
- 原因：前端尚未提供歌曲拖拽排序入口，当前投入产出比低。
- 策略：保留为后续需求项，待前端启用后再实现并回归测试。
- 产品总方针确认：本项目按“**对标 Emby 的音乐中心**”推进，避免偏向娱乐网站/推荐平台路线。
- 可观测性策略升级：目标不是简单日志，而是后续建设**后台监控页面（实时运行态）**。

---

## 2026-03-06（元数据输入校验与字段权限分级）

### 本次目标
- 继续推进元数据编辑治理能力：补齐输入校验与最小权限分级。

### 已完成
- 为元数据编辑接口补充字段级输入校验：
  - 未知字段拒绝写入
  - `title/artist/album` 支持 `string|null`，自动 `trim`
  - `genre` 支持 `string|null`，并限制长度
  - `year` 仅允许 `4` 位数字或 `null`
  - `trackNumber` 仅允许 `0~999` 的整数
- 为元数据编辑接口补充最小权限分级：
  - 普通用户：允许编辑 `title/artist/album/genre`
  - 管理员（`X-Role: admin|maintainer`）：额外允许编辑 `year/trackNumber`
- 批量编辑接口同步复用上述校验与权限逻辑。
- 新增测试文件：`source_code/tests/test_metadata_editing.py`

### 验证结果
- 已使用 `unittest` 跑通 6 条用例，全部通过：
  - 普通用户可编辑基础字段
  - 普通用户禁止编辑受限字段
  - 管理员可编辑 `year/trackNumber`
  - 非法 `year` 拒绝
  - 非法 `trackNumber` 拒绝
  - 未知字段拒绝

### 当前状态
- 元数据编辑能力已从“可改 + 可追溯 + 可回滚”进一步升级为“**可改 + 可追溯 + 可回滚 + 可校验 + 有最小权限边界**”。
- 下一步应同步发布新的 OpenAPI 版本与接入文档，明确 `X-Role` 约定及字段权限矩阵。

### 风险/说明
- 当前权限模型为轻量约定，基于请求头 `X-Role` 判定，适合作为现阶段过渡方案。
- 若后续接入真实鉴权体系，建议将字段权限绑定到用户身份/令牌声明，而不是仅依赖请求头。

---

## 2026-03-06（OpenAPI v3.6.8 发布｜元数据治理文档同步）

### 本次目标
- 将“元数据输入校验 + 字段权限分级”同步到版本化 OpenAPI 三件套，保证前后端契约一致。

### 已完成
- 新建版本目录：`openapi/openapi-v3.6.8/`
- 发布三件套：
  - `openapi/openapi-v3.6.8/openapi-v3.6.8.json`
  - `openapi/openapi-v3.6.8/FRONTEND_GUIDE.md`
  - `openapi/openapi-v3.6.8/PROJECT_BRIEF.md`
- OpenAPI 已补充：
  - 元数据 patch 字段校验规则
  - `additionalProperties: false`（拒绝未知字段）
  - `X-Actor` / `X-Role` 请求头说明
  - `400` / `403` 错误口径
- Frontend Guide 已补充：
  - 字段权限矩阵
  - 字段校验规则
  - 前端表单/禁用态建议
- Project Brief 已补充：
  - 元数据治理增强现状
  - 后续权限体系演进建议

### 当前状态
- 当前稳定文档基线已提升至：`v3.6.8`。
- 后端实现与版本化契约文档已重新对齐。

### 下一步建议
1. 将 `/api/openapi/json/latest` 指向的新版本更新为 `v3.6.8`（若当前分发逻辑仍依赖旧文件索引，需要同步处理）。
2. 启动本地服务，对元数据编辑接口做一轮真实 HTTP 验收。
3. 如需继续推进，可下一步开始设计“真实鉴权接入前的角色来源收敛方案”。

---

## 2026-03-06（封面治理方案确认）

### 本次目标
- 明确“音乐封面能力”后续迭代方向，并把关键产品/技术决策沉淀为项目文档，避免后续遗忘。

### 已确认决策
- 当前“仅依赖音频内嵌封面”的方案不够，需要升级为**多来源封面治理体系**。
- 封面来源优先级确认如下：
  1. `manual_upload`
  2. `embedded`
  3. `folder`
  4. `remote_matched`
  5. `none`
- **在线封面获取后续再做**，当前阶段不优先。
- 当前阶段优先推进：
  1. 手动上传封面
  2. 封面来源字段治理
  3. 封面缓存目录分类治理
  4. 文件夹封面探测能力
- 已确认：当前所有封面缓存都堆在同一目录**不合理**，需要重构为按来源/实体分层目录。

### 本次产出
- 新增方案文档：`docs/COVER_ART_STRATEGY.md`
- 文档已明确：
  - 数据字段建议：`cover_source`、`manual_cover_id`
  - 缓存目录分类建议
  - 单曲手动封面上传/删除接口建议
  - folder cover 探测策略
  - 分阶段实施路线（v3.6.9 / v3.7.0 / 后续）

### 当前状态
- 封面治理方向已形成正式设计基线。
- 后续开发可直接以 `docs/COVER_ART_STRATEGY.md` 为依据推进实现，避免再次从零讨论。

### 下一步建议
1. 进入 `v3.6.9`：先落地**单曲手动上传封面 + 封面来源字段 + 缓存目录分类**。
2. 再进入 `v3.7.0`：补 folder cover 探测与回填逻辑。

---

## 2026-03-06（OpenAPI v3.6.9 发布｜封面治理第一阶段）

### 本次目标
- 落地封面治理第一阶段：单曲手动封面上传/删除、封面来源字段、缓存目录分类。

### 已完成
- 数据模型新增字段：
  - `manual_cover_id`
  - `cover_source`
- 自动迁移补充：
  - 启动时自动为 `media_file` 补列（SQLite）
- 封面缓存层重构：
  - 从“单目录”升级为按来源/实体分层目录
  - 当前已落地：
    - `manual/songs`
    - `embedded/songs`
- 单曲封面接口新增：
  - `POST /api/library/songs/{id}/cover`
  - `DELETE /api/library/songs/{id}/cover`
- 歌曲详情返回增强：
  - 新增 `coverSource`
  - 手动封面优先于自动来源封面
- 扫描时 embedded 封面已写入 `embedded/songs`，并同步 `cover_source=embedded`
- 新增测试文件：
  - `source_code/tests/test_song_cover_api.py`

### 验证结果
- 已本地跑通 9 条测试，全部通过：
  - 元数据编辑相关 6 条
  - 单曲封面上传/删除相关 3 条
- 手动封面上传成功后：
  - `manual_cover_id` 正确写入
  - `cover_source=manual`
  - 文件落到 `cache/covers/manual/songs/`
- 删除手动封面后：
  - 成功回退到 `embedded`

### 文档同步
- 发布 `openapi-v3.6.9` 三件套：
  - `openapi/openapi-v3.6.9/openapi-v3.6.9.json`
  - `openapi/openapi-v3.6.9/FRONTEND_GUIDE.md`
  - `openapi/openapi-v3.6.9/PROJECT_BRIEF.md`

### 当前状态
- 封面治理第一阶段已形成可用闭环。
- 当前封面来源实际落地：`manual` / `embedded` / `none`
- `folder` / `remote` 已完成架构预留，待后续版本推进。

### 下一步建议
1. 进入 `v3.7.0`：增加 folder cover 自动探测与 `cover_source=folder` 回填逻辑。
2. 为真实 HTTP 验收补充一轮本地服务启动验证（非单元测试）。

### 联调补充说明
- 用户已明确：后续前后端可直接协作联调，用户本人不参与具体实现沟通，只负责整体方向与架构把关。
- 当前播放接口未新增路径，暂不单独发布新 OpenAPI 版本；先基于 `v3.6.9` 补充前端接入说明，供前端直接验证播放器行为。
- 当前播放链路实测结论：
  - `/api/player/stream` 已可返回 `206 Partial Content`
  - 上游 WebDAV 音频文件可读取
  - 剩余问题更偏向前端播放器接入验证 / 开发服务流式行为观察
- 新增判断结论：
  - AList/兼容 WebDAV 场景下，不同 provider 返回的签名下载链接形态可能不同：`/p?...sign=` 与 `/d?...sign=` 都可能出现。
  - `/d?...sign=` 常见为再跳一次 `302`；`/p?...sign=` 则可能直接返回 `200` 音频流。
  - 因此后续项目应接受“直接把可播放签名链接返回给前端”这一思路，而不强行假设所有场景都会先走一次 `302`。

---

## 2026-10-29（歌曲元数据字段补齐）

### 已完成
- `MediaFile.to_dict()` 增加 `genre/year/trackNumber`，详情与共用序列化的列表返回已有数据库值。
- `ApiSong` 补齐可选、可空类型，消除歌曲信息弹窗的 5 条 TypeScript 字段错误。
- 新增 OpenAPI v3.8.1 三件套，保留旧版本，不增加数据库迁移。
- 补充读取、修改后回读、空值、空字符串及序号 `0` 的回归测试。

### 验证结果
- 元数据、封面、歌曲上传和上传历史相关测试：37 passed。
- `tsc --noEmit` 与 `npm run build` 均通过。
- 使用内存数据库和临时 HTTP 服务验证：详情读取、修改标题后其他字段保留，以及 latest JSON/指南/简报均通过。
- 临时服务已关闭。本轮未部署或进行公网验收。
- Chrome DevTools MCP 因浏览器配置目录被占用无法连接，未进行弹窗浏览器验收。
