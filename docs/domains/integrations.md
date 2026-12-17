---
kind: canonical-domain
status: active
domain: integrations
truth_for: feishu-bitable-read-only-integration
last_reviewed: 2026-12-17
---

# Integrations 领域

## 1. 职责与边界

当前唯一生产集成实现是 `modules/integrations` 内的飞书 Bitable 只读任务镜像。飞书拥有任务业务事实；TeamHub 只把外部记录归一化为 PM 读模型并写入本地最近镜像，不恢复旧三包，不新建通用事件总线，不在本阶段接报销或 OCR 写回。

## 2. 当前结构（CURRENT）

- `feishu-client.ts`：内存缓存 `tenant_access_token`，提前刷新、singleflight、401 强制刷新一次；Bitable 按 `page_token/has_more` 完整分页，处理超时及有限 429/5xx 重试。错误只保留安全 HTTP/API code，不带远端响应正文。
- `task-mapper.ts`：显式映射 `TeamHubID/标题/组/负责人/协作人/状态/开始日期/结束日期/验收人/赛季/优先级/依赖/备注`，日期按 Asia/Shanghai 转 DateKey。未知组、未知状态、反向日期、未知/歧义人员均产生可见 issue。
- `sqlite-task-mirror.ts`：v2 新表 `feishu_task_mirror`、`feishu_task_sync_state`、`feishu_task_sync_issues`。网络在事务外，完整快照在短事务中 upsert/tombstone/state/issues；v1 打开时只补表，不删除旧 `tasks` 存档。
- `feishu-task-source.ts`：实现 contracts `TaskSource` 与同步作业。HTTP 装配不带 remote reader；`application/workflows/feishu-worker.ts` 才组合真实 client，避免 GET 触网。
- `worker.ts`：薄 CLI，支持 `--once=tasks`。根命令 `npm run sync:feishu` 输出 fetched/upserted/unchanged/tombstoned/issues/durationMs，失败输出安全错误码。

## 3. 配置与秘密边界

- `FEISHU_APP_ID` / `FEISHU_APP_SECRET` 只从环境或 `~/.config/teamhub/feishu.env` 读取；tenant token 只在进程内存。它们不得进入源码、SQLite、响应、同步统计或日志。
- `FEISHU_BASE_APP_TOKEN`、`FEISHU_TASK_TABLE_ID`、`FEISHU_TENANT_ORIGIN` 是非秘密部署配置；缺省值仅指向已拍板的沙箱。`TEAMHUB_DB_FILE` 必须显式指向开发/测试库，生产启停与定时配置属于 ops，不在代码任务中执行。
- 镜像 raw payload 仅供内部对账，API 只输出 normalized task 与安全 source state；`setup/state` 不包含任何飞书凭据。

## 4. 一致性与失败语义

- 只有完整分页成功才提交快照；失败保留 last-known-good，不自动读旧 `tasks`，不双写。
- 以 `TeamHubID` 保留旧任务 ID，以 `recordId` 定位飞书记录和编辑链接。缺失只在完整成功后 tombstone；无效记录保留已有镜像并标 degraded。
- contentHash 同时覆盖原始记录和稳定的归一化业务字段（排除观测时间），使 mapper 修正能生效且重复同步幂等。
- 多人验收人完整保留在 `feishu.reviewerIds`；只有单一验收人时才投影旧 `reviewedBy`，不静默取第一人。

## 5. 不在当前范围

AI 配置页、飞书报销表、附件/OCR worker、自动定时 systemd 配置、物理删除旧数据、旧任务写接口兼容 adapter 均不在本阶段。Hermes/库存等历史设计不得复用任务只读写口。
