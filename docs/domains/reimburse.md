---
kind: canonical-domain
status: active
domain: reimburse
truth_for: desktop-reimbursement-intake-review-and-feishu-writeback
last_reviewed: 2026-12-18
---
# Reimburse 领域

## 1. 职责与边界

TeamHub 是 PC 录入薄壳与核对工作台，飞书「报销台账」是唯一主账。用户批量上传混杂的电子发票、付款截图，服务器解析/OCR 后形成候选；用户仍在原「核对并建单」双原件预览和表单中确认。确认只写飞书，不创建或更新本地 `reimburse_entries`，不再提供本地审批、打款、批次或导出工作流。

## 2. 两个独立上传入口

- 「批量导入」沿用既有规则：PDF/OFD/XML/JPG/JPEG/PNG/ZIP，单文件 20MB、单次 50 文件；服务端解析并按金额生成唯一高置信配对，重复或不确定项进入待定。
- 「AI 自动分组」是独立按钮和独立上传端点，不与批量导入合并。它读取全队共享的 `ai_settings`，对发票票面/OCR 文本补全发票号、开票日期、销售方、价税合计、明细与票种，再按金额和已解析日期形成核对候选。确定性解析字段优先，AI 只补空缺。
- 未配置 model 或 api_key 时，按钮显示「去设置 → AI 发票识别配置」的明确提示，服务端也以 409 `AI_NOT_CONFIGURED` 拒绝，且不创建导入作业。付款截图不发送给 AI；模型只接收截断后的解析文本，不接收原始附件。
- `infrastructure/invoice-ai.ts` 是 TeamHub AI 作业与飞书表单 OCR worker 的共同字段合并边界，两个入口不各自实现一套抽取规则。

## 3. 核对与飞书写回

- 保留 `reimburse_import_jobs` 作为可恢复的短期作业元数据，文件字节进入私有导入区；它不是报销主账。关闭弹窗、刷新、失败重试不丢候选。30 天到期清理只针对导入字节。
- 确认时先写入事由、金额(申报)、支出类型、实际物资名称、发票类型、发票号、开票日期、销售方、价税合计、票面明细、提交人、批次、状态、差异、匹配状态，再上传发票附件和付款截图到 drive，最后挂到飞书记录。
- 默认目标为沙箱 Base `HtUjbLyuea1EOnsaV3FcqtIonGg` / 表 `tblvDbu8dzbJsInn`，可用既有非秘密 env 覆盖。附件上传使用 `drive/v1/medias/upload_all`，`parent_type=bitable_file`，带真实字节 size；附件字段写 `[{file_token}]`。
- 记录创建成功后立即把 recordId 存到对应候选，逐个 attachment token 也持久化。任一步失败返回 502 `FEISHU_REIMBURSE_WRITE_FAILED`，候选、原件和已上传 token 保留；重试复用 recordId 与 token，不重复建记录或重传已成功附件。
- 已成功候选以 `clientRequestId` 保证同请求重放幂等。失败候选刷新页面后可用新的 clientRequestId 重试，并可修改表单后更新同一飞书记录；确认成功后换请求 ID 则冲突。

## 4. AI 全局连接配置

- `GET/PUT /api/system/ai-settings` 与 `POST /api/system/ai-settings/test` 允许 projectManager 或 groupAdmin，全队共享一份；普通成员和只读访客 403。
- base_url、model、api_key 存独立 `ai_settings`，不进入 `app_settings`、setup/state、响应或日志。GET/PUT 只返回掩码；apiKey 缺省保留、空串清除、非空替换。
- 测试连接由服务器请求中转站 `/v1/models`，成功返回可用模型，失败返回清楚的 `AI_CONNECTION_FAILED`，不回显 key。默认中转站为 `http://127.0.0.1:3001`。

## 5. 飞书表单 worker

`npm run sync:reimburse` 保留给飞书表单新记录做 OCR 与专用字段回写，继续执行附件下载、指纹重放、回写前重读和失败可见。它与 TeamHub AI 自动分组共用解析和 AI 合并函数；worker 不写 TeamHub 报销主账。

## 6. 隐私与旧数据留档

- 导入原件只供上传人及既有财务读者链在核对期读取；不生成公开静态 URL。原始发票文本、付款截图文本、AI key、飞书 secret/token 不写日志。
- 本地旧 `reimburse_entries` 等表只作离线存档，运行时不再读入页面或全局搜索，不改旧表结构、不物理删除。当前报告所称旧 5 条不自动迁入沙箱；迁移前由用户从停服备份的离线副本确认条目、批次和 evidence 字节，再另行拍板导入映射。开发、测试只能使用临时库。
- 删除的是本地主账代码入口及对应过时测试，不是删除历史数据。生产备份、停服、部署、真实飞书写回验收均属于另行授权的运维/验收动作。
