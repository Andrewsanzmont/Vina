import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePlatform } from '../contexts/PlatformContext';
import { useSupabaseMinistries } from './useSupabaseMinistries';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import { getManageableMinistryIds, isGeneralAdmin } from '../services/permissions';
import {
  fetchSupabaseLeaderOperationalSnapshot,
  fetchSupabaseReplacementsBundle,
  replaceSupabaseAssignmentDirect,
  requestSupabaseReplacement,
  resolveSupabaseReplacement,
} from '../services/supabase/supabaseReplacementsService';
import type { UUID } from '../types/domain';

export function useSupabaseReplacements() {
  const {
    isSupabaseServices,
    env,
    currentUser,
    currentPermissions,
    membershipStatus,
  } = usePlatform();
  const { ministries } = useSupabaseMinistries();
  const queryClient = useQueryClient();

  const isAdmin = isGeneralAdmin(currentUser, currentPermissions);
  const activeMinistryIds = ministries
    .filter((m) => m.status === 'active')
    .map((m) => m.id);
  const manageableMinistryIds = getManageableMinistryIds(
    currentUser,
    currentPermissions,
    activeMinistryIds
  );

  const isEnabled =
    isSupabaseServices &&
    env.isSupabaseConfigured &&
    Boolean(currentUser?.id) &&
    membershipStatus === 'active';

  const query = useQuery({
    queryKey: [
      'supabase-replacements',
      MAIN_ORGANIZATION_ID,
      currentUser?.id ?? '',
      isAdmin,
      manageableMinistryIds.join(','),
    ],
    queryFn: () =>
      fetchSupabaseReplacementsBundle({
        organizationId: MAIN_ORGANIZATION_ID,
        userId: currentUser!.id,
        isAdmin,
        manageableMinistryIds,
      }),
    enabled: isEnabled,
    retry: false,
  });

  const invalidateAllRelated = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['supabase-replacements'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-my-calendar'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-events'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-event-detail'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-planning'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-leader-ops'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications-unread-count'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications-recent'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notification-stats'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-audit-logs'] }),
    ]);
  }, [queryClient]);

  const requestMutation = useMutation({
    mutationFn: (input: {
      assignmentId: UUID;
      proposedUserId?: UUID | null;
      reason?: string | null;
    }) => requestSupabaseReplacement(input),
    onSuccess: async () => {
      await invalidateAllRelated();
    },
  });

  const resolveMutation = useMutation({
    mutationFn: (input: {
      requestId: UUID;
      approved: boolean;
      replacementUserId?: UUID | null;
    }) => resolveSupabaseReplacement(input),
    onSuccess: async () => {
      await invalidateAllRelated();
    },
  });

  const replaceDirectMutation = useMutation({
    mutationFn: (input: { assignmentId: UUID; replacementUserId: UUID }) =>
      replaceSupabaseAssignmentDirect(input),
    onSuccess: async () => {
      await invalidateAllRelated();
    },
  });

  return {
    isEnabled,
    isAdmin,
    manageableMinistryIds,
    bundle: query.data ?? {
      requests: [],
      assignmentsById: {},
      leaderManageablePublishedAssignments: [],
      eventsById: {},
      requirementsById: {},
      profilesById: {},
    },
    isLoading: query.isLoading,
    error: query.error as Error | null,
    refetch: query.refetch,
    requestReplacement: requestMutation.mutateAsync,
    resolveReplacement: resolveMutation.mutateAsync,
    replaceDirect: replaceDirectMutation.mutateAsync,
    isMutating:
      requestMutation.isPending ||
      resolveMutation.isPending ||
      replaceDirectMutation.isPending,
  };
}

export function useSupabaseLeaderOperationalSnapshot() {
  const {
    isSupabaseServices,
    env,
    currentUser,
    currentPermissions,
    membershipStatus,
  } = usePlatform();
  const { ministries } = useSupabaseMinistries();

  const isAdmin = isGeneralAdmin(currentUser, currentPermissions);
  const activeMinistryIds = ministries
    .filter((m) => m.status === 'active')
    .map((m) => m.id);
  const manageableMinistryIds = getManageableMinistryIds(
    currentUser,
    currentPermissions,
    activeMinistryIds
  );

  const isEnabled =
    isSupabaseServices &&
    env.isSupabaseConfigured &&
    Boolean(currentUser?.id) &&
    membershipStatus === 'active' &&
    (isAdmin || manageableMinistryIds.length > 0);

  const query = useQuery({
    queryKey: [
      'supabase-leader-ops',
      MAIN_ORGANIZATION_ID,
      currentUser?.id ?? '',
      isAdmin,
      manageableMinistryIds.join(','),
    ],
    queryFn: () =>
      fetchSupabaseLeaderOperationalSnapshot({
        organizationId: MAIN_ORGANIZATION_ID,
        isAdmin,
        manageableMinistryIds,
      }),
    enabled: isEnabled,
    retry: false,
  });

  return {
    isEnabled,
    snapshot: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error as Error | null,
    refetch: query.refetch,
  };
}
