# SonicMusic v3.7.0 FRONTEND_GUIDE

## 这版对前端意味着什么

- **新增**：`POST /auth/register`、`GET /auth/me`
- **从占位变实装**：`POST /auth/login`、`POST /auth/logout`
- **新请求头**：所有写操作和管理操作请求需带 `Authorization: Bearer <jwt>`
- **废弃**：`X-Role` / `X-Actor` 自定义请求头（后端已忽略）
- **响应格式不变**：依然是 `{code, message, data}`

公开只读接口（home/library 查询、搜索、播放流、auth 入口）继续匿名可达，无须改造。

## Token 生命周期

1. 用户调 `POST /api/auth/register` 或 `POST /api/auth/login`
2. 响应 `data.token` 是 HS256 JWT，默认 24h 过期
3. 前端把 token 存进 `localStorage` 或 `sessionStorage`（按持久化需求选）
4. 后续请求加上头 `Authorization: Bearer <token>`
5. 收到 `code: 41001` 时清空 token，引导用户重新登录

> 没有 refresh token。token 过期就重登。

## 推荐：Axios 拦截器

```ts
import axios from 'axios'

const TOKEN_KEY = 'sonicmusic.token'

export const api = axios.create({ baseURL: '/api' })

api.interceptors.request.use(cfg => {
  const t = localStorage.getItem(TOKEN_KEY)
  if (t) cfg.headers.Authorization = `Bearer ${t}`
  return cfg
})

api.interceptors.response.use(
  resp => resp,
  err => {
    const code = err?.response?.data?.code
    if (code === 41001) {
      localStorage.removeItem(TOKEN_KEY)
      // 引导到登录页
      window.dispatchEvent(new CustomEvent('auth:expired'))
    }
    if (code === 41003) {
      window.dispatchEvent(new CustomEvent('auth:forbidden'))
    }
    return Promise.reject(err)
  }
)
```

## 登录 / 注册示例

```ts
async function login(username: string, password: string) {
  const { data } = await api.post('/auth/login', { username, password })
  if (data.code !== 20000) throw new Error(data.message)
  localStorage.setItem(TOKEN_KEY, data.data.token)
  return data.data.user
}

async function register(username: string, password: string, nickname?: string) {
  const { data } = await api.post('/auth/register', { username, password, nickname })
  if (data.code !== 20000) throw new Error(data.message)
  localStorage.setItem(TOKEN_KEY, data.data.token)
  return data.data.user
}

async function logout() {
  await api.post('/auth/logout').catch(() => {})
  localStorage.removeItem(TOKEN_KEY)
}

async function whoAmI() {
  const { data } = await api.get('/auth/me')
  return data.data.user
}
```

## 错误处理速查

| code | HTTP | 用户文案建议 | 处理方式 |
|---|---|---|---|
| 41001 | 401 | "登录已过期，请重新登录" | 清 token，跳登录页 |
| 41003 | 403 | "你没有权限执行此操作" | 留在原页，提示用户 |
| 50002 | 401 | "用户名或密码错误" | 高亮表单错误 |
| 40001 | 400/409 | 显示后端 message | 表单校验 |

`/auth/register` 用户名重复返回 HTTP 409 + `code=40001`，建议在用户名输入框做即时反馈。

## 端点权限对照（前端联调备忘）

**无需 token**
- `GET /home/*`、`GET /library/songs`、`GET /library/status`
- `GET /search/*`、`GET /player/stream`
- `GET /playlists/`、`GET /playlists/<id>`
- `POST /auth/login`、`POST /auth/register`、`POST /auth/logout`

**需登录**
- `GET /auth/me`
- 所有 `/user/*` 写操作
- `POST/PUT/DELETE /playlists/*`
- `POST /player/interactions/*`
- `PATCH /library/songs/<id>/metadata`（受字段级权限控制）
- `POST/DELETE /library/songs/<id>/cover`

**仅 admin**
- `POST /library/actions/scan`、`POST /library/songs/<id>/metadata/rollback/*`
- `POST/DELETE /storage/sources*`、`POST /storage/sources/test`、`POST /storage/browse`、`POST /storage/preview/sign`

## 字段级编辑权限（PATCH metadata）

```
普通用户 (role=user) → 可改 title / artist / album / genre
管理员 (role=admin)  → 可额外改 year / trackNumber
```

普通用户尝试改 year 会得到 HTTP 403 + `code=41003`。前端可根据当前用户 role 决定是否禁用 UI 字段。

## 流式播放器

`GET /api/player/stream?id=<songId>` 仍然匿名可达（HTML `<audio>` 无法带自定义头）。该接口由内部签名 token 保护，前端不需要改造播放器组件。

## 管理后台

如果你要做 admin 后台 UI：
1. 登录后调 `GET /auth/me`，根据 `data.user.role === 'admin'` 决定是否显示后台入口
2. admin 接口集中在 `/storage/*`、`/library/actions/scan`、`/library/songs/.../metadata/rollback/*`
3. 后端没有专门的"提升管理员"接口，目前需直接在数据库 `UPDATE user SET role='admin' WHERE username='xxx'`

## 关键迁移点

如果你的代码里还有：
```ts
// 旧
fetch('/api/library/songs/1/metadata', {
  headers: { 'X-Role': 'admin', 'X-Actor': 'foo' },
  ...
})
```

改成：
```ts
// 新
fetch('/api/library/songs/1/metadata', {
  headers: { Authorization: `Bearer ${token}` },
  ...
})
```

后端会从 token 里读 `sub` 作为 actor、`role` 作为权限源。

## OpenAPI 文档

- 最新 JSON：`GET /api/openapi/json/latest` → 自动返回 v3.7.0
- 显式请求：`GET /api/openapi/json/3.7.0`
- 回退到旧版：`GET /api/openapi/json/3.6.9` 仍可用
- 项目简报：`GET /api/openapi/project/latest`
- 前端指南：`GET /api/openapi/doc/latest`
