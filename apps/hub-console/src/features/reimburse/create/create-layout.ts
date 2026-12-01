/**
 * 「新建一笔」全屏页的版式选择。
 *
 * 只存在于 URL query（`?create=1&createLayout=a|b|c`），不引路由依赖：
 * Console 仍是 useState<ConsolePage>，这里只把「是否在全屏新建」「哪种版式」
 * 写进 history，刷新/截图工具可以直接复现同一屏。
 */
export type CreateLayout = 'a' | 'b' | 'c';

const LAYOUT_KEY = 'createLayout';
const OPEN_KEY = 'create';

export function readCreateLayout(search: string = window.location.search): CreateLayout {
  const value = new URLSearchParams(search).get(LAYOUT_KEY);
  return value === 'b' || value === 'c' ? value : 'a';
}

export function writeCreateLayout(layout: CreateLayout): void {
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
    if (!url.searchParams.get(LAYOUT_KEY)) url.searchParams.set(LAYOUT_KEY, 'a');
  } else {
    url.searchParams.delete(OPEN_KEY);
    url.searchParams.delete(LAYOUT_KEY);
  }
  window.history.replaceState(window.history.state, '', url);
}
