# COVER_ART_STRATEGY.md

## 1) 背景
当前项目的封面能力主要依赖音频文件内嵌元数据（embedded cover）：
- 扫描音频文件
- 从元数据中提取封面
- 写入本地缓存
- `MediaFile.cover_id` 指向缓存图

该方案可作为基础能力，但不足以支撑“对标 Emby 的音乐中心”目标。实际用户场景中，很多本地音乐文件：
- 没有内嵌封面
- 内嵌封面质量较低
- 封面分辨率过小
- 用户希望手动替换为更理想的海报

因此，需要将“单一封面来源”升级为“多来源封面治理体系”。

---

## 2) 产品决策（已确认）
### 2.1 封面来源优先级
后续封面来源按以下优先级生效：
1. `manual_upload`：用户手动上传封面
2. `embedded`：音频文件内嵌封面
3. `folder`：音乐文件所在目录中的封面文件
4. `remote_matched`：在线匹配结果（后续阶段再做）
5. `none`

### 2.2 迭代策略
- **当前优先做：**
  1. 手动上传封面
  2. 封面来源字段治理
  3. 封面缓存目录分类治理
  4. 文件夹封面探测能力
- **明确后做：**
  - 在线封面获取 / 在线匹配（remote matched）

原因：
- 手动上传最稳定，最符合本地音乐库实际需求
- 文件夹封面探测命中率高，且不依赖外部网络
- 在线匹配复杂度高，涉及匹配准确率、外部依赖、限流、来源稳定性等问题，适合后续阶段推进

---

## 3) 数据模型建议
当前 `MediaFile` 仅有：
- `cover_id`

该设计无法表达“来源”和“用户覆盖关系”。

建议新增字段：
- `cover_source`：`manual | embedded | folder | remote | none`
- `manual_cover_id`：用户手动上传封面时记录的缓存 ID

显示优先级建议：
1. 若存在 `manual_cover_id`，则返回手动封面
2. 否则使用 `cover_id`
3. 若均为空，则返回空

说明：
- 该方案对现有系统侵入较小
- 未来可平滑扩展 album/artist/playlist 级封面治理

---

## 4) 缓存目录治理建议
当前所有封面缓存都放在同一目录，不利于后续维护、清理与来源区分。

建议重构为分层目录结构：

```text
cache/covers/
  manual/
    songs/
    albums/
    artists/
    playlists/
  embedded/
    songs/
  folder/
    songs/
  remote/
    songs/
    albums/
    artists/
```

### 设计原则
- **按来源分类**：manual / embedded / folder / remote
- **按实体分类**：songs / albums / artists / playlists
- **文件名仍使用 hash 去重**，避免重复存储
- 后续清理、统计、迁移时更容易处理

### 当前阶段最小落地建议
第一阶段先实现：
- `manual/songs/`
- `embedded/songs/`
- `folder/songs/`

后续若 album / artist / playlist 级封面上传落地，再继续补子目录。

---

## 5) 建议的接口设计（第一阶段）
### 单曲封面手动上传
- `POST /api/library/songs/{id}/cover`
  - 上传/替换歌曲封面
  - 写入 `manual/songs/`
  - 更新 `manual_cover_id`
  - `cover_source` 设为 `manual`

### 单曲手动封面删除
- `DELETE /api/library/songs/{id}/cover`
  - 删除手动覆盖关系（必要时决定是否删除物理文件）
  - 回退到自动来源：
    - embedded
    - folder
    - none

### 单曲详情返回增强
建议在返回结构中增加：
- `coverSource`
- `coverUrl`
- （可选）`hasManualCover`

---

## 6) 文件夹封面探测建议（第二阶段）
当音频文件没有 embedded cover 时，扫描时尝试在歌曲所在目录查找：
- `cover.jpg`
- `cover.png`
- `folder.jpg`
- `folder.png`
- （必要时可扩展 `album.jpg`）

若命中：
- 存入 `folder/songs/`
- 记录 `cover_source=folder`
- 写入 `cover_id`

说明：
- folder cover 适合本地音乐目录整理场景
- 该能力不依赖外部网络，收益较高

---

## 7) 在线封面获取策略（后续阶段）
当前明确不优先实现在线获取。

后续如需推进，可考虑：
- MusicBrainz / Cover Art Archive
- Discogs
- Last.fm

但要额外处理：
- 匹配准确率
- 限流与缓存
- 网络失败降级
- 来源标注与用户手动覆盖冲突

因此，在线获取应置于手动上传与 folder cover 之后。

---

## 8) 推荐实施顺序
### v3.6.9（建议）
- 增加 `cover_source`
- 增加 `manual_cover_id`
- 重构缓存目录分类
- 落地单曲手动上传/删除封面接口
- 返回 `coverSource`
- 更新 OpenAPI 三件套

### v3.7.0（建议）
- 增加 folder cover 探测
- 扫描逻辑支持自动回填 `cover_source=folder`
- 增强缺失封面统计

### 后续版本
- album / artist / playlist 级封面治理
- 在线封面匹配与补全

---

## 9) 决策结论（与你确认）
已确认以下方向：
- 在线封面获取**后续再做**，当前不优先
- 优先推进**手动上传封面**
- 必须引入**封面来源字段**
- 必须同步进行**封面缓存目录分类治理**
- 当前缓存“全部堆在一个目录”不合理，后续要调整为按来源/实体分层

这份文档作为后续封面能力开发的设计基线。
