import { FixedClock } from '../../src/clock.js';
import type { TasksPublicApi } from '../../src/modules/tasks/public.js';
import { createFeishuTasksModule } from '../../src/application/workflows/feishu-task-module.js';
import { createTestHub, type TestHub } from './build-test-hub-server.js';

export interface TasksContractFixture {
  hub: TestHub;
  tasks: TasksPublicApi;
}

/** 测试夹具通过正式 composition root 创建镜像-backed tasks public。 */
export function createTasksContractFixture(): TasksContractFixture {
  const hub = createTestHub();
  const tasks = createFeishuTasksModule({
    db: hub.database.db,
    clock: new FixedClock(new Date('2026-11-17T04:00:00.000Z')),
    directory: hub.system,
    identityMode: 'identity',
  });
  return { hub, tasks: tasks.publicApi };
}
