import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePlatform } from '../contexts/PlatformContext';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import { isGeneralAdmin } from '../services/permissions';
import {
  NOTIFICATIONS_PAGE_SIZE,
  fetchSupabaseNotificationStats,
  fetchSupabaseNotificationsPage,
  fetchSupabaseRecentNotifications,
  fetchSupabaseUnreadAvailabilityConflictNotices,
  fetchSupabaseUnreadNotificationsCount,
  markAllSupabaseNotificationsAsRead,
  markSupabaseNotificationAsRead,
} from '../services/supabase/supabaseNotificationsService';
import type { UUID } from '../types/domain';

export const NOTIFICATIONS_POLL_INTERVAL_MS = 60_000;

export function useSupabaseNotificationBell() {
  const { isSupabaseNotifications, env, currentUser, membershipStatus } = usePlatform();
  const queryClient = useQueryClient();
  const [isVisible, setIsVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );

  const isEnabled =
    isSupabaseNotifications &&
    env.isSupabaseConfigured &&
    Boolean(currentUser?.id) &&
    membershipStatus === 'active';

  useEffect(() => {
    if (!isEnabled) return;

    const handleVisibilityChange = () => {
      const visibleNow = document.visibilityState === 'visible';
      setIsVisible(visibleNow);
      if (visibleNow) {
        void queryClient.invalidateQueries({
          queryKey: ['supabase-notifications-unread-count'],
        });
        void queryClient.invalidateQueries({ queryKey: ['supabase-notifications-recent'] });
        void queryClient.invalidateQueries({ queryKey: ['supabase-notifications'] });
      }
    };

    const handleFocus = () => {
      void queryClient.invalidateQueries({
        queryKey: ['supabase-notifications-unread-count'],
      });
      void queryClient.invalidateQueries({ queryKey: ['supabase-notifications-recent'] });
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
    };
  }, [isEnabled, queryClient]);

  const unreadCountQuery = useQuery({
    queryKey: [
      'supabase-notifications-unread-count',
      MAIN_ORGANIZATION_ID,
      currentUser?.id ?? '',
    ],
    queryFn: () =>
      fetchSupabaseUnreadNotificationsCount({
        organizationId: MAIN_ORGANIZATION_ID,
        userId: currentUser!.id,
      }),
    enabled: isEnabled,
    refetchInterval: isEnabled && isVisible ? NOTIFICATIONS_POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const recentQuery = useQuery({
    queryKey: ['supabase-notifications-recent', MAIN_ORGANIZATION_ID, currentUser?.id ?? ''],
    queryFn: () =>
      fetchSupabaseRecentNotifications({
        organizationId: MAIN_ORGANIZATION_ID,
        userId: currentUser!.id,
        limit: 5,
      }),
    enabled: isEnabled,
    refetchInterval: isEnabled && isVisible ? NOTIFICATIONS_POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const invalidateNotifications = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications-unread-count'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications-recent'] }),
    ]);
  }, [queryClient]);

  const markReadMutation = useMutation({
    mutationFn: (notificationId: UUID) =>
      markSupabaseNotificationAsRead({
        notificationId,
        userId: currentUser!.id,
        organizationId: MAIN_ORGANIZATION_ID,
      }),
    onSuccess: async () => {
      await invalidateNotifications();
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () =>
      markAllSupabaseNotificationsAsRead({
        userId: currentUser!.id,
        organizationId: MAIN_ORGANIZATION_ID,
      }),
    onSuccess: async () => {
      await invalidateNotifications();
    },
  });

  return {
    isEnabled,
    unreadCount: unreadCountQuery.data ?? 0,
    recentNotifications: recentQuery.data ?? [],
    isLoading: unreadCountQuery.isLoading || recentQuery.isLoading,
    error: (unreadCountQuery.error ?? recentQuery.error) as Error | null,
    markAsRead: markReadMutation.mutateAsync,
    markAllAsRead: markAllReadMutation.mutateAsync,
    isMarking: markReadMutation.isPending || markAllReadMutation.isPending,
    refetchBell: async () => {
      await Promise.all([unreadCountQuery.refetch(), recentQuery.refetch()]);
    },
  };
}

export function useSupabaseNotificationsCenter(options: {
  page: number;
  pageSize?: number;
  onlyUnread: boolean;
}) {
  const { isSupabaseNotifications, env, currentUser, membershipStatus } = usePlatform();
  const queryClient = useQueryClient();

  const isEnabled =
    isSupabaseNotifications &&
    env.isSupabaseConfigured &&
    Boolean(currentUser?.id) &&
    membershipStatus === 'active';

  const pageSize = options.pageSize ?? NOTIFICATIONS_PAGE_SIZE;

  const pageQuery = useQuery({
    queryKey: [
      'supabase-notifications',
      MAIN_ORGANIZATION_ID,
      currentUser?.id ?? '',
      options.page,
      pageSize,
      options.onlyUnread,
    ],
    queryFn: () =>
      fetchSupabaseNotificationsPage({
        organizationId: MAIN_ORGANIZATION_ID,
        userId: currentUser!.id,
        page: options.page,
        pageSize,
        onlyUnread: options.onlyUnread,
      }),
    enabled: isEnabled,
    retry: false,
  });

  const unreadCountQuery = useQuery({
    queryKey: [
      'supabase-notifications-unread-count',
      MAIN_ORGANIZATION_ID,
      currentUser?.id ?? '',
    ],
    queryFn: () =>
      fetchSupabaseUnreadNotificationsCount({
        organizationId: MAIN_ORGANIZATION_ID,
        userId: currentUser!.id,
      }),
    enabled: isEnabled,
    retry: false,
  });

  const invalidateNotifications = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications-unread-count'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-notifications-recent'] }),
    ]);
  }, [queryClient]);

  const markReadMutation = useMutation({
    mutationFn: (notificationId: UUID) =>
      markSupabaseNotificationAsRead({
        notificationId,
        userId: currentUser!.id,
        organizationId: MAIN_ORGANIZATION_ID,
      }),
    onSuccess: async () => {
      await invalidateNotifications();
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () =>
      markAllSupabaseNotificationsAsRead({
        userId: currentUser!.id,
        organizationId: MAIN_ORGANIZATION_ID,
      }),
    onSuccess: async () => {
      await invalidateNotifications();
    },
  });

  return {
    isEnabled,
    items: pageQuery.data?.items ?? [],
    totalCount: pageQuery.data?.totalCount ?? 0,
    page: pageQuery.data?.page ?? options.page,
    pageSize,
    unreadCount: unreadCountQuery.data ?? 0,
    isLoading: pageQuery.isLoading || unreadCountQuery.isLoading,
    isFetching: pageQuery.isFetching,
    error: (pageQuery.error ?? unreadCountQuery.error) as Error | null,
    refetch: async () => {
      await Promise.all([pageQuery.refetch(), unreadCountQuery.refetch()]);
    },
    markAsRead: markReadMutation.mutateAsync,
    markAllAsRead: markAllReadMutation.mutateAsync,
    isMarking: markReadMutation.isPending || markAllReadMutation.isPending,
  };
}

export function useSupabaseNotificationStats() {
  const {
    isSupabaseNotifications,
    env,
    currentUser,
    currentPermissions,
    membershipStatus,
  } = usePlatform();

  const isAdmin = isGeneralAdmin(currentUser, currentPermissions);
  const isEnabled =
    isSupabaseNotifications &&
    env.isSupabaseConfigured &&
    Boolean(currentUser?.id) &&
    membershipStatus === 'active' &&
    isAdmin;

  const query = useQuery({
    queryKey: ['supabase-notification-stats', MAIN_ORGANIZATION_ID, currentUser?.id ?? ''],
    queryFn: () => fetchSupabaseNotificationStats(MAIN_ORGANIZATION_ID),
    enabled: isEnabled,
    retry: false,
  });

  return {
    isEnabled,
    isAdmin,
    stats: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error as Error | null,
    refetch: query.refetch,
  };
}

export function useSupabaseAvailabilityConflictNotices(enabledForLeader: boolean) {
  const { isSupabaseNotifications, env, currentUser, membershipStatus } = usePlatform();
  const isEnabled =
    enabledForLeader &&
    isSupabaseNotifications &&
    env.isSupabaseConfigured &&
    Boolean(currentUser?.id) &&
    membershipStatus === 'active';

  const query = useQuery({
    queryKey: [
      'supabase-notifications',
      'availability-conflicts',
      MAIN_ORGANIZATION_ID,
      currentUser?.id ?? '',
    ],
    queryFn: () =>
      fetchSupabaseUnreadAvailabilityConflictNotices({
        organizationId: MAIN_ORGANIZATION_ID,
        userId: currentUser!.id,
        limit: 5,
      }),
    enabled: isEnabled,
    retry: false,
  });

  return {
    isEnabled,
    notices: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error as Error | null,
  };
}
