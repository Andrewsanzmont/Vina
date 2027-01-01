import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePlatform } from '../contexts/PlatformContext';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import {
  addSupabaseMinistryMember,
  archiveSupabaseMinistryMember,
  cancelSupabaseJoinRequest,
  createSupabaseMinistry,
  createSupabaseMinistryArea,
  createSupabaseServiceRole,
  createSupabaseTeam,
  fetchSupabaseMinistriesBundle,
  resolveSupabaseJoinRequest,
  setSupabaseAreaLeader,
  setSupabaseAreaMember,
  setSupabaseMinistryLeader,
  setSupabaseTeamLeader,
  setSupabaseTeamMember,
  setSupabaseUserServiceRole,
  submitSupabaseJoinRequest,
  updateSupabaseMinistry,
  updateSupabaseMinistryArea,
  updateSupabaseServiceRole,
  updateSupabaseTeam,
  type SupabaseMinistriesBundle,
} from '../services/supabase/supabaseMinistriesService';
import { SUPABASE_ADMIN_USERS_QUERY_KEY } from './useSupabaseAdminUsers';
import type { SupabaseMinistryStatus, UUID } from '../types/domain';

export const SUPABASE_MINISTRIES_QUERY_KEY = ['supabase-ministries', MAIN_ORGANIZATION_ID] as const;

const EMPTY_BUNDLE: SupabaseMinistriesBundle = {
  ministries: [],
  areas: [],
  areaMemberships: [],
  teams: [],
  serviceRoles: [],
  ministryMemberships: [],
  teamMemberships: [],
  userServiceRoles: [],
  joinRequests: [],
  permissionAssignments: [],
  activeUsers: [],
  profilesById: {},
};

export function useSupabaseMinistries() {
  const { env, isSupabaseMinistries, currentUser, refreshAuthSession } = usePlatform();
  const queryClient = useQueryClient();

  const enabled =
    isSupabaseMinistries &&
    env.isSupabaseConfigured &&
    Boolean(currentUser && currentUser.account_status === 'active');

  const query = useQuery<SupabaseMinistriesBundle, Error>({
    queryKey: SUPABASE_MINISTRIES_QUERY_KEY,
    queryFn: () => fetchSupabaseMinistriesBundle(MAIN_ORGANIZATION_ID),
    enabled,
    retry: false,
  });

  const invalidateMinistries = useCallback(
    async (options?: { includePermissionsAndUsers?: boolean }) => {
      const tasks: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: SUPABASE_MINISTRIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ['supabase-notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['supabase-notifications-unread-count'] }),
        queryClient.invalidateQueries({ queryKey: ['supabase-notifications-recent'] }),
        queryClient.invalidateQueries({ queryKey: ['supabase-notification-stats'] }),
        queryClient.invalidateQueries({ queryKey: ['supabase-audit-logs'] }),
      ];
      if (options?.includePermissionsAndUsers) {
        tasks.push(
          queryClient.invalidateQueries({ queryKey: SUPABASE_ADMIN_USERS_QUERY_KEY }),
          refreshAuthSession().catch(() => null)
        );
      }
      await Promise.all(tasks);
    },
    [queryClient, refreshAuthSession]
  );

  const createMinistryMut = useMutation({
    mutationFn: createSupabaseMinistry,
    onSuccess: () => invalidateMinistries(),
  });

  const updateMinistryMut = useMutation({
    mutationFn: updateSupabaseMinistry,
    onSuccess: () => invalidateMinistries(),
  });

  const createAreaMut = useMutation({
    mutationFn: createSupabaseMinistryArea,
    onSuccess: () => invalidateMinistries(),
  });

  const updateAreaMut = useMutation({
    mutationFn: updateSupabaseMinistryArea,
    onSuccess: () => invalidateMinistries(),
  });

  const createTeamMut = useMutation({
    mutationFn: createSupabaseTeam,
    onSuccess: () => invalidateMinistries(),
  });

  const updateTeamMut = useMutation({
    mutationFn: updateSupabaseTeam,
    onSuccess: () => invalidateMinistries(),
  });

  const createRoleMut = useMutation({
    mutationFn: createSupabaseServiceRole,
    onSuccess: () => invalidateMinistries(),
  });

  const updateRoleMut = useMutation({
    mutationFn: updateSupabaseServiceRole,
    onSuccess: () => invalidateMinistries(),
  });

  const setMinistryLeaderMut = useMutation({
    mutationFn: setSupabaseMinistryLeader,
    onSuccess: () => invalidateMinistries({ includePermissionsAndUsers: true }),
  });

  const setAreaLeaderMut = useMutation({
    mutationFn: setSupabaseAreaLeader,
    onSuccess: () => invalidateMinistries({ includePermissionsAndUsers: true }),
  });

  const setAreaMemberMut = useMutation({
    mutationFn: setSupabaseAreaMember,
    onSuccess: () => invalidateMinistries(),
  });

  const setTeamLeaderMut = useMutation({
    mutationFn: setSupabaseTeamLeader,
    onSuccess: () => invalidateMinistries({ includePermissionsAndUsers: true }),
  });

  const addMemberMut = useMutation({
    mutationFn: addSupabaseMinistryMember,
    onSuccess: () => invalidateMinistries(),
  });

  const archiveMemberMut = useMutation({
    mutationFn: archiveSupabaseMinistryMember,
    onSuccess: () => invalidateMinistries(),
  });

  const setTeamMemberMut = useMutation({
    mutationFn: setSupabaseTeamMember,
    onSuccess: () => invalidateMinistries(),
  });

  const setUserServiceRoleMut = useMutation({
    mutationFn: setSupabaseUserServiceRole,
    onSuccess: () => invalidateMinistries(),
  });

  const submitJoinMut = useMutation({
    mutationFn: submitSupabaseJoinRequest,
    onSuccess: () => invalidateMinistries(),
  });

  const cancelJoinMut = useMutation({
    mutationFn: cancelSupabaseJoinRequest,
    onSuccess: () => invalidateMinistries(),
  });

  const resolveJoinMut = useMutation({
    mutationFn: resolveSupabaseJoinRequest,
    onSuccess: () => invalidateMinistries({ includePermissionsAndUsers: true }),
  });

  const createMinistryWithStructure = useCallback(
    async (input: {
      name: string;
      description?: string;
      icon: string;
      color: string;
      areas: Array<{ name: string; description?: string }>;
      teams: Array<{ name: string; description?: string }>;
      roles: Array<{ name: string; description?: string }>;
      leaderUserIds: UUID[];
    }) => {
      const created = await createSupabaseMinistry({
        name: input.name,
        description: input.description,
        icon: input.icon,
        color: input.color,
      });

      const warnings: string[] = [];

      for (const area of input.areas) {
        if (!area.name.trim()) continue;
        try {
          await createSupabaseMinistryArea({
            ministryId: created.id,
            name: area.name,
            description: area.description,
          });
        } catch (err) {
          warnings.push(
            `Subárea "${area.name}": ${err instanceof Error ? err.message : 'error al crear'}`
          );
        }
      }

      for (const team of input.teams) {
        if (!team.name.trim()) continue;
        try {
          await createSupabaseTeam({
            ministryId: created.id,
            name: team.name,
            description: team.description,
          });
        } catch (err) {
          warnings.push(
            `Equipo "${team.name}": ${err instanceof Error ? err.message : 'error al crear'}`
          );
        }
      }

      for (const role of input.roles) {
        if (!role.name.trim()) continue;
        try {
          await createSupabaseServiceRole({
            ministryId: created.id,
            name: role.name,
            description: role.description,
          });
        } catch (err) {
          warnings.push(
            `Función "${role.name}": ${err instanceof Error ? err.message : 'error al crear'}`
          );
        }
      }

      for (const userId of input.leaderUserIds) {
        try {
          await setSupabaseMinistryLeader({
            ministryId: created.id,
            userId,
            enabled: true,
          });
        } catch (err) {
          warnings.push(
            `Líder ${userId}: ${err instanceof Error ? err.message : 'error al asignar'}`
          );
        }
      }

      await invalidateMinistries({ includePermissionsAndUsers: input.leaderUserIds.length > 0 });
      return { ministry: created, warnings };
    },
    [invalidateMinistries]
  );

  const bundle = enabled ? query.data ?? EMPTY_BUNDLE : EMPTY_BUNDLE;

  const isMutating =
    createMinistryMut.isPending ||
    updateMinistryMut.isPending ||
    createAreaMut.isPending ||
    updateAreaMut.isPending ||
    createTeamMut.isPending ||
    updateTeamMut.isPending ||
    createRoleMut.isPending ||
    updateRoleMut.isPending ||
    setMinistryLeaderMut.isPending ||
    setAreaLeaderMut.isPending ||
    setAreaMemberMut.isPending ||
    setTeamLeaderMut.isPending ||
    addMemberMut.isPending ||
    archiveMemberMut.isPending ||
    setTeamMemberMut.isPending ||
    setUserServiceRoleMut.isPending ||
    submitJoinMut.isPending ||
    cancelJoinMut.isPending ||
    resolveJoinMut.isPending;

  return {
    enabled,
    isSupabaseMinistries,
    ministries: bundle.ministries,
    areas: bundle.areas,
    areaMemberships: bundle.areaMemberships,
    teams: bundle.teams,
    serviceRoles: bundle.serviceRoles,
    ministryMemberships: bundle.ministryMemberships,
    teamMemberships: bundle.teamMemberships,
    userServiceRoles: bundle.userServiceRoles,
    joinRequests: bundle.joinRequests,
    permissionAssignments: bundle.permissionAssignments,
    activeUsers: bundle.activeUsers,
    profilesById: bundle.profilesById,
    isLoading: enabled ? query.isLoading : false,
    isFetching: enabled ? query.isFetching : false,
    error: enabled ? query.error : null,
    isMutating,
    refetch: query.refetch,
    invalidateMinistries,
    createMinistry: createMinistryMut.mutateAsync,
    updateMinistry: updateMinistryMut.mutateAsync,
    createMinistryWithStructure,
    createArea: createAreaMut.mutateAsync,
    updateArea: (params: {
      areaId: UUID;
      name?: string;
      description?: string | null;
      parentAreaId?: UUID | null;
      status?: SupabaseMinistryStatus;
    }) => updateAreaMut.mutateAsync(params),
    createTeam: createTeamMut.mutateAsync,
    updateTeam: (params: {
      teamId: UUID;
      name?: string;
      description?: string | null;
      areaId?: UUID | null;
      status?: SupabaseMinistryStatus;
    }) => updateTeamMut.mutateAsync(params),
    createServiceRole: createRoleMut.mutateAsync,
    updateServiceRole: (params: {
      roleId: UUID;
      name?: string;
      description?: string | null;
      areaId?: UUID | null;
      status?: SupabaseMinistryStatus;
    }) => updateRoleMut.mutateAsync(params),
    setMinistryLeader: setMinistryLeaderMut.mutateAsync,
    setAreaLeader: setAreaLeaderMut.mutateAsync,
    setAreaMember: setAreaMemberMut.mutateAsync,
    setTeamLeader: setTeamLeaderMut.mutateAsync,
    addMember: addMemberMut.mutateAsync,
    archiveMember: archiveMemberMut.mutateAsync,
    setTeamMember: setTeamMemberMut.mutateAsync,
    setUserServiceRole: setUserServiceRoleMut.mutateAsync,
    submitJoinRequest: submitJoinMut.mutateAsync,
    cancelJoinRequest: cancelJoinMut.mutateAsync,
    resolveJoinRequest: resolveJoinMut.mutateAsync,
  };
}
