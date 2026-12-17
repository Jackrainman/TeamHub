---
kind: canonical-domain
status: active
domain: pm
truth_for: feishu-backed-read-only-tasks-and-calendar
last_reviewed: 2026-12-17
---

# PM 领域

## 1. 职责与边界

飞书「任务」Bitable 是任务唯一真相与唯一编辑入口。TeamHub PM 只提供最近镜像的查询、筛选、日历、搜索与 CSV 投影，不再拥有任务创建、认领、排期、完成或验收工作流。成员与组仍由 TeamHub system 提供，只用于镜像字段映射和事实展示。

## 2. 当前行为（CURRENT）

- `GET /api/tasks` 只读 `feishu_task_mirror`，支持 `q` 与 `scope=mine|team`，响应保留 `tasks/currentWeek/today`，并增加 `source={kind,label,lastAttemptAt,lastSuccessAt,status,recordCount,issueCount,stale}`。页面显示「数据来源：飞书 · 同步于 HH:MM」；失败或陈旧镜像不会自动回退旧 `tasks` 表。
- `FeishuBitableSource` 实现 contracts 的只读 `TaskSource`。HTTP GET 不访问飞书；首页、右侧栏、月历、团队排期、全局搜索、任务 CSV 和删组占用检查均经同一 source 读取。
- 任务卡与详情提供「去飞书编辑」，链接包含当前 `recordId`。赛季、优先级、依赖、多人验收人保存在只读 `feishu` meta；`observedTiming=true` 表示镜像观测时间不是业务完成/验收历史，不能据此自动验收或伪造 transitions/activity/weekLinks。
- `TeamHubID` 是旧任务 ID 与镜像记录的映射键；镜像行另存 `recordId/contentHash/rawPayload/normalizedPayload/sourceModifiedAt/syncedAt/tombstonedAt`。旧 `tasks` 表只作存档，运行时无写入者。
- 同步先完整读取所有分页并归一化，再在单个短 SQLite 事务中提交。任一网络/分页失败保留完整 last-known-good 镜像和 `lastSuccessAt`；完整成功后才对缺失记录打 tombstone。字段错误保留旧行并标 `degraded`。重复同步不推进 `updatedAt`。
- 手动同步命令：`TEAMHUB_DB_FILE=<开发或测试库> npm run sync:feishu`。凭据来自进程 env 或 `~/.config/teamhub/feishu.env`；secret 与 tenant token 不进库、日志或 API。Base/table/tenant 可用 `FEISHU_BASE_APP_TOKEN`、`FEISHU_TASK_TABLE_ID`、`FEISHU_TENANT_ORIGIN` 覆盖。
- 9 条旧写 URL 均返回 `403 {code:"TASK_SOURCE_READONLY"}`，包括未登录请求；请求不解析旧写 payload，也不改镜像或旧表。

## 3. 页面与读模型

- 首页保留个人/全队、搜索、组、状态与列数筛选；右侧栏保留范围、状态、分组和时间分桶。月历保留跨周任务条、未排期任务与详情；团队排期保留 A/B 矩阵、展开和本地视图偏好。
- 新建、编辑、拖拽改期、加周、认领、状态流转、完成、验收及其表单/mutation 已删除。飞书最新记录不是历史账本，详情只展示真实存在的历史字段。
- `TaskSchema` 主体不变；`TaskWithMetaSchema` 增加可选 `feishu` 只读元数据。优先级不冒充 `intrinsicComplexity`，依赖不自动推导 blocked。

## 4. 领域不变式

- 飞书单写者；禁止双写、legacy fallback、隐藏管理员写口或 GET 实时回源。
- 同步失败不清空镜像，不把同步时间冒充完成/验收时间，不按姓名之外的神秘规则猜身份；重名或未知人员进入同步 issue。
- 人名只在任务事实卡与既有只读排期矩阵中展示，不新增个人绩效、产能或速度统计。
- 旧 `tasks` 与 reimburse 数据不物理删除；本阶段不改报销、AI 设置或 OCR worker。

## 5. 测试边界

- server 负测试覆盖 9 写口 403、第二页/抓取失败镜像不变、删除 tombstone、无效新值保留旧行、重复同步幂等和秘密不出现在响应。
- console 与注册 E2E 使用镜像 seed，不再 POST 创建任务；浏览器断言无新建/拖拽/验收入口、飞书链接正确、任务 POST 为 0。
