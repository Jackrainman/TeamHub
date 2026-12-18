const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../../..');
async function load(relative) { return import(pathToFileURL(path.join(ROOT, relative)).href); }
function feishuTestFetcher(input, init) {
  const url = String(input instanceof Request ? input.url : input);
  if (url === 'https://accounts.feishu.cn/oauth/v3/token') {
    const code = new URLSearchParams(String(init?.body)).get('code') ?? '';
    return Promise.resolve(Response.json({ access_token: `uat_${code}`, token_type: 'Bearer' }));
  }
  if (url === 'https://open.feishu.cn/open-apis/authen/v1/user_info') {
    const username = init.headers.authorization.replace('Bearer uat_', '');
    return Promise.resolve(Response.json({ data: {
      open_id: `ou_${username}`, name: username, avatar_url: 'https://example.invalid/avatar.png', tenant_key: 'tenant_test',
    } }));
  }
  return Promise.resolve(new Response('not found', { status: 404 }));
}
async function startV1Server(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'teamhub-v1-e2e-'));
  const databasePath = path.join(root, 'teamhub.sqlite');
  const evidenceDir = path.join(root, 'evidence');
  const { openV1Database } = await load('apps/hub-server/dist/store/v1-database.js');
  const { GroupSchema, MemberSchema } = await load('apps/hub-contracts/dist/index.js');
  const { createSystemModule } = await load('apps/hub-server/dist/modules/system/public.js');
  const { buildHubServer } = await load('apps/hub-server/dist/server.js');
  const database = openV1Database(databasePath);
  database.initialize({ dataMode: 'real', identityMode: 'identity' }, new Date('2026-11-17T04:00:00.000Z'));
  const group = GroupSchema.parse({ id: 'grp-v1-1', name: '电路', kind: 'custom' });
  const members = [
    { id: 'member-v1-1', displayName: 'owner', grade: 'junior', projectManager: false },
    { id: 'member-v1-2', displayName: 'reviewer', grade: 'senior', projectManager: false },
    { id: 'member-v1-3', displayName: 'newbie', grade: 'freshman', projectManager: false },
    { id: 'member-v1-4', displayName: 'admin', grade: 'senior', projectManager: true },
  ].map(member => MemberSchema.parse({
    ...member, role: 'member', groupId: group.id, updatedAt: '2026-11-17T04:00:00.000Z',
  }));
  database.db.tx(() => {
    database.db.insertRow('groups', group.id, group);
    for (const member of members) {
      database.db.insertRow('members', member.id, member);
      database.db.insertRow('feishu_identity', `cli_test:ou_${member.displayName}`, {
        appId: 'cli_test', tenantKey: 'tenant_test', openId: `ou_${member.displayName}`,
        memberId: member.id, displayName: member.displayName, linkedAt: '2026-11-17T04:00:00.000Z',
      });
    }
  });
  const settings = createSystemModule(database.db).publicApi;
  const reimburseWrites = [];
  const reimburseRecords = new Map();
  const previousEvidence = process.env.TEAMHUB_EVIDENCE_FILES_DIR;
  process.env.TEAMHUB_EVIDENCE_FILES_DIR = evidenceDir;
  const app = buildHubServer({
    database, consoleDistDir: path.join(ROOT, 'apps/hub-console/dist'),
    feishuAuth: {
      appId: 'cli_test', appSecret: 'test-only-secret', redirectUri: 'http://localhost/api/auth/feishu/callback',
      tenantKey: 'tenant_test', adminOpenIds: ['ou_admin'], fetcher: feishuTestFetcher,
    },
    ai: options.ai ? { fetcher: async (input, init) => {
      if (String(input).endsWith('/v1/chat/completions')) {
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          invoiceNo: '22345678901234567890', invoiceType: 'vatOrdinary', invoiceDate: '2026-11-20',
          seller: 'AI E2E 商店', totalAmountFen: 3680,
          items: [{ name: 'AI E2E 采购物料', quantity: 1, amountFen: 3680 }],
        }) } }] });
      }
      return Response.json({ data: [{ id: 'model-a' }, { id: 'model-b' }] });
    } } : undefined,
    reimburse: { remote: {
      createReimburseRecord: async fields => {
        const recordId = `rec-e2e-${reimburseWrites.length + 1}`;
        reimburseWrites.push({ action: 'create', recordId, fields });
        reimburseRecords.set(recordId, { ...fields });
        return recordId;
      },
      updateReimburseRecord: async (recordId, fields) => {
        reimburseWrites.push({ action: 'update', recordId, fields });
        reimburseRecords.set(recordId, { ...fields });
      },
      getReimburseRecord: async recordId => ({ record_id: recordId, fields: reimburseRecords.get(recordId) }),
      uploadReimburseAttachment: async file => `token-e2e-${file.name}`,
    } },
  });
  const ids = { groupId: settings.listGroups()[0].id };
  for (const name of ['admin', 'owner', 'reviewer', 'newbie']) ids[name] = settings.listMembers().find(member => member.displayName === name).id;
  async function sessionCookie(username) {
    const start = await app.inject({ method: 'GET', url: '/api/auth/feishu/start?returnTo=%2F' });
    assert.equal(start.statusCode, 302, start.body);
    const state = new URL(start.headers.location).searchParams.get('state');
    const startCookies = Array.isArray(start.headers['set-cookie']) ? start.headers['set-cookie'] : [start.headers['set-cookie']];
    const oauthCookie = startCookies.find(cookie => cookie.startsWith('teamhub_oauth=')).split(';')[0];
    const login = await app.inject({ method: 'GET', url: `/api/auth/feishu/callback?code=${username}&state=${state}`, headers: { cookie: oauthCookie } });
    assert.equal(login.statusCode, 302, login.body);
    const cookies = Array.isArray(login.headers['set-cookie']) ? login.headers['set-cookie'] : [login.headers['set-cookie']];
    return cookies.find(cookie => cookie.startsWith('teamhub_session=')).split(';')[0];
  }
  async function api(username, method, url, payload) {
    const cookie = await sessionCookie(username);
    return app.inject({ method, url, headers: { cookie }, ...(payload === undefined ? {} : { payload }) });
  }
  if (options.tasks) {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });
    const today = formatter.format(now);
    const epoch = Date.parse(`${today}T00:00:00.000Z`) / 86400000;
    const key = offset => new Date((epoch + offset) * 86400000).toISOString().slice(0, 10);
    const weekday = new Date(`${today}T00:00:00.000Z`).getUTCDay();
    const mondayOffset = -((weekday + 6) % 7);
    const seeds = [
      { title: 'E2E验收任务', summary: '完成、说明、验收、刷新', start: key(-1), end: key(1) },
      { title: 'E2E跨周任务', summary: '跨周与结束日', start: key(mondayOffset), end: key(mondayOffset + 13) },
      { title: 'E2E未安排任务', summary: '没有计划日期', start: null, end: null },
      { title: 'E2E他人任务', summary: '范围过滤', start: key(0), end: key(0), ownerId: ids.reviewer },
    ];
    const { createFeishuTaskSource } = await load('apps/hub-server/dist/application/workflows/feishu-task-module.js');
    const records = seeds.map((seed, index) => ({
      record_id: `rec-e2e-${index + 1}`,
      fields: {
        TeamHubID: `task-v1-e2e-${index + 1}`, 标题: seed.title, 组: '电路',
        负责人: seed.ownerId === ids.reviewer ? 'reviewer' : 'owner', 协作人: '', 状态: '进行中',
        开始日期: seed.start ? Date.parse(`${seed.start}T00:00:00.000Z`) : null,
        结束日期: seed.end ? Date.parse(`${seed.end}T00:00:00.000Z`) : null,
        备注: seed.summary,
      },
    }));
    const source = createFeishuTaskSource({
      db: database.db, directory: settings, clock: { now: () => new Date() },
      remote: { listAllTaskRecords: async () => records },
    });
    await source.syncTasks();
  }
  const baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });
  return { app, database, root, baseUrl, evidenceDir, ids, api, sessionCookie, reimburseWrites,
    async close() {
      await app.close();
      database.close();
      if (previousEvidence === undefined) delete process.env.TEAMHUB_EVIDENCE_FILES_DIR;
      else process.env.TEAMHUB_EVIDENCE_FILES_DIR = previousEvidence;
      fs.rmSync(root, { recursive: true, force: true });
    } };
}
async function withBrowser(run) {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try { await run(page, context); assert.deepEqual(errors, []); }
  catch (error) {
    console.error('Browser errors:', errors);
    console.error('Page URL:', page.url());
    console.error('Page text:', (await page.locator('body').innerText().catch(() => '')).slice(0, 2000));
    throw error;
  }
  finally { await browser.close(); }
}
async function login(page, hub, username = 'owner') {
  const cookie = await hub.sessionCookie(username);
  const [name, value] = cookie.split('=');
  await page.context().addCookies([{ name, value, url: hub.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
  await page.goto(hub.baseUrl);
  await page.locator('.console-shell').waitFor();
}
async function navigate(page, label) {
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.locator(`#console-main[data-page]`).waitFor();
}
async function assertNoOverflow(page) {
  const dimensions = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth,
    main: document.querySelector('#console-main')?.scrollWidth ?? 0 }));
  assert.ok(dimensions.document <= dimensions.viewport, JSON.stringify(dimensions));
  assert.ok(dimensions.main <= dimensions.viewport, JSON.stringify(dimensions));
}
module.exports = { startV1Server, withBrowser, login, navigate, assertNoOverflow };
