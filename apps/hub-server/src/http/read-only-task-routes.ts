const READONLY_TASK_WRITE = [
  /^\/api\/tasks$/,
  /^\/api\/weeks\/[^/]+\/tasks$/,
  /^\/api\/tasks\/[^/]+\/(?:edit|schedule|weeks|claim|status|complete|review)$/,
];

/** 这些 URL 由任务路由统一返回 TASK_SOURCE_READONLY，不再要求旧写鉴权。 */
export function isReadonlyTaskWrite(method: string, path: string): boolean {
  return method === 'POST' && READONLY_TASK_WRITE.some((pattern) => pattern.test(path));
}
