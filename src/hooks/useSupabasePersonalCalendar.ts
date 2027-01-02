import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePlatform } from '../contexts/PlatformContext';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import {
  calendarRange,
  fetchSupabaseMyCalendar,
  respondSupabaseAssignment,
  respondSupabaseAssignmentsBatch,
  type PersonalCalendarBatchItemInput,
} from '../services/supabase/supabasePersonalCalendarService';
import type { UUID } from '../types/domain';

export function useSupabasePersonalCalendar(options?: {
  startDate?: string | null;
  endDate?: string | null;
  includeInactive?: boolean;
}) {
  const { isSupabaseServices, env, currentUser, membershipStatus } = usePlatform();
  const queryClient = useQueryClient();

  const { from: startDate, to: endDate } = calendarRange(options?.startDate, options?.endDate);
  const includeInactive = options?.includeInactive ?? false;

  const isEnabled =
    isSupabaseServices &&
    env.isSupabaseConfigured &&
    Boolean(currentUser?.id) &&
    membershipStatus === 'active';

  const query = useQuery({
    queryKey: [
      'supabase-my-calendar',
      MAIN_ORGANIZATION_ID,
      currentUser?.id ?? '',
      startDate ?? '',
      endDate ?? '',
      includeInactive,
    ],
    queryFn: () =>
      fetchSupabaseMyCalendar({
        organizationId: MAIN_ORGANIZATION_ID,
        startDate,
        endDate,
        includeInactive,
      }),
    enabled: isEnabled,
    retry: false,
  });

  const invalidateAllRelated = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['supabase-my-calendar'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-replacements'] }),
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

  const respondSingleMutation = useMutation({
    mutationFn: (input: { assignmentId: UUID; version: number; accepted: boolean }) =>
      respondSupabaseAssignment(input),
    onSettled: async () => {
      await invalidateAllRelated();
    },
  });

  const respondBatchMutation = useMutation({
    mutationFn: (responses: PersonalCalendarBatchItemInput[]) =>
      respondSupabaseAssignmentsBatch(responses),
    onSettled: async () => {
      await invalidateAllRelated();
    },
  });

  return {
    isEnabled,
    shifts: query.data ?? [],
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error as Error | null,
    refetch: query.refetch,
    respondSingle: respondSingleMutation.mutateAsync,
    respondBatch: respondBatchMutation.mutateAsync,
    isResponding: respondSingleMutation.isPending || respondBatchMutation.isPending,
  };
}
