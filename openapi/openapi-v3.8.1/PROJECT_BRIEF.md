# MuseCenter v3.8.1 项目简报

本版修复歌曲详情与编辑弹窗之间的元数据字段缺失。

- 后端 `MediaFile.to_dict()` 输出 `genre`、`year`、`trackNumber`。
- 前端 `ApiSong` 补齐字段类型，兼容未返回字段和数据库空值。
- 沿用现有数据库列，无需新增迁移。
- 保持现有接口路径、鉴权和 `db_only` 编辑行为。
- OpenAPI 3.1 的 `Song` schema 使用联合类型表达 `null`。

验证范围：已有值、空值、空字符串、序号 `0` 的详情读取，以及管理员编辑后回读。
前端执行 TypeScript 类型检查和 Vite 生产构建。
