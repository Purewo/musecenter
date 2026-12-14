# Database lifecycle and compatibility

本候选接续存储岗 `e976951b05a2c2e806a15deaeb84f98ae340ca7c`，其基础为已共享的 `0624bb2156490440f87807f8da7c954a3048c62b`。不新增或改写迁移，不操作运行预览或正式数据库。

## 职责与服务契约

`app.services.database_bootstrap` 中函数均需要当前 Flask app context，使用当前应用的 db/session。

| 函数 | 行为与事务 |
| --- | --- |
| `initialize_defaults()` | 仅缺失时补 ScanState(id=1) 和 User(id=default-user, nickname=MusicLover, vip_level=1)。既有行原样保留，不重置扫描、角色、密码、账号或用户数据。成功 commit；异常 rollback 后抛出。每条缺省行用 savepoint 处理另一个 worker 的同主键插入；仅确认该主键实际存在才忽略 IntegrityError，其他约束错误仍失败。不是通用重试器。 |
| `initialize_legacy_database()` | db.create_all 后 seed；供 AUTO_CREATE_SCHEMA=True 的旧行为兼容。create_all 只能创建缺表，不能更新已有列，不建立 Alembic 版本。 |
| `upgrade_schema(revision='head')` | 用仓库绝对 migrations 目录执行真实 Flask-Migrate upgrade。只迁移、不隐式seed；revision参数用于受控诊断和合成旧库，不提供降级接口。 |
| `upgrade_and_seed()` | 先 upgrade 到当前 head，再 initialize_defaults。迁移失败阻止seed。不启动监测。迁移和seed有各自提交边界，不能声称跨DDL原子事务。 |

seed 是启动/维护边界操作，继承原 initialize_defaults 的 commit 语义；不要嵌入其他未提交业务事务，begin_nested 本身也可能flush调用者pending对象。兼容多个应用创建下的默认行插入，不承诺多个DDL迁移者并行安全。发布时仅一个维护进程迁移，完成后启动工作进程。SQLite busy、IO或约束错误应由调用方处理，不吞掉或用 stamp 掩盖。

## 入口兼容

- `create_app(config_class=Config)` 签名不变。注册模型/蓝图；AUTO_CREATE_SCHEMA=True（默认不变）调用兼容 create_all+seed；False 跳过这两项。之后仍调用前岗 `start_health_scheduler(app)`，默认监测开关、间隔及锁算法不变。
- `from app import initialize_defaults` 仍可用，是统一服务函数的重导出。旧测试/调用者不需要改import。
- `run.py`、`run_nondebug.py`、工厂调用保持原样；本批未改其开发监听配置、服务模式或端口。不以结构整理默认关闭seed或监测。
- `preview.py` 保持 AUTO_CREATE_SCHEMA=False、独立 cache/preview/preview.db、缓存目录、secret.key/显式 MUSECENTER_PREVIEW_SECRET、禁用私人配置和监测。create_app 后调用统一 upgrade_and_seed，再导出 WSGI app 和 ShareArtworkASGI asgi_app；仍支持 preview:asgi_app。迁移至 head=009_play_count，不回退到005。
- Config中 DATABASE_URL、配置类覆盖、config_local、MUSECENTER_IGNORE_LOCAL_CONFIG、缓存/密钥/监测变量均维持原有解析。未新增强制环境变量或依赖；CLI不打印连接URL/密钥。

## 显式管理入口及安全顺序

在 source_code，使用受管项目Python及工具返回完整 process_environment：

```text
python scripts/manage_database.py current
python scripts/manage_database.py upgrade-and-seed
```

可分开运行 `upgrade` 与 `seed`，`--database-url <SQLAlchemy URL>` 显式选择目标（测试仅用临时SQLite）；省略则继承正常Config，不自动改成预览库。该管理入口以派生配置关闭AUTO_CREATE_SCHEMA和健康监测，避免命令还未迁移就建表或探测。不是应用工厂的全局配置修改。参数URL若含凭据不要放入可见shell历史；常规部署使用既有配置注入。CLI仅支持四个命令（current/upgrade/seed/upgrade-and-seed），不提供drop、stamp或downgrade。

正式集成发布前应核对目标版本/备份并保证一个迁移执行者，然后升级、seed，成功后按既有入口启动进程。此为后续集成操作说明，本步没有执行服务器操作、启动HTTP监听或发布。普通兼容工厂不自动运行Alembic；已部署版本化库需先完成显式维护步骤。`AUTO_CREATE_SCHEMA=False` 的调用者仍负责先迁移seed，才接受依赖数据库的请求/监测；不改变这一已有约定。

已有迁移图：001→002→003→004→005→006，006分叉为007_song_share与007_song_cover_state，008_merge_share_cover合并二者，再至009_play_count。测试从空库、005、两个007分别和008执行真实upgrade，检查唯一009 head。重复upgrade/seed均保留数据。不清库、不stamp、不改历史脚本。仅由create_all创建、没有Alembic版本的历史数据库不能直接假定等于某迁移头；本批不自动接管或伪造版本，先在数据库副本核对实际schema后由集成安排兼容迁移。迁移报表冲突必须保留错误，不删库重试。

## 健康调度与回退

监测沿用前岗服务和文件锁；正常应用创建继续调用，TESTING/显式禁用/debug父进程的排除逻辑不变。管理命令和preview明确不启动监测。多进程共享同一实际数据库对应的锁路径，禁止替换运行中的锁文件；非文件SQLite/其他引擎需显式共享本地锁路径。多主机、网络盘锁和Linux/preload部署保证仍不在本次验证范围。服务启动发生在schema准备之后；prefork进程生命周期由集成审查，不能仅凭本次入口import宣称部署已验收。

本次无schema变更，回退业务岗提交可恢复存储岗候选代码；回退整个串行批次由集成对共享历史新增revert。保留数据库、上传/缓存资产、密钥、账号与锁文件。不执行数据库downgrade；若升级前库需要回退到旧程序，先评估旧程序和现有schema兼容性，不能用删表恢复。

## 局部验证与交接

metadata-editing 13、metadata-cover-editor 40、bootstrap 5、database-lifecycle 9，共67项通过。生命周期测试仅合成临时库；预览源码在临时根目录执行，旧入口以非__main__方式import，不启动服务。首次新增生命周期测试因夹具漏建子目录失败，补齐夹具后9项通过，未更改业务以绕过失败。

保留前岗40项检查证据但不声称本次重跑；本步未跑全后端、前端、完整构建、真实服务探测、私人存储、生产部署或浏览器。集成负责集中验证/构建/受控发布。已交付，待用户浏览器验收：元数据保存/取消、冲突提示、封面上传/清空/恢复、批量结果，以及扫描/上传原有交互。
