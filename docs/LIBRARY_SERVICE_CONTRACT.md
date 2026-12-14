# 曲库扫描、上传及健康调度交接

本候选基于 `0624bb2156490440f87807f8da7c954a3048c62b`。仅交接，不发布。

## 模块与调用

`app.services.library_scan_state` 持有 `_SCAN_LOCK`、30 分钟过期常量和六个原函数：

| 函数 | 参数/返回与事务 |
| --- | --- |
| `_scan_row()` | ORM singleton id=1；缺失时插入并提交，否则返回现有行。应用正常启动先初始化该行。 |
| `_scan_state_dict(row=None)` | 返回原 camelCase 字典；包括 phase、计数、errors、stopRequested、时间戳、limit、targetPath；读缺失行可能初始化并提交。 |
| `_update_scan_state(**kwargs)` | 只设置映射字段及更新时间并提交；不覆盖其他字段。 |
| `_append_scan_error(message)` | 读取 errors JSON、追加字符串，再调用 update 提交。 |
| `_bump_scan_counts(processed=0, discovered=0, phase_detail=None)` | 在当前行累加并提交。 |
| `_claim_scan(limit=None, target_path=None)` | 数据库条件 UPDATE，idle/null timestamp/30分钟 stale 才重置并抢占；提交，rowcount=1 才返回 True。进程内锁只是辅助，数据库抢占仍为权威。 |

均需 Flask app context，使用当前 db.session，无外部会话参数。沿用旧读改写计数/错误方式；不声称它们支持多个并发扫描写者。旧扫描的 30 分钟过期边界保持：超长阻塞无心跳可能被新扫描接管，未新增 fencing token 或更改 ScanState schema。

`app.services.library_scanner`：

- `_normalize_webdav_media_paths(source_id, adapter)`：保留源限定路径、同源重复行合并，发生修改才提交。
- `scan_single_source(app, source_id, source_config, source_type, limit=None, target_path=None)`：原适配器连接/递归/单文件路径、元数据提取、封面缓存、同源同路径查询和未变文件快速路径；每文件入库提交，入库异常 rollback 并记错。外层错误追加扫描错误。调用方已有 app context；文件处理按原逻辑嵌套 context。
- `scanner_task(app, target_source_id=None, limit=None, target_path=None)`：自建 context；启动前保留 stopRequested；按 connected 源或显式源扫描；finally 清除 active/source/file，保留已停止、done/error 详情、计数和错误。状态提交与文件提交的粒度沿用原实现。

`app.services.library_uploads`：

- `_process_one_upload(file_storage, source, target_path_raw, actor)` 返回 `(ok, None)` 或 `(None, failed)`，payload 字段不变。扩展名、目标路径拼接、适配器路径校验/写入、WebDAV canonical path、同源 media 合并和元数据/封面解析保持。先写存储，再提交 media，再单独提交 UploadHistory；历史失败 rollback 并吞掉，非分布式事务。元数据解析/数据库异常原有传播行为保持，不扩展为新部分失败语义。
- `handle_song_upload(files_multi, is_batch, source_id, target_path_raw, actor)` 保留请求级验证、失败历史、源类型约束、单文件错误码映射和批次 ok/failed 汇总；返回原 Flask API response。需要请求/app context（multipart 解析失败分支读取 request），可由薄路由直接调用。未宣称是无 Flask 依赖的领域对象。
- `ALLOWED_AUDIO_EXTENSIONS` / `WRITABLE_SOURCE_TYPES` 值不变。上传行为未绕过各适配器的路径验证。

## API与兼容

路由路径、方法、权限装饰器、参数解析/响应保持：scan POST/stop POST/status GET，song upload POST，以及 upload-config GET。扫描启动路由仍负责 claim 后创建 daemon Thread；启动失败记错并释放扫描状态。observability 改为从状态服务导入，无 library API 内部扫描依赖。

library API 重导出六个状态函数、两个扫描函数、路径归一化函数与 `_process_one_upload`，旧 import 调用继续可用；重导出不保证 monkeypatch API 模块属性能够替换服务内部引用。新 patch 点为服务模块；StorageEngine 类仍是同一对象，已有对该类方法的 patch 有效；路由线程测试仍 patch `library.threading`。

保留歌曲查询、集合身份及优化；metadata patch/audit、封面和歌词路由、上传历史查询/删除路由留在原文件，由业务岗决定后续服务提取。未改存储适配器、Range、播放器、模型、迁移、seed、建表或部署入口。`app/__init__.py` 只替换健康调度接入块。

## 健康调度生命周期与锁

`health_monitor.check_all_sources(app)` 保持原实现。`health_scheduler.start_health_scheduler(app, scheduler_factory=None)` 创建后台 scheduler；`stop_health_scheduler(app)` 幂等取出并 shutdown(wait=True)，等待正在执行的探测，atexit 也调用。不可在 request teardown 中关闭。TESTING、HEALTH_MONITOR_ENABLED=False、debug reloader 父进程均不启动，不访问存储。

`run_guarded(path, interval, probe, clock=time.time)` 每次 tick 尝试非阻塞排他文件锁，整个 probe 期间持有。Windows 使用 msvcrt 首字节锁，Linux 使用 flock；不是进程内标记。各 scheduler 允许一个实例/coalesce。锁归属 PID+UUID、started_at、next_due、released_at 写入锁文件 offset=1 后 JSON。正常/异常结束清空 owner 并记录释放时间；内核锁释放才允许下一进程进入。next_due 在探测前持久化，阻止不同进程错峰重复探测。

默认锁文件为实际 SQLite 文件旁 `.health-monitor.lock`；不会改业务 schema。崩溃内核立即释放锁，不依靠超时强抢正在工作的锁；继任者在剩余 interval 结束后可探测。若持锁进程永久挂起，其他进程持续跳过，需进程管理器处理该进程；不以租约到期允许重叠探测。损坏/未完成 JSON 写入在排他锁内重建，可能提前一次探测；不会并发。墙上时钟回拨可能推迟 next_due。

所有进程必须看到同一文件与支持锁的本地文件系统。不得删除/替换运行中的锁文件，否则 inode/文件身份改变可破坏互斥。锁目录需可写；锁文件不含凭据。可通过 `HEALTH_MONITOR_LOCK_PATH` 显式指定共享本地绝对路径；非文件SQLite/其他数据库必须指定，否则明确失败，不静默退化。多主机/网络盘锁语义不在保证范围，无外部调度服务、新部署进程或依赖。

现有 run.py/run_nondebug.py 创建 app 的入口保留。未新增 gunicorn preload/fork hook；预加载后再 fork 的部署应在工作进程中创建 app/启动 scheduler。tick PID 检查避免把继承的调度器误当成工作进程；未实测 Linux/预加载部署，此处为集成部署风险，不能宣称已验收。

## 实际局部检查与后续

按 VALIDATION_GUIDE 的显式入口，隔离 DB/cache、禁用网络/DNS：library-services 5、health-scheduler 4、storage-startup 7、song-upload 11、upload-history 10、health-monitor 3，共40项通过。新增测试为前两项；其余复用现有用例。进程测试只操作临时 SQLite/锁文件，不启动服务。Windows 实测真实内核锁争用、持锁子进程终止后的释放、共享 next_due，以及两个独立进程 ScanState 原子抢占。

未运行全后端回归、前端检查、完整构建、浏览器、实际存储或生产部署。业务岗消费精确候选后继续 metadata/startup 职责重构；integration 负责集中验证、合并和受控发布。已交付，待用户浏览器验收：扫描启动/停止/状态、单文件与批量上传及历史、封面/歌词既有交互。

## 元数据与数据库服务续接（业务岗）

完整消费并保留上文存储候选，新增业务服务 `app.services.library_metadata`；`metadata_editor` 不再import另一个API模块的内部函数。扫描/上传/监测服务和算法、适配器、集合身份/查询优化、模型和历史迁移未改。数据库入口/seed/兼容及升级回退细节见 DATABASE_LIFECYCLE.md。

### 元数据调用契约

需要Flask app context及当前db.session。权限仍由原路由 `require_role('admin')` 控制；`_get_actor_role()` 仍以当前用户角色将admin/maintainer归admin。服务函数不是对未授权调用者的安全边界。

- 常量 EDITABLE_FIELDS、BASIC_EDITABLE_FIELDS、ADMIN_EDITABLE_FIELDS、长度上限及 `_validate_metadata_patch(patch, role)`、三个normalize函数、`_apply_metadata_patch(media, patch)`、`_create_metadata_audit(song_id, mode, actor, changes)`、`_effective_cover_source(media)` 从library原样提取。校验/normalize抛ValueError/PermissionError，apply返回逐字段{from,to}变化并修改ORM；audit加入当前session、不自行commit。library重导出原名保持旧import兼容，新调用和patch点用服务模块；API属性rebinding不替换服务内引用。
- 文本trim与null规则、标题/歌手/专辑256字符、genre64字符、year四位数字、trackNumber 0..999保持原实现（包括原有类型转换规则）。仅db_only，未增加源文件写标签能力。
- `editor_data(media)` 返回既有 `{song: media.to_dict(), cover: cover_state(media)}`，不写入或commit。封面读取和资产逻辑仍在song_cover_service。
- `save_editor_changes(media, data, uploads, actor)` 接受已解析JSON对象、Werkzeug文件MultiDict、actor ID；校验字段、mode、正整数expectedVersion与当前cover_version、patch、coverAction、上传文件数量，然后应用文字patch、调用既有apply_cover、按文字变化建立审计，cover_version+1，flush、生成原返回payload、commit，返回payload（含changed/auditId）。包含keep的成功保存仍增加版本，封面无文字变化不凭空新增文字审计。版本不匹配抛 MetadataVersionConflict；ORM乐观并发仍靠原version映射，StaleDataError/IntegrityError由路由rollback并映射409。其他异常同样由路由rollback，服务不会独立提交资产、跳过失败或吞异常；直接服务调用者承担同样rollback责任。
- 编辑器路由仍解析JSON/单payload multipart，保留admin鉴权、no-store/Vary Authorization；400/413/404/409/500映射和原响应字段不变。无上传草稿保存请求，无新外部存储IO。
- library单项PATCH、批量、审计列表、回滚保留原HTTP/事务编排，但调用共享校验/patch/审计函数。单项无变化不建立审计；批量一次提交，保留updated/skipped及not_found/no_changes语义，原序列化auditId行为不顺手更改。回滚读取历史from值、再次调用共享patch、生成新审计，原记录不删除。查询audits的原权限行为未额外更改。

### API兼容与验证边界

保留 `/api/library/songs/{id}/metadata` PATCH，`/songs/metadata/batch` POST，`/songs/{id}/metadata/audits` GET，`/songs/{id}/metadata/rollback/{audit_id}` POST，以及 `/songs/{id}/metadata-editor` GET/PUT。原封面、歌词、上传、扫描和集合API路径/权限/响应不变；本次无前端/OpenAPI字段变化。

原子保存40项现有测试验证图片格式/限制、恢复优先级、显式清空、版本冲突、失败commit回滚（文字/资产/原图/首次上传/审计一起撤销）、账号权限和临时库重启。metadata 13项含新增批量审计回滚与部分字段校验失败不留脏值。数据库9项及旧bootstrap5项见生命周期文档。集中集成、完整构建与受控发布交integration；本步没有重新执行前岗的扫描/上传/锁回归，也没有声称浏览器验收通过。
