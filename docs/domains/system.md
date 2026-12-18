---
kind: canonical-domain
status: active
domain: system
truth_for: setup-identity-members-groups-settings
last_reviewed: 2026-12-18
---

# System 领域

## 1. 职责与边界

System 管首启动、部署模式、会话、成员、组织树、项目管理权限、名册导入和设置页。它提供平台身份与产品配置，不拥有 PM、库存或知识库业务规则。

## 2. 当前行为（CURRENT）

- SQLite `app_settings` 单例保存数据模式、身份模式、垂直包、启用模块和初始化时间；无设置时只启动 setup 路由和静态页。
- 首启动可选择演示/真实与匿名/身份，写入配置后以 exit code 42 请求包装脚本重启。
- 身份模式只提供飞书 OAuth 扫码登录；成员权限来自 `feishu_identity` 的 open_id↔memberId 显式映射、项目管理旗标和组长角色。未映射账号建立只读访客会话，不自动建 member，匿名模式仍使用共享写门。
- 会话与业务仓储共用统一 SQLite，服务重启后仍有效（D-096）。会话与 cookie 有效期 30 天，请求命中且剩余不足 15 天时续至当前时间后 30 天并重发 cookie；过期会话不复活。
- 当前统一 schema 为 v4：v3 增加飞书身份映射，v4 增加独立 `ai_settings`。旧业务表不删除；v1/v2/v3 可原地升级，更高未知版本拒绝打开。升级到 v3 时清空旧 PIN 会话，确保一步切换后只能重新走飞书登录；升级 v4 不重复清正常 OAuth 会话。
- AI 配置只走管理员 `/api/system/ai-settings` 与 `/test`。独立表保存 base_url/model/api_key；公开响应只有掩码，`app_settings` 和 `setup/state` 不包含 AI 配置。默认中转站 `http://127.0.0.1:3001`，连接测试由服务端请求 `/v1/models`。
- 登出撤销当前 token；`GET /api/session` 保留未登录时 `200 + session:null` 的探测契约，受保护业务接口返回 401。只读访客可登出，其余写请求统一 403 `READ_ONLY_GUEST`。
- OAuth start/callback 为预登录公开 GET。state 为 32 字节随机值、5 分钟有效、一次性消费，并绑定预登录 cookie 与站内 returnTo；服务端用 v3 token 和 user_info 获取 open_id/name/avatar/tenant_key，不申请部门、日历或 offline scope。
- 租户可用 `FEISHU_TENANT_KEY` 固定，缺省时以首次成功回调记录。`FEISHU_ADMIN_OPEN_IDS` 可把指定 open_id 绑定到名册中唯一的项目管理成员，作为首登初始化；普通未绑定用户不会被提升为管理员。
- 初始化管理员通过上述环境变量完成；名册导入、组长与角色管理仍在设置页。
- 名册支持模板、预览、编辑后导入；叶子组是任务和成员归属候选。
- 设置页可查看部署信息、切换身份模式、结束试驾、管理成员/组；飞书配置等运维向面板收在管理员可见的「开发者」折叠栏。名册导入只处理姓名、年级和组，不再自动授予验收权；PM 验收直接使用成员角色与项目管理旗标。

## 3. 目标结构（TARGET）

- `app_settings` repository/service 已接管产品配置；后续随 system 模块迁移调整物理目录，不再增加配置来源。
- 环境变量仅保留 host、port、数据库路径、反代和秘密等启动属性。
- system 模块提供窄的 `ActorContext`、`SettingsPort`、`MembershipPort`，其他领域不读取完整治理 Store。
- setup、identity、membership、settings 可以在 system 内分 application service，但对外仍是一个领域模块。

## 4. 领域不变式

- 项目管理权限只控制敏感写操作，不授予个人产能视图。
- 飞书 App Secret 只在服务端环境/凭据文件，user_access_token 只在回调流程内存中使用；open_id 不进入公开 Member 投影。
- OAuth state、预登录 cookie 和 returnTo 必须同时校验，授权码不得写入日志或前端存储。
- 有子组的组是汇报节点，不是成员/任务分配候选；叶子组是可分配单元。
- 匿名和身份模式切换不得删除业务数据。

## 5. 跨域接口

- 向所有领域提供当前 actor、是否项目管理员、是否组长等授权判定；PM 通过共享 `canReviewTask` 使用实时成员角色，不另设验收人旗标。
- 向 PM、resources、baseline 提供 season/project/group/member 的只读引用。
- setup 可调用各领域的初始化 use case，但不能直接编排各自 repository。
- deployment status 对 operations 提供 buildId、版本、配置和存储状态等非秘密事实。

## 6. 已知陷阱

- `app_settings` 坏行、旧 schema 或有业务数据但无设置时会 fail-closed；不得用默认值绕过 unclaimed 状态。
- demo→real 在同一 SQLite 事务清空业务事实；artifact 物理文件不在事务内，操作前必须另行备份。
- system 仍通过 god `GovStore` 感知多域结构，需在模块迁移中收窄为 port。
- 管理员 open_id 初始化是宿主配置能力；更换飞书 App 后 open_id 会变化，必须重新绑定，不能按姓名静默合并。

## 7. 未落地差异与 TODO

- `ARCH-UNIFY`：继续建立 Actor/Clock/事务 port，并把 system 从 god Store 拆成 application services。
- 身份模式是否长期保留双模式不在 D-090 中重新拍板；迁移先保持当前产品行为。
