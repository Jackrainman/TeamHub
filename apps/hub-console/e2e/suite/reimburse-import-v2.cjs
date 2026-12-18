const assert = require('node:assert/strict');
const { startV1Server, withBrowser, login, assertNoOverflow } = require('./lib/v1.cjs');

const invoice = '<?xml version="1.0"?><Invoice><EIid>22345678901234567890</EIid><IssueTime>2026-11-20</IssueTime><SellerName>E2E导入商店</SellerName><TotalTax-includedAmount>36.80</TotalTax-includedAmount><Item><ItemName>测试采购</ItemName><Quantity>1</Quantity><Amount>36.80</Amount></Item></Invoice>';
const payment = '支付成功\n交易金额：￥36.80\n交易单号：E2E-IMPORT-V2';

(async () => {
  const hub = await startV1Server();
  try {
    await withBrowser(async page => {
      await login(page, hub, 'admin');
      await page.getByRole('button', { name: '报销', exact: true }).click();
      await page.locator('.reimb-page').waitFor();
      await page.getByRole('button', { name: '批量导入', exact: true }).waitFor();
      await page.getByRole('button', { name: 'AI 自动分组', exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: '新建一笔', exact: true }).count(), 0);
      assert.equal(await page.locator('.reimb-table').count(), 0);
      assert.equal(await page.locator('.reimb-filters').count(), 0);

      await page.getByRole('button', { name: '批量导入', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '批量导入', exact: true });
      await dialog.getByText('一次传多张，系统自动配对，你只确认', { exact: true }).waitFor();
      await dialog.locator('input[type="file"]').setInputFiles([
        { name: 'invoice.xml', mimeType: 'application/xml', buffer: Buffer.from(invoice) },
        { name: 'payment.xml', mimeType: 'application/xml', buffer: Buffer.from(payment) },
      ]);
      await page.locator('.reimb-import-job[data-job-status="ready"]').waitFor();
      const importCounts = await page.locator('.reimb-import-jobs__counts').innerText();
      assert.match(importCounts, /待确认\s*1/);
      assert.doesNotMatch(importCounts, /待定|已建单/);
      await page.keyboard.press('Escape');
      await page.reload();
      await page.getByRole('button', { name: '报销', exact: true }).click();
      await page.locator('.reimb-import-job[data-job-status="ready"]').waitFor();
      await page.getByRole('button', { name: '核对并建单', exact: true }).click();
      assert.equal(await page.getByLabel('销售方', { exact: true }).inputValue(), 'E2E导入商店');
      await page.getByRole('button', { name: '确认并建单', exact: true }).click();
      await page.locator('.reimb-import-jobs__archive').waitFor();
      const archive = page.locator('.reimb-import-jobs__archive');
      await archive.locator(':scope > summary').click();
      await archive.getByText(/已写入飞书 · 记录 rec-e2e-/).waitFor();
      assert.equal(hub.database.db.rowCount('reimburse_entries'), 0);
      assert.equal(hub.reimburseWrites.filter(write => write.action === 'create').length, 1);
      const update = hub.reimburseWrites.find(write => write.action === 'update');
      assert.equal(update.fields.事由, '测试采购');
      assert.equal(update.fields.状态, '待审');
      assert.equal(update.fields.发票附件.length, 1);
      assert.equal(update.fields.付款截图.length, 1);
      await page.locator('.reimb-import-job__files summary').click();
      await page.getByText('20261120-E2E导入商店-36.80.xml', { exact: true }).waitFor();
      await assertNoOverflow(page);
    });
    console.log('PASS reimburse-import-v2: independent actions, persistent review, Feishu record + attachments, no local ledger');
  } finally { await hub.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
