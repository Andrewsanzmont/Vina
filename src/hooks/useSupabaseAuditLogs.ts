import { useQuery } from '@tanstack/react-query';
import { usePlatform } from '../contexts/PlatformContext';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import { isGeneralAdmin } from '../services/permissions';
import {
  AUDIT_LOGS_PAGE_SIZE,
  fetchSupabaseAuditLogsPage,
  type AuditLogFilters,
} from '../services/supabase/supabaseAuditService';

export function useSupabaseAuditLogs(options: {
  page: number;
  pageSize?: number;
  filters: AuditLogFilters;
}) {
  const {
    isSupabaseSettings,
    env,
    currentUser,
    currentPermissions,
    membershipStatus,
  } = usePlatform();

  const isAdmin = isGeneralAdmin(currentUser, currentPermissions);
  const isEnabled =
    isSupabaseSettings &&
    env.isSupabaseConfigured &&
    Boolean(currentUser?.id) &&
    membershipStatus === 'active' &&
    isAdmin;

  const pageSize = options.pageSize ?? AUDIT_LOGS_PAGE_SIZE;

  const query = useQuery({
    queryKey: [
      'supabase-audit-logs',
      MAIN_ORGANIZATION_ID,
      currentUser?.id ?? '',
      options.page,
      pageSize,
      options.filters.dateFrom ?? '',
      options.filters.dateTo ?? '',
      options.filters.action ?? '',
      options.filters.ministryId ?? 'all',
    ],
    queryFn: () =>
      fetchSupabaseAuditLogsPage({
        organizationId: MAIN_ORGANIZATION_ID,
        page: options.page,
        pageSize,
        filters: options.filters,
      }),
    enabled: isEnabled,
    retry: false,
  });

  return {
    isEnabled,
    isAdmin,
    items: query.data?.items ?? [],
    profilesById: query.data?.profilesById ?? {},
    totalCount: query.data?.totalCount ?? 0,
    page: query.data?.page ?? options.page,
    pageSize,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error as Error | null,
    refetch: query.refetch,
  };
}
