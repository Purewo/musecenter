# MuseCenter 内置远程 MCP（首版）

## 启动与接入

后端依赖沿用 requirements.txt，无新增 MCP 服务依赖。使用现有 create_app 的
WSGI 服务，或现有 ShareArtworkASGI 包装后的 ASGI 服务，均会注册同一 /mcp。
生产可用现有 WSGI/ASGI 启动方式；run.py 的 Flask debug 入口只适合开发。
preview.py 会创建/迁移 cache/preview，禁止为了接入 MCP 而导入或启动旧预览。
部署前备份数据库、运行目录及密钥，按现有 Alembic 流程升级到
014_agent_library_scope。011_agent_mcp 新增 agent_tokens、agent_audit、
agent_upload_sessions；012 将 agent_tokens.expires_at 改为可空，013 新增可空
secret_ciphertext。旧令牌的密文字段初始为空，摘要、权限和目录保留。
014 新增可空的 library_scope_mode。已有记录初始保持原范围。
已有数据库必须先执行显式迁移，create_all 不会修改已有表；
SQLite 批量改表需要锁和临时磁盘空间。迁移不改写已有令牌期限、权限或撤销状态。
验证使用隔离空库与旧版模拟库，未迁移真实运行库。

在「设置 → AI 与 MCP」创建并复制令牌。有效令牌可在列表中验证当前账号密码后再次复制。
客户端 URL 使用站点同源
https://your-site.example/mcp，Authorization: Bearer <agent secret>。
管理接口 /api/mcp/* 使用账户 JWT，远程工具使用独立代理令牌，二者不能混用。
密钥勿写进 URL、仓库或日志；客户端应使用环境变量或自身的秘密存储。
远程接入必须 HTTPS；仅回环开发允许 HTTP。反向代理须保留原始 Host 与 Origin，
转发 Authorization、Accept、Content-Type、MCP-Protocol-Version，
并将 /mcp 与 /api/mcp/* 一起转发至后端。Vite dev 和 preview 已配置这两条代理，
沿用 MUSECENTER_BACKEND_URL，不能只代理 /api。生产静态文件服务不读取 Vite 配置，
需要单独配置上述路径。禁止重定向到其他主机来传递令牌。

## 客户端能力与权限

协议版本 2025-06-18，接受 2025-03-26 协议头。支持 Streamable HTTP 的无状态
JSON 响应模式：POST initialize、notifications/initialized、tools/list、tools/call、
ping；Accept 必须同时含 application/json 和 text/event-stream。
GET/DELETE 返回 405；无持续 SSE、会话恢复、服务端推送、OAuth 自动授权、
stdio、resources/prompts。使用支持 Bearer 请求头和 Streamable HTTP JSON 模式的
客户端；本轮实际使用 @modelcontextprotocol/sdk 1.32.3 验证。

工具包括 library_search/library_browse/song_get、lyrics_read/cover_read、
lyrics_fill/replace、cover_fill/replace、metadata_edit、playlists、favorites，
以及 music_upload_prepare/commit/cancel。以 tools/list 与
GET /api/mcp/capabilities 的实时结果为准。有效能力是令牌权限与账户当前权限的交集，
账户停用、令牌撤销/过期即时失效。写操作仍受角色限制。
歌词/封面补缺与覆盖是独立权限；先读当前版本，写入 expected_version，
版本冲突或已有资源不能当作成功。个人歌单、收藏按账户隔离。
封面与歌词只接受契约允许的内容，不支持让服务器抓取任意远程 URL。

## 曲库范围

新建时省略 scopes 或发送 scopes: []，默认读取登录账号可见的共享曲库。
这与账号在普通曲库页面看到的歌曲目录一致，仍需具备对应工具的读取权限。
例如 library.read 用于搜索、分组浏览和歌曲详情。歌单和收藏仍按账号隔离。
发送非空 scopes 时，每项必须提供有效来源和目录。读取严格限于指定节点及目录。
已删除的来源会从指定范围失效。无效的范围请求返回 400 或 404。
对歌曲的歌词、封面和元数据写入、上传，以及歌单和收藏的歌曲增删或排序，
仍需原有操作权限和明确有效的目录。创建、编辑或删除自己的歌单沿用原权限。

GET /api/mcp/capabilities 继续返回数组 scope_default: []，并返回
scope_default_mode: "account_library"。令牌公开记录包含 scope_mode。

- `account_library` 表示读取账号可见曲库，scopes 为 []。
- `restricted` 表示按 scopes 指定的目录读取。目录无效或来源已删除时不扩大范围。
- `legacy_empty` 表示历史空范围尚未升级，曲库查询仍为空。

旧版本把两种空范围请求都存成 []。部署迁移只新增字段，随后由运维根据已核实的
账号 ID 和令牌公开 ID 升级本次受影响的单条记录。通过已有管理资料核对配对项，
无法唯一匹配时先核实对应关系，避免按名称、时间或空列表批量选取。
按现有部署配置备份并运行迁移，在 `source_code` 目录使用同一后端解释器和数据库配置：

```sh
python -m flask --app app.mcp.scope_cli:create_scope_app mcp-legacy-library-scope --user-id ACCOUNT_ID --token-id TOKEN_ID
```

命令只接受对应账号下有效且具备 library.read 的旧空范围令牌。成功后保持原令牌 ID、
摘要、已保存密文、期限和操作权限，继续使用已配对客户端。命令无需令牌原文，重复执行
会返回当前状态。建议发布验证结合普通曲库页面对照搜索和目录浏览，并检查指定范围、
账号隔离及写入边界。测试使用隔离数据和合成令牌。

需要撤回单条修复时，在原命令末尾加 `--rollback`，恢复其旧空范围行为。
命令只会撤回经此命令升级的记录，撤销或过期状态继续生效。
如需回退整版，优先保留 014 的加法字段并回退至原兼容代码。确需回退结构时，
先停用仍访问新字段的进程并备份，再使用既有迁移流程降至 013。
结构回退会丢弃所有 014 范围标记，旧版本会按原规则处理空 scopes。

## 令牌有效期契约

桌面与移动端共用创建表单，默认仍为 30 天，保留 7/30/90/365 天与自定义时间。
只有用户主动选择「永久有效」才发送 expires_at: null。永久令牌不会自动过期，
仍可随时撤销，账户停用、角色权限与目录限制继续生效。既有有限期令牌不会自动
延长或转为永久；永久有效也不会延长密钥明文展示时限或上传会话期限。

POST /api/mcp/tokens 要求显式 expires_at：

    {"name":"My AI","expires_at":null,"permissions":["library.read"],"scopes":[]}

上例允许在 library.read 权限下读取账号可见曲库。有限期限仍发送带时区的 ISO8601 字符串，
必须晚于当前时间且不超过 366 天。缺少字段、空串、非法日期、无时区、数字/布尔值、
过去时间和超界时间均返回 HTTP 400 invalid_expiry，不能隐式转成永久。
响应和列表的 token.expires_at 为 ISO8601 字符串或显式 JSON null；
撤销的永久令牌仍保留 null，以 revoked_at 判断已撤销，不能将 null 格式化成日期。
所有未撤销且未过期令牌（包括永久令牌）共用每账户 100 个有效令牌配额，
超限为 HTTP 409 token_limit；过期或撤销令牌不计入配额。

双端浏览器手验还需确认默认 30 天、有限期/自定义校验、主动选择永久后的提示、
密钥页及列表「永久有效」展示，以及撤销后优先显示「已撤销」。

## 令牌取回与补录

GET /api/mcp/tokens 的公开记录新增布尔字段 secret_available，仅表示已保存密文。
调用 POST /api/mcp/tokens/{id}/reveal，发送 {"password":"当前账号密码"}，
成功时 data.secret 是完整原文。已有令牌若只存摘要，可用
POST /api/mcp/tokens/{id}/backfill 发送 {"password":"当前账号密码","secret":"完整令牌"}。
补录成功只返回更新后的公开记录，令牌权限、目录、期限和鉴权保持原样。
两个接口均要求登录本人账号和当前密码，已过期或已撤销的令牌返回 409，非本人返回
404，密码错误返回 403，共享限流返回 429，密钥或密文不可用返回 503。
列表不返回原文、摘要或密文。密文不可用时不能通过补录覆盖。

签发新令牌前须在服务配置中设置 MCP_TOKEN_KEY_FILE。文件使用绝对路径，
包含 32 字节原始随机数据，由服务账号只读访问，独立于数据库、仓库及公开目录。
同一数据库的所有进程使用同一持久密钥。与对应数据库配套备份并限制备份访问。
缺少密钥时新建、取回和补录失败，已有令牌仍可使用摘要鉴权。
如密钥丢失或误换，应恢复原密钥。本版本没有原地轮换流程。
反向代理与观测工具应关闭敏感接口的请求体和响应体采集。
多进程若需共享每账号限额，须使用 Flask-Limiter 支持的共享 RATELIMIT_STORAGE_URI。

## 单曲和批量上传示例

在安全终端配置 MC_AGENT_TOKEN 后，从 source_code 运行：

    python scripts/mcp_upload_example.py --url https://your-site.example/mcp --source NODE_ID --target /incoming one.mp3
    python scripts/mcp_upload_example.py --url https://your-site.example/mcp --source NODE_ID --target /incoming one.mp3 two.flac

示例仅用 Python 标准库。它读取文件并计算 SHA-256，调用 prepare，
将原始字节 PUT 到同源 /api/mcp/upload-sessions/...，最后调用 commit；
音乐字节不经过 MCP JSON/base64。示例整文件读入内存，适合中小文件，
不提供并行分片或通用断点字节续传。文件和总量上限以服务端返回为准。
music.upload 权限与明确目标节点、目录 scopes 缺一不可。

程序输出 Session ID；网络中断后保留原文件及顺序，使用相同命令追加
--session SESSION_ID 重试。状态为 uploaded/committed 的项跳过；其余项全量重传，
服务端核验原始 manifest 的大小和摘要。PUT 对短暂网络/5xx/429 最多重试三次；
不会自动重试 prepare。commit 结果需逐项检查，partial 不等于全部成功；
响应丢失可按同一 session 再次 commit。冲突或不可重试项不能反复重传。
同路径不同内容不覆盖；取消用 music_upload_cancel，同一令牌才能访问会话。
示例拒绝跨源 URL 和重定向，避免将密钥发送给其他主机。

## 验证与回退

tests/mcp 和 tests/mcp_upload 为隔离模拟库/存储检查；
tests/mcp_integration 使用实际 Node MCP SDK、临时本地 HTTP 服务与 Vite，
需设置 MCP_SDK_DIR 为已安装 SDK 的包目录，端口 18761/18762 必须空闲。
使用 --confcutdir 指向相应测试目录，不导入真实本地配置。
SDK 初始化、发现、受限调用、批量传输部分提交/恢复/重放、健康接口、
带 Origin 的管理接口及同源代理均在该测试内验证。测试进程结束关闭临时服务。

永久期限专项集成检查为 tests/mcp_integration/test_expiry_roundtrip.py，
使用临时回环端口 18763/18764，串起共用 UI 期限解析、真实共享客户端、
Vite 代理和 SDK 的鉴权与撤销，并检查有限期回读和健康接口。

回退本次取回与补录功能前，先备份对应数据库和密钥并确认 012 版本的兼容性。
013 降级到 012 在存在任意密文时会拒绝执行。若经运维明确批准清空密文再降级，
将失去已保存原文的取回能力，摘要鉴权保留。恢复取回能力需要配对的数据库和密钥备份。
永久期限版本回退可基于发布前 412832e 制作正常回退提交，先评估数据库兼容性。
012 降级在存在任意 expires_at IS NULL 的记录时拒绝执行，包括已撤销的永久记录。
仅撤销不等于清除降级阻塞；不得擅自填充期限、删除记录或转换为有限期。
由负责人明确处理这些记录后，正常迁移流程才可恢复 NOT NULL 并回退旧代码；
未处理前保留新代码/可空模式。保留运行数据库和密钥备份。
不要直接降级生产数据库或删除 agent 表；先撤销令牌并评估上传暂存状态，
由运维按核实后的备份与迁移回退方案处理。Git 不跟踪 cache/preview，
本轮不修改其数据或忽略规则。

已交付，待用户浏览器验收：桌面和移动端进入设置，确认原有常规设置正常；
检查权限与目录选择、关闭后再次验证密码复制、旧令牌补录、撤销确认、审计筛选分页；
移动端检查抽屉滚动、安全区、长地址及触控热区。浏览器视觉和交互尚未验收。
