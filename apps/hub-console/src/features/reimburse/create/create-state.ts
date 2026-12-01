import type { EntryDraft } from '../reimburse-utils';

/** 有字段偏离打开页面时的初值，或已有附件，即存在需要离开前保护的实质内容。 */
export function hasCreateEntryContent(
  draft: EntryDraft,
  initialDraft: EntryDraft,
  attachmentCount: number,
): boolean {
  return attachmentCount > 0 || JSON.stringify(draft) !== JSON.stringify(initialDraft);
}
