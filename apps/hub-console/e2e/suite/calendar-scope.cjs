const assert = require('node:assert/strict');
const { startV1Server, withBrowser, login, assertNoOverflow } = require('./lib/v1.cjs');

(async () => {
  const hub = await startV1Server({ tasks: true });
  try {
    await withBrowser(async page => {
      await login(page, hub);
      await page.getByRole('button', { name: '团队排期', exact: true }).click();
      const groupMatrix = page.locator('.calendar-scope-view[data-variant="a"][data-scope="group"]');
      await groupMatrix.waitFor();
      assert.equal(await groupMatrix.locator('[data-row-kind="group"]').count(), 1);
      assert.equal(await groupMatrix.locator('[data-row-kind="person"]').count(), 4);
      assert.equal(await groupMatrix.locator('[data-row-kind="idle-groups"]').count(), 0);
      assert.ok(!(await groupMatrix.innerText()).includes('本周 0 项'));
      await page.getByRole('button', { name: '全队', exact: true }).click();
      const matrix = page.locator('.calendar-scope-view[data-variant="a"][data-scope="team"]');
      await matrix.waitFor();
      assert.equal(await matrix.locator('[data-row-kind="group"]').count(), 1);
      assert.equal(await matrix.locator('[data-row-kind="person"]').count(), 0);
      const emptyCellText = await matrix.locator('[data-row-kind="group"] .calendar-scope-cell[data-task-count="0"]').evaluateAll(cells =>
        cells.map(cell => cell.innerText.trim()));
      assert.ok(emptyCellText.length > 0);
      assert.ok(emptyCellText.every(text => text === ''), JSON.stringify(emptyCellText));
      const groupGeometry = await matrix.locator('[data-row-kind="group"]').first().evaluate(row => ({
        display: getComputedStyle(row).display,
        rowTop: row.getBoundingClientRect().top,
        headerTop: row.querySelector('[role="rowheader"]').getBoundingClientRect().top,
        cellTop: row.querySelector('[role="gridcell"]').getBoundingClientRect().top,
      }));
      assert.equal(groupGeometry.display, 'grid');
      assert.equal(groupGeometry.rowTop, groupGeometry.headerTop);
      assert.equal(groupGeometry.rowTop, groupGeometry.cellTop);
      const misaligned = await matrix.evaluate(node => {
        const heads = [...node.querySelectorAll('[role="columnheader"]')].map(head => {
          const rect = head.getBoundingClientRect();
          return { text: head.textContent ?? '', left: rect.left, right: rect.right };
        });
        const issues = [];
        for (const cell of node.querySelectorAll('[role="gridcell"][data-week-start]')) {
          const rect = cell.getBoundingClientRect();
          const center = (rect.left + rect.right) / 2;
          const head = heads.find(item => center >= item.left && center <= item.right);
          const md = head?.text.match(/(\d{2})\/(\d{2})/);
          const start = cell.getAttribute('data-week-start') ?? '';
          if (!md || !start) { issues.push({ cell: cell.getAttribute('data-cell-key'), head: head?.text ?? null }); continue; }
          if (md[1] !== start.slice(5, 7) || md[2] !== start.slice(8, 10)) {
            issues.push({ cell: cell.getAttribute('data-cell-key'), head: head.text, start });
          }
        }
        return issues;
      });
      assert.deepEqual(misaligned, [], `cells rendered under the wrong week column: ${JSON.stringify(misaligned)}`);
      await matrix.locator('.calendar-scope-group-toggle').click();
      assert.ok(await matrix.locator('[data-row-kind="person"]').count() > 0);
      await matrix.locator('[data-row-kind="group"] .calendar-scope-more').first().click();
      await matrix.locator('.calendar-scope-details[data-detail-for^="group:"]').waitFor();
      await matrix.locator('.calendar-scope-details__close').click();

      await page.getByRole('button', { name: 'B 全员矩阵', exact: true }).click();
      const flat = page.locator('.calendar-scope-view[data-variant="b"]');
      await flat.waitFor();
      assert.equal(new URL(page.url()).searchParams.get('calView'), 'b');
      assert.equal(await page.evaluate(() => localStorage.getItem('teamhub.calendar.view')), 'b');
      await flat.locator('.calendar-scope-scroll').evaluate(scroller => {
        scroller.style.maxHeight = '120px';
        scroller.scrollLeft = 120;
        scroller.scrollTop = 60;
      });
      await page.waitForTimeout(80);
      const sticky = await flat.locator('.calendar-scope-scroll').evaluate(scroller => {
        const bounds = scroller.getBoundingClientRect();
        const head = scroller.querySelector('.calendar-scope-head').getBoundingClientRect();
        const rowHeader = scroller.querySelector('[data-row-kind="person"] [role="rowheader"]').getBoundingClientRect();
        return { leftDelta: Math.abs(rowHeader.left - bounds.left), headDelta: Math.abs(head.top - bounds.top) };
      });
      assert.ok(sticky.leftDelta <= 1, JSON.stringify(sticky));
      assert.ok(sticky.headDelta <= 1, JSON.stringify(sticky));
      await flat.locator('.calendar-scope-scroll').evaluate(scroller => {
        scroller.style.maxHeight = '';
        scroller.scrollLeft = 0;
        scroller.scrollTop = 0;
      });
      const more = flat.locator('.calendar-scope-row--person .calendar-scope-more').first();
      await more.click();
      const details = flat.locator('.calendar-scope-details');
      await details.waitFor();
      assert.equal(await more.getAttribute('aria-expanded'), 'true');
      await details.locator('.calendar-scope-chip').first().click();
      await page.locator('[role="dialog"].drawer').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('[role="dialog"].drawer').waitFor({ state: 'detached' });

      assert.equal(await flat.locator('.calendar-scope-create').count(), 0);
      assert.equal(await flat.locator('.calendar-scope-chip[draggable="true"]').count(), 0);

      assert.equal(await page.getByRole('button', { name: 'C 双周网格', exact: true }).count(), 0);
      await assertNoOverflow(page);

      await page.getByRole('button', { name: 'B 全员矩阵', exact: true }).click();
      await flat.waitFor();
      await page.reload();
      await page.locator('.console-shell').waitFor();
      await page.getByRole('button', { name: '团队排期', exact: true }).click();
      await flat.waitFor();
      assert.equal(await flat.getAttribute('data-scope'), 'team');
      assert.equal(await page.evaluate(() => localStorage.getItem('teamhub.calendar.scope')), 'team');
      assert.equal(await page.evaluate(() => localStorage.getItem('teamhub.calendar.view')), 'b');
      console.log('PASS calendar-scope: read-only matrices, inline details, drawer, no create/drag, URL/storage persistence');
    });
  } finally { await hub.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
