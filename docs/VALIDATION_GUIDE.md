# 渐进重构验证基线

机器清单为 `frontend/scripts/checks-manifest.json` 和 `source_code/scripts/checks_manifest.json`。

## 环境与调用位置

按 `package-lock.json` 和 `requirements.txt` 准备各自项目环境。报告和临时数据应写入独立目录。

## 显式选择检查

前端 cwd 为 `frontend`：

```text
npm run check:list
npm run check -- --list --module playback
npm run check -- --validate
npm run check -- --run utils-tests-player-recovery --report <Workspace内的报告路径>
npm run check -- --run utils-tests-native-audio-playback
npm run check -- --run components-cloud-scan-broadcast-panel
npm run check -- --run components-metadata-metadata-dialog
npm run check -- --run tests-album-cover
npm run typecheck -- --report <Workspace内的类型检查报告路径>
npm run build
```

`build` 保持原来的 `vite build`；它不包含 `tsc` 或业务测试。没有新增默认 `npm test` 或 `check:all`。
每次 `--run` 只接受一个清单 ID；不提供 ID 时只列清单，不执行测试。
`--module` 仅筛选清单，不暗中运行整个模块。清单内同时记录所属模块、责任岗和实际脚本路径。
也可用 `node scripts/run-checks.mjs` 直接调用，同一受管环境下行为相同。

后端 cwd 为 `source_code`：

```text
python scripts/run_checks.py --list
python scripts/run_checks.py --list --module auth
python scripts/run_checks.py --validate
python scripts/run_checks.py --run auth --report <Workspace内的报告路径>
python scripts/run_checks.py --run profile-data
python scripts/run_checks.py --run collection-covers
python scripts/run_checks.py --run song-upload
python scripts/run_checks.py --run playback-transport
```

后续由模块责任岗按真实改动选择一个或多个明确 ID，逐个执行。命令存在不代表本批执行过。
运行器不接受任意 pytest 路径、glob 或额外插件参数，也不导入 catalog-only 文件。
现有 `pytest.ini` 未改：`testpaths=tests`，匹配 `test_*.py`，保留
`--ignore=tests/test_lyrics_conversion.py`。不要直接 `pytest` 替代模块选择。

## 分类与前置条件

| 分类 | 含义与执行方式 |
| --- | --- |
| `pure_logic` | Node断言、假时钟、EventTarget音频替身、钩子状态或源码接线检查。可按显式ID运行；仍需TypeScript/esbuild项目依赖。不是原生音频/DOM验收。 |
| `non_browser_integration` | Vite仅作middleware/SSR模块加载器、React静态输出，或Flask内存库/API测试；不等于启动真实网页。可按ID运行，清单中catalog-only例外须先读conditions。 |
| `fixture_required` | JSON线协议记录、Python stdio桥接、历史Git对象或特定异步平台前提。Node侧可执行项还需 `--allow-fixtures`；缺输入直接拒绝。 |
| `service_fixture` | 脚本内部会启动HTTP监听器/线程。仅盘点、入口拒绝执行；交给被明确分配服务验证的责任岗，先核对测试端口、生命周期和数据隔离。 |
| `support_only` | Python bridge、fixture、conftest、factories或独立诊断工具。由父套件使用，不当作普通测试执行。 |
| `external_manual` | 现有 `test_lyrics_conversion.py` 导入时调用外部歌词源；pytest原本已忽略。本入口始终拒绝，不访问外部源。 |
| `user_browser` | 手机/桌面视觉、触摸、原生播放、实际交互由用户验收；本批未发现已配置的浏览器自动化套件，也不新增或运行浏览器工具。 |
| `typecheck` | 单独执行 `tsc --noEmit -p tsconfig.json --pretty false`，真实退出码及诊断写报告。 |

清单覆盖 `frontend/tests`、`utils/__tests__`、`utils/*.test.mjs`、`components`各层及既有scripts，
以及后端tests和scripts；源文件SHA256是本次盘点指纹，不是未来修改后的测试通过声明。
新增/修改测试后应先读源码和依赖，再更新清单，不能只凭扩展名升级为可执行。

### 夹具、桥接与旧入口

- `utils-tests-song-share-integration`、`utils-tests-share-lyrics-integration`、
  `utils-tests-playback-buffer-integration` 需要 `SHARE_PYTHON`、`SHARE_PY_ENV`、
  `SHARE_BACKEND_SOURCE`。后者必须为当前checkout的 `source_code`；不得指向live preview或生产目录。
- `utils-tests-metadata-cover-integration` 使用 `METADATA_PYTHON`、`METADATA_PY_ENV`、
  `METADATA_BACKEND_SOURCE`；profile使用 `PROFILE_TEST_PYTHON`、`PROFILE_TEST_PYTHON_ENV`、`PROFILE_TEST_SOURCE`；
  search ranking使用 `SEARCH_PYTHON`、`SEARCH_PY_ENV`、`SEARCH_BACKEND_SOURCE`。
  Python变量必须来自受管环境；环境JSON放入该次产品返回的 `process_environment`，不传凭据。
- `SHARE_REPAIR_INPUT` 必须含 `actual_wsgi_evidence.records`，
  `SHARE_LYRICS_INPUT` 必须含 `actual_wsgi_examples.records`（至少10条lyrics wire记录）。
  输入缺失不伪造报告。输出 `*_REPORT`、`*_OUTPUT` 和搜索编译产物由新运行器定向到独立临时目录。
- `utils-tests-share-recovery` 读取旧 Git 提交。入口会先检查该对象是否存在；浅克隆不可直接假定满足。
- `utils-playback-buffer` 是导入 `utils-tests-native-audio-playback` 的别名，不重复调度；
  `utils-progressive-audio` 验证旧MSE路径，不能替代当前主播放器的原生生命周期检查。
- `MetadataCoverEditor.test.tsx` 是Node/React静态SSR测试，**不是浏览器测试**。
  项目没有配置TSX测试loader，普通Node不能直接跑JSX；本次仅分类，等待模块岗单独交付并验证适配器。
- `check-startup.mjs` 写固定的frontend证据文件，`check-preview-asgi.py` 导入预览DB并假设迁移头为
  `005_scan_upload_state`。两者均是catalog-only旧入口；不要在运行目录直接执行或当成当前无副作用单测。
- 前端artistSuggest及share HTTP夹具、后端refresh/playlist queue/share failure/media interruption包含监听器。
  固定测试端口与预览端口是不同用途；本批不启动这些夹具。端口忙时报告，禁止换端口或终止未知进程。
- 后端ASGI调度/封面延迟测试虽然不访问业务网络，Windows asyncio唤醒socketpair与全局socket guard需兼容；
  保守入口暂列catalog-only。已有测试保留，未删禁或修改pytest配置。

## 数据隔离和结果解释

后端运行器先设 `MUSECENTER_IGNORE_LOCAL_CONFIG=1`，禁用健康监控，将Config默认库改为内存SQLite，
再加载pytest。既有conftest使用内存库和StaticPool，每项重建表；各测试自带的临时库仍归夹具所有。
缓存、pytest缓存、basetemp、JUnit及日志均进入此次独立受管临时目录，保留便于诊断。
禁用环境里偶然安装的pytest插件自动加载，使用现有测试自己的fixtures。
Python socket连接/DNS guard用于捕获意外IO，不是Windows OS网络沙箱；模块仍须审查其mock、存储和扫描行为。
前端入口也是调度器而非安全沙箱，不为未知脚本授予网络或私人数据权限。

类型配置保持原状：`noEmit=true`、`skipLibCheck=true`、`allowJs=true`，未启用 `checkJs` 或额外strict选项，
未添加include/exclude。通过仅代表当前tsconfig范围；不会证明所有JS脚本类型、运行行为或UI正确。
失败时保留原退出码、stdout/stderr和JUnit；不放宽tsconfig、不删测试、不顺手修业务代码。
Node子检查超时120秒，后端pytest模块超时120秒；带子进程/监听器的catalog-only项目需要各自明确生命周期管理。

## Playback quality targeted checks

`node scripts/run-checks.mjs --run tests-playback-quality` covers favorite/session races, source queue semantics, desktop state and background notification selection. `tests-playback-quality-integration` adds actual search callback source consistency, mobile row playing/paused SSR and background effect readiness/cleanup with fixtures. Reuse implementation evidence for unchanged code; integration owns final typecheck/build. These do not measure mounted React render counts or establish browser/media acceptance.
