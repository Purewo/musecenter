# SonicMusic v3.7.0 PROJECT_BRIEF

## 版本定位

地基加固版。v3.6.9 冻结后，v3.7.0 不引入新业务功能，专注两件事：

1. **JWT 鉴权落地**：把 v3.6.9 标 `1-pending` 的 `/auth/login`、`/auth/logout` 转成实装；新增 `/auth/register`、`/auth/me`。
2. **测试基础设施切换**：从 unittest + mkstemp 重复样板，迁到 pytest + 内存 SQLite + StaticPool 的 fixture 体系。

新接手的开发者拿到这版应当能：
- 改一行业务代码即可在 1 秒内跑完全套测试
- 直接使用 `Authorization: Bearer <jwt>` 头联调任何敏感接口
- 通过 `tests/test_require_auth.py` 的端点权限矩阵在 CI 阶段拦截"忘贴装饰器"

## 鉴权模型

```
Anonymous request          → g.user = {id:'default-user', role:'user', is_anonymous:True}
Authorization: Bearer xxx  → g.user 来自 JWT payload (sub/role)
失效或畸形 token           → g.user 仍为匿名，require_auth 触发 41001
```

- **算法**：HS256，密钥复用 `Config.SECRET_KEY`（测试套件强制覆盖为 `'test-only-secret-key'`）
- **过期**：access token 默认 24h，无 refresh token
- **角色**：`user`（默认）/ `admin`
- **匿名兜底**：默认所有公开只读接口（home/library 查询、搜索、播放流）匿名可达；写操作贴 `@require_auth`，管理操作贴 `@require_role('admin')`
- **default-user**：保留作为匿名兜底，username/password_hash 为 NULL，无法登录

## 主要变更（相对 v3.6.9）

| 维度 | v3.6.9 | v3.7.0 |
|---|---|---|
| Auth 状态 | `x-status: 1-pending` | `2-implemented` |
| 鉴权头 | 无 / `X-Role` 自定义头 | `Authorization: Bearer <jwt>` |
| 用户表字段 | id/nickname/avatar_url/vip_level | + username, password_hash, role, created_at |
| 测试框架 | unittest + mkstemp 样板 | pytest + 内存 DB + fixtures |
| 端点权限矩阵 | 散落在代码中 | `tests/test_require_auth.py` 集中校验 |
| 启动迁移 | Patch 1-3（media/playlist 列） | + Patch 4（user 三列）+ Patch 5（role backfill） |

`X-Role` / `X-Actor` 自定义请求头**已废弃**，前端应停止发送。

## 端点权限分级

**匿名可达（无须 token）**
- `GET /api/health`
- `GET /api/home/*`、`GET /api/library/songs`、`GET /api/library/status`
- `GET /api/library/covers/<id>`
- `GET /api/playlists/`、`GET /api/playlists/<id>`
- `GET /api/search/*`
- `GET /api/player/stream`（HTML `<audio>` 难带 header，由签名 token 保护）
- `POST /api/auth/login`、`POST /api/auth/register`、`POST /api/auth/logout`

**需登录（@require_auth）**
- `GET /api/auth/me`
- `GET /api/user/favorites`、`GET /api/user/history`
- `POST /api/user/favorites/add`
- 所有 `POST/PUT/DELETE /api/playlists/*`
- `POST /api/player/interactions/*`
- `PATCH /api/library/songs/<id>/metadata`（基础字段普通用户可改，year/trackNumber 仅 admin）
- `POST /api/library/songs/metadata/batch`
- `POST /api/library/songs/<id>/cover`、`DELETE /api/library/songs/<id>/cover`

**仅管理员（@require_role('admin')）**
- `POST /api/library/actions/scan`
- `POST /api/library/songs/<id>/metadata/rollback/<auditId>`
- `POST /api/storage/sources`、`DELETE /api/storage/sources/<id>`
- `POST /api/storage/sources/test`、`POST /api/storage/browse`
- `POST /api/storage/preview/sign`

## 错误口径

| HTTP | code | 含义 |
|---|---|---|
| 200 | 20000 | 成功 |
| 400 | 40001 | 参数错误 / 字段不合法 |
| 401 | 41001 | 未携带或 token 失效（@require_auth 触发） |
| 401 | 50002 | 凭据错误（/auth/login 用户名密码不对） |
| 403 | 41003 | 角色不足（@require_role 触发，或字段级权限不足） |
| 404 | 40002 | 资源不存在 |
| 409 | 40001 | 用户名已被占用 |
| 500 | 50000 | 服务端错误 |

## 兼容矩阵

- **现有匿名前端**：仍可用，公开接口 100% 兼容
- **使用 X-Role 的前端**：必须迁移到 Bearer token，X-Role 已被忽略
- **OpenAPI 客户端生成器**：v3.7.0 引入 `securitySchemes.BearerAuth`，重新生成可获得带 token 的请求模板

## 测试基线

```
cd source_code && pytest -q
# 期望：69 passed in <1s
```

新增测试文件：
- `tests/conftest.py` — fixtures（app/db/client/default_user/admin_user/auth_headers/admin_headers/anon_headers/make_token）
- `tests/factories.py` — make_storage_source / make_media
- `tests/test_auth.py` — register/login/me/expired/wrong-password
- `tests/test_require_auth.py` — 端点权限矩阵（防止装饰器漏贴）

旧 unittest 文件已重写为 pytest 函数风格，去除 mkstemp + setUp/tearDown 样板。

## 开发者上手清单

1. `git clone` → `pip install -r source_code/requirements.txt`
2. 复制 `source_code/config_local.py.example`（或问 owner 要本地凭据）→ 不要提交
3. `python source_code/run.py` 启动；首启动会触发 user 表 ALTER TABLE 迁移
4. 用 `POST /api/auth/register` 创建一个 dev 账号
5. 想测试 admin 接口：手动在 `app.db` 执行 `UPDATE user SET role='admin' WHERE username='你的账号'`
6. 改代码后运行 `pytest -q`，新增端点要在 `tests/test_require_auth.py` 的三个集合（ANONYMOUS_OK / REQUIRES_AUTH / REQUIRES_ADMIN）里登记一行

## 后续路线图

v3.7.0 完成后，下一步是 v3.7.1 或 v3.8.0：
- 引入 refresh token / token 黑名单（按需）
- 把 default-user 的匿名兜底从代码内联改为可配置
- 路线图原本规划的 folder cover 自动探测可在 v3.8.0 推进
