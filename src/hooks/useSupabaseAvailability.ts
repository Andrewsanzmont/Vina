import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePlatform } from '../contexts/PlatformContext';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import {
  cancelSupabaseAvailability,
  cancelSupabaseRecurringAvailability,
  fetchSupabaseOrganizationSettings,
  fetchSupabaseOwnAvailabilities,
  saveSupabaseAvailability,
  saveSupabaseRecurringAvailability,
} from '../services/supabase/supabaseAvailabilityService';
import type { UUID } from '../types/domain';

export function useSupabaseAvailability() {
  const { isSupabaseServices, env, currentUser, membershipStatus } = usePlatform();
  const queryClient = useQueryClient();

  const isEnabled =
    isSupabaseServices &&
    env.isSupabaseConfigured &&
    Boolean(currentUser?.id) &&
    membershipStatus === 'active';

  const availabilitiesQuery = useQuery({
    queryKey: ['supabase-availability', MAIN_ORGANIZATION_ID, currentUser?.id ?? ''],
    queryFn: () =>
      fetchSupabaseOwnAvailabilities({
        organizationId: MAIN_ORGANIZATION_ID,
        userId: currentUser!.id,
      }),
    enabled: isEnabled,
    retry: false,
  });

  const orgSettingsQuery = useQuery({
    queryKey: ['supabase-org-settings', MAIN_ORGANIZATION_ID],
    queryFn: () => fetchSupabaseOrganizationSettings(MAIN_ORGANIZATION_ID),
    enabled: isEnabled,
    retry: false,
  });

  const invalidateAllRelated = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['supabase-availability'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-my-calendar'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-planning'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-replacements'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications-unread-count'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications-recent'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notification-stats'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-audit-logs'] }),
    ]);
  }, [queryClient]);

  const saveSingleMutation = useMutation({
    mutationFn: (input: {
      startsAtUtc: string;
      endsAtUtc: string;
      allDay: boolean;
      availabilityId?: UUID | null;
    }) =>
      saveSupabaseAvailability({
        organizationId: MAIN_ORGANIZATION_ID,
        ...input,
      }),
    onSuccess: async () => {
      await invalidateAllRelated();
    },
  });

  const cancelSingleMutation = useMutation({
    mutationFn: (availabilityId: UUID) => cancelSupabaseAvailability(availabilityId),
    onSuccess: async () => {
      await invalidateAllRelated();
    },
  });

  const saveRecurringMutation = useMutation({
    mutationFn: (input: {
      startDateLocal: string;
      untilDateLocal: string;
      weekdays: number[];
      interval: number;
      allDay: boolean;
      startTimeLocal?: string;
      endTimeLocal?: string;
      groupId?: UUID | null;
    }) =>
      saveSupabaseRecurringAvailability({
        organizationId: MAIN_ORGANIZATION_ID,
        ...input,
      }),
    onSuccess: async () => {
      await invalidateAllRelated();
    },
  });

  const cancelRecurringMutation = useMutation({
    mutationFn: (groupId: UUID) => cancelSupabaseRecurringAvailability(groupId),
    onSuccess: async () => {
      await invalidateAllRelated();
    },
  });

  return {
    isEnabled,
    availabilities: availabilitiesQuery.data ?? [],
    orgSettings: orgSettingsQuery.data ?? { availability_deadline_day: 25 },
    isLoading: availabilitiesQuery.isLoading || orgSettingsQuery.isLoading,
    error: (availabilitiesQuery.error ?? orgSettingsQuery.error) as Error | null,
    refetch: availabilitiesQuery.refetch,
    saveSingle: saveSingleMutation.mutateAsync,
    cancelSingle: cancelSingleMutation.mutateAsync,
    saveRecurring: saveRecurringMutation.mutateAsync,
    cancelRecurring: cancelRecurringMutation.mutateAsync,
    isMutating:
      saveSingleMutation.isPending ||
      cancelSingleMutation.isPending ||
      saveRecurringMutation.isPending ||
      cancelRecurringMutation.isPending,
  };
}
