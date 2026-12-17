const assert = require('node:assert/strict');
const { startV1Server, withBrowser, login, assertNoOverflow } = require('./lib/v1.cjs');
(async () => {
  const hub = await startV1Server({ tasks: true });
  try {
    await withBrowser(async page => {
      const taskWrites = [];
      page.on('request', request => {
        if (request.method() === 'POST' && /\/api\/(tasks|weeks)\b/.test(request.url())) taskWrites.push(request.url());
      });
      await login(page, hub, 'admin', hub.passwords.admin);
      await page.getByText(/数据来源：飞书 · 同步于/).first().waitFor();
      assert.equal(await page.getByRole('button', { name: '新建任务', exact: true }).count(), 0);
      await page.getByRole('button', { name: '全队', exact: true }).click();
      await page.getByRole('combobox', { name: '状态', exact: true }).selectOption('all');
      await page.getByRole('button', { name: 'E2E验收任务', exact: true }).click();
      const detail = page.locator('.task-detail');
      const edit = detail.getByRole('link', { name: '去飞书编辑', exact: true });
      await edit.waitFor();
      assert.match(await edit.getAttribute('href'), /record=rec-e2e-1/);
      assert.equal(await detail.getByRole('button', { name: '标记完成', exact: true }).count(), 0);
      assert.equal(await detail.getByRole('button', { name: '验收通过', exact: true }).count(), 0);
      await page.keyboard.press('Escape');
      await page.reload();
      await page.getByRole('button', { name: '全队', exact: true }).click();
      await page.getByRole('combobox', { name: '状态', exact: true }).selectOption('all');
      await page.getByRole('button', { name: 'E2E验收任务', exact: true }).waitFor();

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.locator('#console-rail-toggle').click();
      await page.locator('#console-right-rail').waitFor();
      await page.locator('#console-right-rail').getByRole('button', { name: '全队', exact: true }).click();
      await page.locator('#console-right-rail').getByText('E2E验收任务', { exact: true }).waitFor();
      await page.setViewportSize({ width: 1000, height: 900 });
      await assertNoOverflow(page);
      assert.deepEqual(taskWrites, []);
    });
    console.log('PASS task-lifecycle: mirror read, source metadata, Feishu edit link, zero task writes');
  } finally { await hub.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
