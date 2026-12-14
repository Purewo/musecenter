# DEV_PITFALLS.md

> 开发踩坑与复盘记录（必须沉淀）。
> 推荐格式：现象 -> 根因 -> 修复 -> 预防。

---

## 模板

### [日期] 标题
- **现象**：
- **根因**：
- **修复方案**：
- **影响范围**：
- **预防措施**：
- **关联提交/文件**：

---

## 2026-03-05｜流程类坑：无文档沉淀导致上下文丢失
- **现象**：重启/切换会话后，难以快速恢复项目上下文。
- **根因**：缺少统一的进度日志、踩坑文档和项目总览说明。
- **修复方案**：建立 `README.md` + `PROJECT_PROGRESS.md` + `DEV_PITFALLS.md` 三件套。
- **影响范围**：全项目开发与维护协作效率。
- **预防措施**：每次开发结束前，强制更新进度与踩坑记录。
- **关联提交/文件**：`README.md`, `docs/PROJECT_PROGRESS.md`, `docs/DEV_PITFALLS.md`

## 2026-03-05｜环境类坑：只做本地验收会误判上线质量
- **现象**：本地 `localhost` 正常，但公网入口可能异常（证书/代理/转发规则）。
- **根因**：忽略了 Lucky 暴露层的真实访问链路。
- **修复方案**：将公网地址 `https://pw.pioneer.fan:83` 纳入正式验收标准，并写入 README。
- **影响范围**：发布验收、联调、线上可用性判断。
- **预防措施**：后续每次功能验收必须同时验证本地 + 公网。
- **关联提交/文件**：`README.md`, `docs/PROJECT_PROGRESS.md`, `docs/DEV_PITFALLS.md`

## 2026-10-29｜歌曲编辑字段未贯通返回契约
- **现象**：歌曲信息弹窗读取 `genre/year/trackNumber` 触发 5 条 TypeScript 错误，已有值也无法回填。
- **根因**：数据库列和编辑接口已存在，但 `MediaFile.to_dict()`、`ApiSong` 和 `Song` schema 未同步补齐。
- **修复方案**：同时补齐后端序列化、前端可空类型和 v3.8.1 接口契约。
- **预防措施**：元数据修改测试必须通过歌曲详情接口回读，覆盖空值和序号 `0`；前端构建之外单独运行 `tsc --noEmit`。
- **关联文件**：`source_code/app/models/media.py`, `frontend/types.ts`, `source_code/tests/test_metadata_editing.py`, `openapi/openapi-v3.8.1/`。
