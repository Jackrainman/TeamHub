import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { HubApiClient } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';
import { useHubMutation } from '../../hooks/useHubMutation';

export function useMembers(client: Pick<HubApiClient, 'getMembers'>, tag = 'default', enabled = true) {
  return useQuery({ queryKey: [...queryKeys.members(), tag], queryFn: () => client.getMembers(), enabled });
}

export function useSession(client: HubApiClient) {
  return useQuery({ queryKey: queryKeys.session(), queryFn: () => client.getSession() });
}

export function useSessionMutations(client: HubApiClient) {
  const queryClient = useQueryClient();
  const logoutMutation = useHubMutation({
    meta: { silent: true }, invalidateKeys: [], mutationFn: () => client.logout(),
    onSuccess: (data) => {
      queryClient.setQueryData(['session'], data);
      void queryClient.invalidateQueries();
    },
  });
  return { logoutMutation };
}

export type MembersClient = Pick<HubApiClient, 'getMembers'>;
