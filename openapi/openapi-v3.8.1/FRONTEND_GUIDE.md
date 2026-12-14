# MuseCenter v3.8.1 前端接入说明

本版补齐歌曲编辑弹窗所需的元数据返回字段。接口路径和鉴权规则不变。

## 歌曲字段

`Song` 响应新增以下可选字段，歌曲详情和使用同一序列化器的曲库列表都会返回：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `genre` | `string \| null` | 流派，保留数据库中的空值 |
| `year` | `string \| null` | 年份，使用字符串返回 |
| `trackNumber` | `integer \| null` | 曲目序号，`0` 是有效返回值 |

前端应兼容旧服务未返回字段的情况。编辑时可将空值转为空字符串显示，
曲目序号通过 `value != null` 判断，避免把 `0` 当作缺失值。

## 编辑与回读

1. `GET /api/library/songs/{id}` 获取已有元数据并回填表单。
2. 管理员通过 `PATCH /api/library/songs/{id}/metadata` 提交
   `{"mode":"db_only","patch":{...}}`。
3. 保存成功后重新获取歌曲详情，读取最新值。

最新契约：`GET /api/openapi/json/latest`；本版契约：`GET /api/openapi/json/3.8.1`。
