import { describe, expect, it } from 'vitest';
import { emptyEntryDraft } from '../src/features/reimburse/reimburse-utils';
import {
  CREATE_LAYOUT_STORAGE_KEY,
  readCreateLayout,
  readStoredCreateLayout,
  writeStoredCreateLayout,
} from '../src/features/reimburse/create/create-layout';
import { hasCreateEntryContent } from '../src/features/reimburse/create/create-state';

describe('reimburse create layout preference', () => {
  it('defaults to B when neither storage nor URL has a valid choice', () => {
    expect(readCreateLayout('?create=1', null)).toBe('b');
    expect(readCreateLayout('?createLayout=unknown', null)).toBe('b');
    expect(readCreateLayout('?create=1', { getItem: () => 'invalid' })).toBe('b');
  });

  it('gives a valid stored choice priority over the URL', () => {
    expect(readCreateLayout('?createLayout=a', { getItem: () => 'c' })).toBe('c');
  });

  it('uses the URL when storage has no valid choice and preserves URL reproducibility', () => {
    expect(readCreateLayout('?createLayout=c', null)).toBe('c');
    expect(readCreateLayout('?createLayout=a', { getItem: () => 'unknown' })).toBe('a');
  });

  it('stores all three permanent layouts under the dedicated key', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    for (const layout of ['a', 'b', 'c'] as const) {
      writeStoredCreateLayout(storage, layout);
      expect(values.get(CREATE_LAYOUT_STORAGE_KEY)).toBe(layout);
      expect(readStoredCreateLayout(storage)).toBe(layout);
    }
  });

  it('falls back safely when localStorage is unavailable', () => {
    const storage = {
      getItem: () => { throw new Error('storage disabled'); },
      setItem: () => { throw new Error('storage disabled'); },
    };
    expect(readStoredCreateLayout(storage)).toBeNull();
    expect(readCreateLayout('?createLayout=c', storage)).toBe('c');
    expect(() => writeStoredCreateLayout(storage, 'a')).not.toThrow();
  });
});

describe('reimburse create unsaved-content detection', () => {
  it('treats the initial draft and initial preset as pristine', () => {
    const initial = emptyEntryDraft({ expectedPurchaserName: '单位', expectedPurchaserTaxNo: '123' });
    expect(hasCreateEntryContent(initial, initial, 0)).toBe(false);
    const preset = { ...initial, expenseType: 'taxi' as const, kind: 'expense' as const };
    expect(hasCreateEntryContent(preset, preset, 0)).toBe(false);
  });

  it('detects edits to fields and nested item rows', () => {
    const initial = emptyEntryDraft();
    expect(hasCreateEntryContent({ ...initial, invoiceNo: '26517000000123456789' }, initial, 0)).toBe(true);
    expect(hasCreateEntryContent({ ...initial, expenseType: 'taxi' }, initial, 0)).toBe(true);
    const items = [{ ...initial.items[0], quantity: '2' }];
    expect(hasCreateEntryContent({ ...initial, items }, initial, 0)).toBe(true);
  });

  it('detects attachments and becomes pristine again after content is cleared', () => {
    const initial = emptyEntryDraft();
    expect(hasCreateEntryContent(initial, initial, 1)).toBe(true);
    const edited = { ...initial, seller: '临时销售方' };
    expect(hasCreateEntryContent(edited, initial, 0)).toBe(true);
    expect(hasCreateEntryContent(initial, initial, 0)).toBe(false);
  });
});
