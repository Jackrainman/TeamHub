/**
 * 「新建一笔」全屏页的版式选择。
 *
 * 用户选择同时存入 localStorage 与 URL query（`?create=1&createLayout=a|b|c`）。
 * localStorage 负责记住偏好，URL 负责刷新、分享与截图工具的精确复现。
 */
export type CreateLayout = 'a' | 'b' | 'c';

const LAYOUT_KEY = 'createLayout';
const OPEN_KEY = 'create';
export const CREATE_LAYOUT_STORAGE_KEY = 'teamhub.reimburse.create-layout';

function normalizeCreateLayout(value: string | null): CreateLayout | null {
  return value === 'a' || value === 'b' || value === 'c' ? value : null;
}

export function readStoredCreateLayout(storage: Pick<Storage, 'getItem'> | null): CreateLayout | null {
  try {
    return normalizeCreateLayout(storage?.getItem(CREATE_LAYOUT_STORAGE_KEY) ?? null);
  } catch {
    return null;
  }
}

export function writeStoredCreateLayout(storage: Pick<Storage, 'setItem'> | null, layout: CreateLayout): void {
  try {
    storage?.setItem(CREATE_LAYOUT_STORAGE_KEY, layout);
  } catch {
    // 禁用存储时仍保留当前会话与 URL 中的版式选择。
  }
}

export function readCreateLayout(
  search: string = window.location.search,
  storage?: Pick<Storage, 'getItem'> | null,
): CreateLayout {
  let stored: CreateLayout | null = null;
  try {
    stored = readStoredCreateLayout(storage === undefined ? window.localStorage : storage);
  } catch {
    // 某些隐私模式会在读取 window.localStorage 属性本身时抛错。
  }
  if (stored) return stored;
  return normalizeCreateLayout(new URLSearchParams(search).get(LAYOUT_KEY)) ?? 'b';
}

export function writeCreateLayout(layout: CreateLayout): void {
  try {
    writeStoredCreateLayout(window.localStorage, layout);
  } catch {
    // URL 与当前组件状态仍保留此次选择。
  }
  const url = new URL(window.location.href);
  url.searchParams.set(LAYOUT_KEY, layout);
  window.history.replaceState(window.history.state, '', url);
}

export function readCreateOpen(search: string = window.location.search): boolean {
  return new URLSearchParams(search).get(OPEN_KEY) === '1';
}

export function writeCreateOpen(open: boolean): void {
  const url = new URL(window.location.href);
  if (open) {
    url.searchParams.set(OPEN_KEY, '1');
  } else {
    url.searchParams.delete(OPEN_KEY);
    url.searchParams.delete(LAYOUT_KEY);
  }
  window.history.replaceState(window.history.state, '', url);
}
