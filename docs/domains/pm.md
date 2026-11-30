---
kind: canonical-domain
status: active
domain: pm
truth_for: projects-tasks-dependencies-needs-claims-and-project-views
last_reviewed: 2026-11-30
---

# PM 领域

## 1. 职责与边界

PM 管赛季项目中的 Task、Dependency、Need、挂单认领、指派、搭档、完成验收和依赖图投影。它围任务运转；成员只作为事实卡片里的对接者和操作凭证。

## 2. 当前行为（CURRENT）

- Project 由 `projects` 表持久化；`GET /api/projects` 返回成员可读的项目列表，`POST /api/projects` 与 `PUT /api/projects/:id` 仅项目管理员写入。设置页「项目」提供新建/编辑表单，开始日期必填、结束日期可留空表示至今；两者都有值时结束日期不得早于开始日期。
- 导航第五页「日历」随 `pm-core` 开关，默认是当月日粒度月视图，也可切到项目与当前赛季基准线的只读时间轴；视图偏好保存在本机 `localStorage`，与时间轴原有的月/周刻度切换彼此独立。月视图是周一开头的 6×7 网格，支持上月、下月与回到今天；项目按开始日到结束日的闭区间逐周铺横条，跨周截断保留连续端，结束日期为空时画到今天并标记「至今」。同一周按开始日升序、结束日降序、名称升序稳定排 lane，最多画 3 道，其余收进周尾 `+N` 并在 hover 名单完整列出；开始日期为空的项目不画条，只列入「未定开始」区。时间轴月视图覆盖 active 赛季完整月（无 active 赛季时回退为今天前 6 个月至后 5 个月），周视图覆盖今天前 3 周至后 4 周，共 8 个 ISO 周，并保留赛季阶段带、基准线、里程碑与今天标记。月视图不呈现里程碑节点；点击项目或时间轴里程碑只打开同一只读抽屉，不提供按人筛选、统计或日历写操作。
- Task 有待启动、进行中、卡住、完成、搁置等状态，支持 owner、group、robotTarget、里程碑和投资属性。
- Dependency 是确认后才参与归因的有向边；Need 归到 provider group，不被转换为对个人派单。
- API 已支持任务/依赖/Need 创建、状态流转、依赖豁免、任务认领/指派/退池/搭档、跨组确认、完成和复核。
- 挂单允许无 owner；认领即生效。直接指派要求理由并在事实时间线留痕。
- 进行中且有当前完成人的任务可由本人或本组组长退回任务池（`POST /api/tasks/:taskId/release`），理由可选；退回后 `ownerId=null`、`status=pending`，保留任务结构与进度事实，清理当前认领/指派字段，状态 transition 与 released 归属事件在同一次 SQLite 更新中落库。
- Task 以追加式 `ownershipEvents` 分别记录 claimed/assigned/released 归属事实；历任完成人由 contracts 纯函数按首次接任顺序去重、排除当前完成人，`GET /api/tasks` 以 `previousOwnerIds` 读模型附加，不落盘维护该数组。任务池卡与任务事实卡只显示“曾经执行”名单，不做按人统计。
- 跨组认领由依赖/门结构判定风险，并可要求本组搭档；不建立个人能力排行榜。
- 依赖图和阻塞归因从 contracts 纯函数派生；第三方读视图不暴露 `confirmedBy`。
- 首页默认显示本人承担的进行中任务，右上角“个人 / 全队”滑块切换范围；无登录身份时显示全队。所有登录成员均可创建自己的任务、查看全队任务和历史；按标题、说明及历史内容搜索，按小组和状态筛选，切换范围保留筛选条件。完成后任务移出进行中列表，已打开的详情继续显示，可切换待验收或全部查询。首页不再提供周切换、备位池或待认领表，不提供他人筛选或个人统计。
- Task 的可选 `weekLinks` 只记录 `weekKey/linkedAt/linkedBy`。周按 Asia/Shanghai 的 ISO 周一至周日计算；`GET /api/tasks` 返回服务器 `currentWeek`，前端与写入校验共用时间口径。不建 Week 表，不增加个人截止日期。
- 自建任务复用 `POST /api/weeks/:weekKey/tasks`，固定 owner 和 createdBy 为登录人，创建后即为进行中；一次保存任务、认领事实、本周关联与 created 历史。请求不接受伪造作者、验收和历史字段。
- 首页任务可切换卡片/清单，布局选择仅保存本机；清单只是同一筛选结果的紧凑只读投影，点击标题仍打开原详情。卡片仍可选 2/3/4 列。
- `POST /api/tasks/:taskId/weeks` 仅允许本人将未完成任务延续到当前周；重复关联幂等。历史周不可补写，未来周不可计划。退池保留周关联，再次认领不覆盖原关联时间。
- 自建/周任务推进、完成仅限登录的当前承担者；作者通过 `POST /api/tasks/:taskId/edit` 修改标题、说明和排期。周任务与非周任务共用验收规则：任务为 done 且尚未通过时，创建人、任意 `groupAdmin`（不比较任务组）或 `projectManager` 可通过/打回；创建人=负责人=完成人也可自验，仅负责人、仅完成人或普通成员无验收权。两种结果均必填单行验收说明，已通过后再次操作返回 409，不能覆盖既有结论。
- 完成时间依次取 completedAt、最后一次 done transition、done 任务的 updatedAt；2026-11-30 前完成的旧任务只派生为已验收，不回填验收人。打回必须填写原因并回到 inProgress，重新完成清除当前验收字段；内容修改清除当前验收结论，done 任务回到待验收。创建、内容修改、通过/退回记录在追加式 activity 中，两种验收结果都记录操作者与说明；旧 reviewersChanged/activity.reviewerIds 仅作只读兼容。进度保留 transitions，自动持久化，无需手动归档。
- 编辑提交 expectedRevision，SQLite 事务内核对 revision 后更新内容和历史；完成/验收同步提升版本。验收核对实时名册、状态与已通过结论，避免并发覆盖。

## 3. 当前结构与边界

- contracts 位于 `domains/tasks/`，周计算、视图分桶与验收规则由 `week.ts` 和 model/policies 共享。
- server 位于 `modules/tasks/`，路由负责解析和鉴权，TasksService 执行业务规则，统一 SQLite repository 持久化；内存实现只供测试。
- console 的首页复用 `features/pm/week/` 任务卡，提供卡片/清单两种展示；卡片可选 2/3/4 列，默认 3 列，窄屏自动降列。清单不改变筛选、数据或任务操作。点击任务使用与新建任务相同的居中弹窗查看详情。`TaskEditor.tsx` 只编辑标题、说明与排期；验收面板复用 contracts 的 `canReviewTask`，并同显任务组与操作者组。WorkbenchPage 展示个人或全队任务，范围筛选由 contracts 的 `selectTeamTasks` 统一处理，API 与 hooks 保持 PM 单源。
- 总览子组件承接倒计时、本车/赛季进度、六阶段和基准线；项目默认全赛季三列看板，保留依赖图与全局任务池。搁置任务不计入进行中列，可在依赖图查看。队伍近况规划页展示只读基准线小组件。
- baseline、checklist、resources 连接使用显式 ID 引用和应用层编排；视觉组合不替代领域边界治理（ARC-DEC-005）。

## 4. 领域不变式

- Task 永不增加个人 `dueDate`；时间压力只能由里程碑、门或欠条表达。
- owner/claimer/reviewer 是事实，不得按人计数、排名或形成产能画像。
- 卡住原因来自 Dependency/Need，不在 Task 上重复存 `blockedBy` 文本。
- AI 建议边在人工确认前不参与阻塞归因。
- 没有结构依据时派生应沉默，不能猜谁拖慢了项目。

## 5. 跨域接口

- baseline 以 `Task.milestoneId` 挂接里程碑，并读取任务状态计算漂移。
- checklist 在过门时提供 pending 项门禁。
- resources/schedule 通过 `holderTaskId` 读取任务依赖位置，派生接力建议。
- knowledge 可与 Task/Issue 建结构引用，但相似召回不能写回任务事实。
- artifacts 作为任务证据或版本引用；二进制由 artifact 域管理。

## 6. 已知陷阱

- 周任务档案保存关联与最新结果，不能据此生成周末状态快照或个人完成量。
- 项目页原有任务池与依赖功能保留；首页提供个人/全队任务，旧周关联不限制任务查询和验收。
- 验收权来自创建人、实时组长角色和 PM 旗标，不从旧 reviewerIds 或年级猜验收人；不建设画像和产能比较（ARC-DEF-003）。
- 历史文档中关于 freeIdle、程序大组领任务、甘特和 InMemory/File Store 的说明已过时。

## 7. 未落地差异与 TODO

- `GOV-REPORT`：项目级汇报，只允许项目/组/资源结构维度。
- `DEPGRAPH-AI-AUTODRAW`：仅生成可编辑草图，确认前不得写入 live Dependency。
- 队伍近况目前仅为规划区，未实现动态发布、链接存储或社区后端。
