import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePlatform } from '../contexts/PlatformContext';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import { isGeneralAdmin } from '../services/permissions';
import {
  computeUserStatusCounts,
  fetchOrganizationUsersFromSupabase,
  validateOrganizationUserViaRpc,
  type SupabaseAdminUserRecord,
  type UserStatusCounts,
} from '../services/supabase/supabaseUsersService';
import type { AccountStatus, UUID } from '../types/domain';

export const SUPABASE_ADMIN_USERS_QUERY_KEY = [
  'supabase-admin-users',
  MAIN_ORGANIZATION_ID,
] as const;

export function useSupabaseAdminUsers() {
  const { env, isSupabaseUsers, currentUser, currentPermissions } = usePlatform();
  const queryClient = useQueryClient();

  const isAdmin = isGeneralAdmin(currentUser, currentPermissions);
  const enabled = isSupabaseUsers && env.isSupabaseConfigured && isAdmin;

  const query = useQuery<SupabaseAdminUserRecord[], Error>({
    queryKey: SUPABASE_ADMIN_USERS_QUERY_KEY,
    queryFn: () => fetchOrganizationUsersFromSupabase(MAIN_ORGANIZATION_ID),
    enabled,
    staleTime: 30_000,
    retry: false,
  });

  const validateMutation = useMutation<
    void,
    Error,
    { userId: UUID; status: AccountStatus }
  >({
    mutationFn: ({ userId, status }) =>
      validateOrganizationUserViaRpc({
        organizationId: MAIN_ORGANIZATION_ID,
        userId,
        status,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: SUPABASE_ADMIN_USERS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ['supabase-audit-logs'] }),
      ]);
      await queryClient.refetchQueries({ queryKey: SUPABASE_ADMIN_USERS_QUERY_KEY });
    },
  });

  const users = enabled ? query.data ?? [] : [];
  const counts: UserStatusCounts = computeUserStatusCounts(users);

  return {
    enabled,
    isAdmin,
    users,
    counts,
    isLoading: enabled ? query.isLoading : false,
    isFetching: enabled ? query.isFetching : false,
    error: enabled ? query.error : null,
    refetch: query.refetch,
    validateUserStatus: validateMutation.mutateAsync,
    isValidating: validateMutation.isPending,
  };
}
