const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startV1Server, withBrowser, login, assertNoOverflow } = require('./lib/v1.cjs');

const outputDir = path.resolve(__dirname, '../../../../tmp/tasks/reimburse-ux-pass');
const invoice = '<?xml version="1.0"?><Invoice><EIid>32345678901234567890</EIid><IssueTime>2026-11-20</IssueTime><SellerName>合成测试商店</SellerName><TotalTax-includedAmount>18.60</TotalTax-includedAmount><Item><ItemName>合成测试物料</ItemName><Quantity>1</Quantity><Amount>18.60</Amount></Item></Invoice>';

function importFile(id, status) {
  return {
    id: `reif-${id}`, originalName: `${id}.xml`, displayName: `${id}.xml`, ext: '.xml', sizeBytes: 128,
    sha256: `synthetic-${id}`, role: 'invoice', status, amountFen: null, confidence: null,
    parsed: null, candidates: { seller: [], purchaserName: [], invoiceNo: [], invoiceDate: [], amounts: [] },
    error: status === 'unreadable' ? 'xml: parse failed' : null, removedAt: status === 'removed' ? '2026-11-20T00:00:00.000Z' : null,
  };
}
function importJob(id, status, queuePosition, files) {
  return {
    id: `reimp-${id}`, memberId: 'member-v1-4', status, queuePosition,
    createdAt: '2026-11-20T00:00:00.000Z', updatedAt: '2026-11-20T00:00:00.000Z',
    files, pairs: [], confirmedEntryIds: [], history: [], error: null,
  };
}
async function openReimburse(page) {
  await page.getByRole('button', { name: '报销', exact: true }).click();
  await page.locator('.reimb-page').waitFor();
}

(async () => {
  fs.mkdirSync(outputDir, { recursive: true });
  const hub = await startV1Server();
  const screenshots = [];
  try {
    await withBrowser(async page => {
      await login(page, hub, 'admin');
      await openReimburse(page);
      assert.equal(await page.locator('.reimb-table').count(), 0);
      assert.equal(await page.locator('.reimb-more').count(), 0);
      assert.equal(await page.getByRole('button', { name: '新建一笔', exact: true }).count(), 0);

      const jobs = [
        importJob('parsing', 'parsing', null, [importFile('parsed', 'parsed'), importFile('failed', 'unreadable'), importFile('waiting', 'uploading'), importFile('removed', 'removed')]),
        importJob('queued', 'queued', 2, [importFile('queued-file', 'pending')]),
      ];
      await page.route('**/api/reimburse/imports', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ jobs, aiGroupingConfigured: false }) }));
      await page.reload();
      await openReimburse(page);
      const parsingCard = page.locator('.reimb-import-job[data-job-status="parsing"]');
      await parsingCard.locator('small').filter({ hasText: '解析中 · 已解析 2/3（失败 1）' }).waitFor();
      const parsingShot = path.join(outputDir, 'import-parsing.png');
      await parsingCard.screenshot({ path: parsingShot });
      screenshots.push(parsingShot);
      const queuedCard = page.locator('.reimb-import-job[data-job-status="queued"]');
      await queuedCard.locator('small').filter({ hasText: '排队中 · 第 2 位' }).waitFor();
      assert.equal(await queuedCard.getByRole('button', { name: '重新解析', exact: true }).count(), 0);
      assert.equal(await queuedCard.getByRole('button', { name: '删除作业', exact: false }).count(), 0);
      const queuedShot = path.join(outputDir, 'import-queued.png');
      await queuedCard.screenshot({ path: queuedShot });
      screenshots.push(queuedShot);
      await assertNoOverflow(page);

      await page.unroute('**/api/reimburse/imports');
      await page.reload();
      await openReimburse(page);
      await page.getByRole('button', { name: '批量导入', exact: true }).click();
      await page.getByRole('dialog', { name: '批量导入', exact: true }).locator('input[type="file"]').setInputFiles({ name: 'purge-invoice.xml', mimeType: 'application/xml', buffer: Buffer.from(invoice) });
      const readyCard = page.locator('.reimb-import-job[data-job-status="ready"]');
      await readyCard.waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: '批量导入', exact: true }).waitFor({ state: 'detached' });
      const listed = await hub.api('admin', 'GET', '/api/reimburse/imports');
      const jobId = listed.json().jobs[0].id;
      page.once('dialog', async confirmation => {
        assert.match(confirmation.message(), /所有原件文件会一起删除/);
        assert.match(confirmation.message(), /无法恢复/);
        await confirmation.accept();
      });
      await readyCard.getByRole('button', { name: '删除作业', exact: false }).click();
      await readyCard.waitFor({ state: 'detached' });
      const purged = await hub.api('admin', 'GET', `/api/reimburse/imports/${jobId}`);
      assert.equal(purged.statusCode, 404);
      assert.equal(hub.database.db.rowCount('reimburse_entries'), 0);
    });
    console.log(`PASS reimburse-ux-pass: thin-shell progress, queue, purge; ${screenshots.length} screenshots`);
    for (const screenshot of screenshots) console.log(`SCREENSHOT ${screenshot}`);
  } finally { await hub.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
