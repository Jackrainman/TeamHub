const assert = require('node:assert/strict');
const { startV1Server, withBrowser, login } = require('./lib/v1.cjs');

(async () => {
  const hub = await startV1Server();
  try {
    await withBrowser(async page => {
      await page.goto(hub.baseUrl);
      await page.locator('.auth-gate').waitFor();
      assert.equal(await page.locator('input[type="password"]').count(), 0);
      assert.match(await page.locator('.auth-gate a').getAttribute('href'), /\/api\/auth\/feishu\/start/);
      await login(page, hub, 'owner');
      await page.reload();
      await page.locator('.console-shell').waitFor();
      assert.equal(await page.locator('.auth-gate').count(), 0);
      await page.getByRole('button', { name: '设置', exact: true }).click();
      await page.getByRole('button', { name: '登出', exact: true }).click();
      await page.locator('.auth-gate').waitFor();
      await login(page, hub, 'owner');
    });
    await withBrowser(async page => {
      await login(page, hub, 'unbound');
      await page.locator('.identity-bar__name').filter({ hasText: '只读访客' }).waitFor();
    });
    console.log('PASS auth-session: Feishu entry, persistent session, logout, read-only guest');
  } finally { await hub.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
