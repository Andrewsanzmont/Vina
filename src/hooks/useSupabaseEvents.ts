import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePlatform } from '../contexts/PlatformContext';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import {
  cancelSupabaseEventViaRpc,
  createSupabaseEventViaRpc,
  createSupabaseRecurringEventsViaRpc,
  fetchSupabaseEventDetail,
  fetchSupabaseEventsBundle,
  manageSupabaseRecurringEventsViaRpc,
  setSupabaseEventMinistriesViaRpc,
  updateSupabaseEventViaRpc,
  type SupabaseEventDetailBundle,
  type SupabaseEventsBundle,
} from '../services/supabase/supabaseEventsService';
import type { UUID } from '../types/domain';

export const SUPABASE_EVENTS_QUERY_KEY = ['supabase-events', MAIN_ORGANIZATION_ID] as const;

export function getSupabaseEventDetailQueryKey(eventId: UUID | undefined) {
  return ['supabase-event-detail', MAIN_ORGANIZATION_ID, eventId ?? 'none'] as const;
}

const EMPTY_EVENTS_BUNDLE: SupabaseEventsBundle = {
  events: [],
  eventSeries: [],
  eventMinistries: [],
  publishedRevisions: [],
  publishedAssignments: [],
};

const EMPTY_EVENT_DETAIL: SupabaseEventDetailBundle = {
  event: null,
  series: null,
  eventMinistries: [],
  publishedRevisions: [],
  publishedAssignments: [],
  eventRequirements: [],
  ministriesById: {},
  serviceRolesById: {},
  teamsById: {},
  profilesById: {},
};

export function useSupabaseEvents() {
  const { env, isSupabaseEvents, currentUser } = usePlatform();
  const queryClient = useQueryClient();

  const enabled =
    isSupabaseEvents &&
    env.isSupabaseConfigured &&
    Boolean(currentUser && currentUser.account_status === 'active');

  const query = useQuery<SupabaseEventsBundle, Error>({
    queryKey: SUPABASE_EVENTS_QUERY_KEY,
    queryFn: () => fetchSupabaseEventsBundle(MAIN_ORGANIZATION_ID),
    enabled,
    retry: false,
  });

  const invalidateEvents = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['supabase-events'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-event-detail'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-planning'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-my-calendar'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-replacements'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications-unread-count'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications-recent'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notification-stats'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-audit-logs'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-leader-ops'] }),
    ]);
  }, [queryClient]);

  const createEventMut = useMutation({
    mutationFn: createSupabaseEventViaRpc,
    onSuccess: invalidateEvents,
  });

  const createRecurringMut = useMutation({
    mutationFn: createSupabaseRecurringEventsViaRpc,
    onSuccess: invalidateEvents,
  });

  const updateEventMut = useMutation({
    mutationFn: updateSupabaseEventViaRpc,
    onSuccess: invalidateEvents,
  });

  const manageRecurringMut = useMutation({
    mutationFn: manageSupabaseRecurringEventsViaRpc,
    onSuccess: invalidateEvents,
  });

  const cancelEventMut = useMutation({
    mutationFn: cancelSupabaseEventViaRpc,
    onSuccess: invalidateEvents,
  });

  const setEventMinistriesMut = useMutation({
    mutationFn: setSupabaseEventMinistriesViaRpc,
    onSuccess: invalidateEvents,
  });

  const bundle = enabled ? query.data ?? EMPTY_EVENTS_BUNDLE : EMPTY_EVENTS_BUNDLE;

  const isMutating =
    createEventMut.isPending ||
    createRecurringMut.isPending ||
    updateEventMut.isPending ||
    manageRecurringMut.isPending ||
    cancelEventMut.isPending ||
    setEventMinistriesMut.isPending;

  return {
    enabled,
    isSupabaseEvents,
    events: bundle.events,
    eventSeries: bundle.eventSeries,
    eventMinistries: bundle.eventMinistries,
    publishedRevisions: bundle.publishedRevisions,
    publishedAssignments: bundle.publishedAssignments,
    isLoading: enabled ? query.isLoading : false,
    isFetching: enabled ? query.isFetching : false,
    error: enabled ? query.error : null,
    isMutating,
    refetch: query.refetch,
    invalidateEvents,
    createEvent: createEventMut.mutateAsync,
    createRecurringEvents: createRecurringMut.mutateAsync,
    updateEvent: updateEventMut.mutateAsync,
    manageRecurringEvents: manageRecurringMut.mutateAsync,
    cancelEvent: cancelEventMut.mutateAsync,
    setEventMinistries: setEventMinistriesMut.mutateAsync,
  };
}

export function useSupabaseEventDetail(eventId: UUID | undefined) {
  const { env, isSupabaseEvents, currentUser } = usePlatform();

  const enabled =
    isSupabaseEvents &&
    env.isSupabaseConfigured &&
    Boolean(currentUser && currentUser.account_status === 'active') &&
    Boolean(eventId);

  const query = useQuery<SupabaseEventDetailBundle, Error>({
    queryKey: getSupabaseEventDetailQueryKey(eventId),
    queryFn: () => fetchSupabaseEventDetail(eventId!, MAIN_ORGANIZATION_ID),
    enabled,
    retry: false,
  });

  const data = enabled ? query.data ?? EMPTY_EVENT_DETAIL : EMPTY_EVENT_DETAIL;

  return {
    enabled,
    ...data,
    isLoading: enabled ? query.isLoading : false,
    isFetching: enabled ? query.isFetching : false,
    error: enabled ? query.error : null,
    refetch: query.refetch,
  };
}
