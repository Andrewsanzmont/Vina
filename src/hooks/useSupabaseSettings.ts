import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePlatform } from '../contexts/PlatformContext';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import { isGeneralAdmin } from '../services/permissions';
import {
  DEFAULT_ORGANIZATION_SETTINGS,
  fetchSupabaseOrganization,
  fetchSupabaseRoleCompatibilities,
  normalizeSupabaseOrganizationSettings,
  setSupabaseRoleCompatibility,
  updateSupabaseOrganizationSettings,
  type SetRoleCompatibilityInput,
  type UpdateOrganizationSettingsInput,
} from '../services/supabase/supabaseSettingsService';

export function useSupabaseOrganizationSettingsReadOnly() {
  const {
    isSupabaseSettings,
    isSupabaseServices,
    isSupabasePlanning,
    env,
    currentUser,
    membershipStatus,
  } = usePlatform();

  const isEnabled =
    (isSupabaseSettings || isSupabaseServices || isSupabasePlanning) &&
    env.isSupabaseConfigured &&
    Boolean(currentUser?.id) &&
    membershipStatus === 'active';

  const query = useQuery({
    queryKey: ['supabase-org-settings', MAIN_ORGANIZATION_ID],
    queryFn: async () => {
      const org = await fetchSupabaseOrganization(MAIN_ORGANIZATION_ID);
      return normalizeSupabaseOrganizationSettings(org.settings);
    },
    enabled: isEnabled,
    retry: false,
  });

  return {
    isEnabled,
    settings: query.data ?? DEFAULT_ORGANIZATION_SETTINGS,
    isLoading: query.isLoading,
    error: query.error as Error | null,
    refetch: query.refetch,
  };
}

export function useSupabaseSettings() {
  const {
    isSupabaseSettings,
    env,
    currentUser,
    currentPermissions,
    membershipStatus,
  } = usePlatform();
  const queryClient = useQueryClient();

  const isAdmin = isGeneralAdmin(currentUser, currentPermissions);
  const isEnabled =
    isSupabaseSettings &&
    env.isSupabaseConfigured &&
    Boolean(currentUser?.id) &&
    membershipStatus === 'active';

  const organizationQuery = useQuery({
    queryKey: ['supabase-organization', MAIN_ORGANIZATION_ID],
    queryFn: () => fetchSupabaseOrganization(MAIN_ORGANIZATION_ID),
    enabled: isEnabled,
    retry: false,
  });

  const compatibilitiesQuery = useQuery({
    queryKey: ['supabase-role-compatibility', MAIN_ORGANIZATION_ID],
    queryFn: () => fetchSupabaseRoleCompatibilities(MAIN_ORGANIZATION_ID),
    enabled: isEnabled && isAdmin,
    retry: false,
  });

  const invalidateAfterSettingsChange = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['supabase-organization'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-org-settings'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-availability'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-planning'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-audit-logs'] }),
    ]);
  }, [queryClient]);

  const invalidateAfterCompatibilityChange = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['supabase-role-compatibility'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-planning'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-audit-logs'] }),
    ]);
  }, [queryClient]);

  const updateSettingsMutation = useMutation({
    mutationFn: (input: Omit<UpdateOrganizationSettingsInput, 'organizationId'>) =>
      updateSupabaseOrganizationSettings({
        organizationId: MAIN_ORGANIZATION_ID,
        ...input,
      }),
    onSuccess: async () => {
      await invalidateAfterSettingsChange();
    },
  });

  const setCompatibilityMutation = useMutation({
    mutationFn: (input: Omit<SetRoleCompatibilityInput, 'organizationId'>) =>
      setSupabaseRoleCompatibility({
        organizationId: MAIN_ORGANIZATION_ID,
        ...input,
      }),
    onSuccess: async () => {
      await invalidateAfterCompatibilityChange();
    },
  });

  const normalizedSettings = normalizeSupabaseOrganizationSettings(
    organizationQuery.data?.settings
  );

  return {
    isEnabled,
    isAdmin,
    organization: organizationQuery.data ?? null,
    normalizedSettings,
    compatibilities: compatibilitiesQuery.data ?? [],
    isLoadingOrganization: organizationQuery.isLoading,
    isLoadingCompatibilities: compatibilitiesQuery.isLoading,
    organizationError: organizationQuery.error as Error | null,
    compatibilitiesError: compatibilitiesQuery.error as Error | null,
    refetchOrganization: organizationQuery.refetch,
    refetchCompatibilities: compatibilitiesQuery.refetch,
    updateSettings: updateSettingsMutation.mutateAsync,
    setRoleCompatibility: setCompatibilityMutation.mutateAsync,
    isUpdatingSettings: updateSettingsMutation.isPending,
    isSavingCompatibility: setCompatibilityMutation.isPending,
  };
}
