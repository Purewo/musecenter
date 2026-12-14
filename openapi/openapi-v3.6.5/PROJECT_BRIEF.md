# Project Brief - v3.6.5

## 1) 项目目标
- 对标 Emby 的音乐中心后端（家庭/个人场景）
- 核心目标：稳定、可管理、可观测、可维护
- 非目标（当前阶段）：大众推荐系统、实时新歌抓取

## 2) 架构原则
- 仅后端职责：API、任务、监控数据面、存储适配、数据治理
- 后台 UI 不在本仓范围（由前端负责）
- 契约驱动：每次接口改动必须新建 OpenAPI 版本 + FRONTEND_GUIDE

## 3) 当前进度
- 已完成 OpenAPI 分发接口：json/doc/versions
- 已完成项目总览分发接口：project/latest|{version}
- 已建立项目文档体系：README、PROJECT_PROGRESS、DEV_PITFALLS、ARCHITECTURE_ROADMAP

## 4) 里程碑规划
- M1 地基收敛：结构治理、契约一致性、基础验收闭环
- M2 核心能力：元数据编辑、扫描任务可控化、播放会话管理
- M3 可观测增强：监控数据 API、审计与错误聚合、库健康检查
- M4 高阶能力：多端一致性与家庭策略

## 5) 验收标准
- 本地：`http://localhost:5003`
- 公网（Lucky）：`https://pw.pioneer.fan:83`
- 公网验收优先级更高


## 6) 本版本治理更新
- Auth 接口标记为 pending，避免误调用。
- 统一搜索路径兼容口径。
- 发布流程三件套门禁正式启用。


## 7) 本版本新增（可观测数据面）
- 已开放后端监控数据接口：health/library/storage 三类 summary。
- 目标是为前端后台页提供稳定数据源，不在后端内实现 UI。


## 8) 本版本新增（排障能力）
- 增加错误事件聚合接口 `/ops/errors/recent`，提升前端联调定位效率。
