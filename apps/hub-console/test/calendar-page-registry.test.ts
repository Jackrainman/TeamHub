import { describe, expect, it } from 'vitest';
import { CONSOLE_PAGES } from '../src/console-pages';
import { enExpected, zhExpected } from '../src/i18n/locales/expected';

describe('calendar page registry', () => {
  it('registers personal calendar and team schedule as separate ordered navigation pages', () => {
    expect(CONSOLE_PAGES.map(page => page.key)).toEqual([
      'workbench', 'calendar', 'schedule', 'reimburse', 'settings',
    ]);
    expect(CONSOLE_PAGES.map(page => page.labelKey)).toEqual([
      'expected.nav.workbench', 'expected.nav.calendar', 'expected.nav.schedule',
      'expected.nav.reimburse', 'nav.settings',
    ]);
  });

  it('uses the approved Chinese navigation labels and English translations', () => {
    expect(zhExpected['expected.nav.calendar']).toBe('我的日历');
    expect(zhExpected['expected.nav.schedule']).toBe('团队排期');
    expect(enExpected['expected.nav.calendar']).toBe('My calendar');
    expect(enExpected['expected.nav.schedule']).toBe('Team schedule');
  });
});
