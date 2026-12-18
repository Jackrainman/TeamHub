const assert = require('node:assert/strict');
const { startV1Server, withBrowser, login } = require('./lib/v1.cjs');

(async () => {
  const hub = await startV1Server({ ai: true });
  try {
    await withBrowser(async page => {
      await login(page, hub, 'admin');
      await page.getByRole('button', { name: '设置', exact: true }).click();
      const panel = page.locator('.settings-panel').filter({ hasText: 'AI 发票识别' });
      await panel.waitFor();
      await panel.locator('input[type="url"]').fill('http://127.0.0.1:3001');
      await panel.locator('input').nth(1).fill('model-a');
      const secret = 'test-e2e-must-not-render';
      await panel.locator('input[type="password"]').fill(secret);
      await panel.getByRole('button', { name: '保存 AI 配置', exact: true }).click();
      await panel.getByText('AI 配置已保存。').waitFor();
      assert.equal((await page.content()).includes(secret), false);
      assert.match(await panel.locator('input[type="password"]').getAttribute('placeholder'), /••••/);
      await panel.getByRole('button', { name: '测试连接', exact: true }).click();
      await panel.getByText(/连接成功，可用模型：model-a, model-b/).waitFor();
    });
    await withBrowser(async page => {
      await login(page, hub, 'owner');
      await page.getByRole('button', { name: '设置', exact: true }).click();
      assert.equal(await page.locator('.settings-panel').filter({ hasText: 'AI 发票识别' }).count(), 0);
    });
    console.log('PASS ai-settings: admin-only settings, secret mask, model connection test');
  } finally { await hub.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
