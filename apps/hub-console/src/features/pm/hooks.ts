import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { HubApiClient } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';
import { currentShanghaiWeek } from '../../shared/lib/now';

export function useTasks(client: HubApiClient, source: string, enabled = true) {
  return useQuery({ queryKey: queryKeys.tasks(source), refetchInterval: 30_000,
    queryFn: () => client.getTasks(), enabled });
}
export function useTasksSearch(client: HubApiClient, source: string, q: string) {
  return useQuery({ queryKey: queryKeys.tasksSearch(source, q), queryFn: () => client.getTasks({ q }), enabled: q.length > 0 });
}
export function useGroups(client: Pick<HubApiClient, 'getGroups'>, tag = 'default', enabled = true) {
  return useQuery({ queryKey: queryKeys.groups(tag), queryFn: () => client.getGroups(), enabled });
}
export function useCurrentWeek() {
  const [week, setWeek] = useState(currentShanghaiWeek);
  useEffect(() => {
    const timer = setInterval(() => setWeek(currentShanghaiWeek()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return week;
}
