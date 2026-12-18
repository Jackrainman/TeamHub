---
kind: canonical-domain
status: active
domain: integrations
truth_for: feishu-bitable-tasks-and-reimburse-ocr
last_reviewed: 2026-12-18
---
# Integrations 领域

## 1. 职责与边界

飞书拥有任务与报销主账。任务仍只读：TeamHub 把外部记录归一化为 PM 读模型并保存最近镜像，不恢复旧任务三包。TeamHub 报销页承担 PC 批量上传、可选 AI 分组与人工核对，确认后直接创建飞书记录并上传/挂载发票与付款截图；独立 worker 继续处理飞书表单新记录。两条路径都不写旧报销主账。

## 2. 当前结构（CURRENT）

- `feishu-client.ts`：内存缓存 `tenant_access_token`，提前刷新、singleflight、401 强制刷新一次；Bitable 完整分页，支持记录 GET/POST/PUT、drive media 下载和 `medias/upload_all` 上传，处理超时及有限 429/5xx 重试。空台账的 `items:null` 是合法空页。错误只保留安全 HTTP/API code，不带远端响应正文。
- `task-mapper.ts` / `sqlite-task-mirror.ts` / `feishu-task-source.ts`：维持任务显式映射、完整快照 upsert/tombstone、未知组/人/状态等可见 issue，HTTP 装配不带 remote reader。
- `application/workflows/feishu-reimburse-worker.ts`：筛选有发票附件且状态为「待识别」或尚未提取的记录，复用 `infrastructure/invoice-document-parser.ts` 的 XML/OFD/PDF/图片解析；确定性字段不全且已配置 AI 时，走 OpenAI 兼容 JSON 抽取。回写前重读并核对指纹，防止覆盖同时编辑。
- 报销只回写发票号、开票日期、销售方、价税合计、票面明细、差异、匹配状态、状态及 OCR 观测字段，不改申报金额/提交人/附件。金额以整数分比较，差异 = 价税合计 − 申报金额；0 为「已匹配」，非 0 为「差异」，缺总额为「待人工」。
- `worker.ts`：支持 `--once=tasks` 与 `--once=reimburse`。根命令 `npm run sync:reimburse` 使用独立 `TEAMHUB_DB_FILE` 和 `FEISHU_REIMBURSE_TABLE_ID`，输出 scanned/processed/succeeded/failed/skipped，不输出凭据或附件内容。

## 3. 配置与秘密边界

- `FEISHU_APP_ID` / `FEISHU_APP_SECRET` 只从环境或 `~/.config/teamhub/feishu.env` 读取；tenant/user access token 只在进程内存，不进入源码、SQLite、响应、统计或日志。
- `FEISHU_BASE_APP_TOKEN`、`FEISHU_TASK_TABLE_ID`、`FEISHU_REIMBURSE_TABLE_ID`、`FEISHU_TENANT_ORIGIN` 是非秘密部署配置，缺省指向已拍板沙箱。
- 发票只在单次处理的临时目录保存，权限 0600，成功/失败均在 finally 删除；不复制到 TeamHub 附件库，不长期保存。单附件上限 20 MiB；当前一条报销只支持一张发票，多附件显式转待人工。
- AI 的 base_url/model/key 存独立 `ai_settings` 表（schema v4），绝不进入 `app_settings`、setup/state 或日志；只有服务端 AI client 可读完整 key，HTTP 响应只有掩码，projectManager 或 groupAdmin 可读写/测试，普通成员 403。默认 base_url 为 `http://127.0.0.1:3001`。

## 4. 一致性与失败语义

- 任务只有完整分页成功才提交快照；失败保留 last-known-good，不自动读旧 `tasks`，不双写。
- OCR 以 recordId + file token + size + 申报金额 + parser 版本生成 SHA-256 指纹，相同结果重放跳过；附件变化会重新处理。解析/下载/AI 失败写「待人工」和稳定 OCR错误码，worker 汇总 failed，不把原始异常或秘密写到飞书。
- 可选 AI 只接收解析后的发票文本（最多 24000 字符），不上传原始附件或付款截图；AI 失败不伪造字段，保留人工处理路径。
- TeamHub 确认写回逐段保存 recordId 与附件 token，失败保留候选和导入原件；重试复用远端记录，不重复创建。旧本地报销条目不进入搜索，也不作为失败回退账。

## 5. 不在当前范围

旧报销本地主账页面和写口已退场，短期导入作业仍用于核对与失败恢复；旧任务写接口仍 403。自动定时 systemd、生产部署、旧数据物理删除、一张报销对应多张发票的聚合均不在本阶段。Hermes/库存等历史设计不得复用任务只读写口。
