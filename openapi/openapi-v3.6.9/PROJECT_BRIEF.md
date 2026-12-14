# Project Brief - v3.6.9

## 1) 本版本目标
- 推进“封面治理”第一阶段落地
- 在不引入在线匹配复杂度的前提下，优先解决本地音乐库缺失高质量封面的问题

## 2) 本版本新增
- 新增单曲手动封面上传/删除接口
- 新增媒体项封面来源字段：`coverSource`
- 新增数据字段：
  - `manual_cover_id`
  - `cover_source`
- 封面缓存目录从单目录模式升级为分层目录模式

## 3) 当前封面来源策略
优先级如下：
1. `manual`
2. `embedded`
3. `folder`
4. `remote`
5. `none`

说明：
- 当前真实落地的是 `manual` / `embedded` / `none`
- `folder` / `remote` 为已确认路线，后续迭代推进

## 4) 本版本架构收益
- 解决“只有内嵌封面才能展示海报”的单点缺陷
- 为未来 folder cover 与 remote cover 预留统一治理模型
- 为缓存清理、来源统计、后续迁移提供更合理的目录结构基础

## 5) 后续路线
- v3.7.0：folder cover 自动探测
- 后续：album / artist / playlist 级封面治理
- 更后续：在线封面匹配与抓取
