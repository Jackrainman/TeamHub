const assert = require('node:assert/strict');
const { startV1Server, withBrowser, login, assertNoOverflow } = require('./lib/v1.cjs');

(async () => {
  const hub = await startV1Server({ tasks: true });
  try {
    await withBrowser(async page => {
      await login(page, hub);
      await page.getByRole('button', { name: '我的日历', exact: true }).click();
      await page.locator('.calendar-month-view').waitFor();
      for (const label of ['个人', '本组', '全队', 'A 组人矩阵', 'B 全员矩阵', 'C 双周网格']) {
        assert.equal(await page.getByRole('button', { name: label, exact: true }).count(), 0, `个人页不应出现 ${label}`);
      }
      assert.equal(await page.locator('.calendar-scope-view').count(), 0);
      assert.equal(await page.locator('.calendar-dual-view').count(), 0);
      let across = page.locator('.calendar-project-bar[data-task-id]').filter({ hasText: 'E2E跨周任务' });
      if (await across.count() === 1) {
        await page.getByRole('button', { name: '下个月', exact: true }).click();
        across = page.locator('.calendar-project-bar[data-task-id]').filter({ hasText: 'E2E跨周任务' });
      }
      assert.equal(await across.count(), 2);
      const firstRadius = await across.first().evaluate(element => getComputedStyle(element).borderRadius);
      const lastRadius = await across.last().evaluate(element => getComputedStyle(element).borderRadius);
      assert.notEqual(firstRadius, lastRadius);
      await across.first().click();
      const drawer = page.locator('[role="dialog"].drawer');
      await drawer.waitFor();
      const drawerLayout = await drawer.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return {
          position: getComputedStyle(element).position,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          left: rect.left,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
        };
      });
      assert.equal(drawerLayout.position, 'fixed');
      assert.ok(
        drawerLayout.top >= 0
          && drawerLayout.left >= 0
          && drawerLayout.right <= drawerLayout.viewportWidth
          && drawerLayout.bottom <= drawerLayout.viewportHeight,
        JSON.stringify(drawerLayout),
      );
      await drawer.getByRole('button', { name: '关闭', exact: true }).click();
      await drawer.waitFor({ state: 'detached' });
      assert.equal(await drawer.count(), 0);
      assert.equal(await page.locator('.calendar-month-unstarted').getByRole('button', { name: 'E2E未安排任务' }).count(), 1);
      assert.equal(await page.getByText('E2E他人任务', { exact: true }).count(), 0);
      await page.getByRole('button', { name: '团队排期', exact: true }).click();
      await page.locator('.calendar-scope-view[data-variant="a"][data-scope="group"]').waitFor();
      await page.getByText('E2E他人任务', { exact: true }).waitFor();
      await page.getByRole('button', { name: '全队', exact: true }).click();
      await page.getByRole('button', { name: 'B 全员矩阵', exact: true }).click();
      await page.getByText('E2E他人任务', { exact: true }).waitFor();
      await page.getByRole('button', { name: '本组', exact: true }).click();
      await page.getByText('E2E他人任务', { exact: true }).waitFor();
      await page.getByRole('button', { name: '新建任务', exact: true }).click();
      await page.getByLabel('任务标题', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await assertNoOverflow(page);
    });
    console.log('PASS calendar: personal month-only controls, cross-week, inclusive end, fixed in-viewport task drawer, undated, team schedule default group+A, scopes, create entry, 1000px');
  } finally { await hub.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
