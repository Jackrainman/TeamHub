const assert = require('node:assert/strict');
const { startV1Server, withBrowser, login } = require('./lib/v1.cjs');

(async () => {
  const hub = await startV1Server({ ai: true });
  try {
    await withBrowser(async page => {
      await login(page, hub, 'admin');
      await page.getByRole('button', { name: '报销', exact: true }).click();
      await page.getByRole('button', { name: 'AI 自动分组', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: '尚未配置全局 AI' }).waitFor();
      assert.equal(await page.getByRole('dialog', { name: 'AI 自动分组', exact: true }).count(), 0);

      const configured = await hub.api('admin', 'PUT', '/api/system/ai-settings', {
        baseUrl: 'http://127.0.0.1:3001', model: 'model-a', apiKey: 'e2e-ai-shared-key',
      });
      assert.equal(configured.statusCode, 200, configured.body);
      await page.reload();
      await page.getByRole('button', { name: '报销', exact: true }).click();
      await page.getByRole('button', { name: 'AI 自动分组', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'AI 自动分组', exact: true });
      await dialog.waitFor();
      await dialog.locator('input[type="file"]').setInputFiles([
        { name: 'incomplete-invoice.xml', mimeType: 'application/xml', buffer: Buffer.from('<Invoice><SellerName>不完整票面</SellerName></Invoice>') },
        { name: 'payment.xml', mimeType: 'application/xml', buffer: Buffer.from('支付成功\n交易金额：￥36.80\n交易时间：2026-11-20 12:00:00') },
      ]);
      await page.locator('.reimb-import-job[data-job-status="ready"]').waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      await page.getByRole('button', { name: '核对并建单', exact: true }).click();
      assert.equal(await page.getByLabel('发票号码', { exact: true }).inputValue(), '22345678901234567890');
      assert.equal(await page.getByLabel('销售方', { exact: true }).inputValue(), 'AI E2E 商店');
      assert.equal(await page.getByLabel('实际物资名称', { exact: true }).inputValue(), 'AI E2E 采购物料');
      assert.equal(hub.database.db.rowCount('reimburse_entries'), 0);
      assert.equal((await page.content()).includes('e2e-ai-shared-key'), false);
    });
    console.log('PASS reimburse-ai-group: missing-settings hint, independent AI upload, shared extraction, review candidates');
  } finally { await hub.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
