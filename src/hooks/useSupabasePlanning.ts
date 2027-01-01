import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePlatform } from '../contexts/PlatformContext';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import {
  assignServerViaRpc,
  createPlanningDraftViaRpc,
  discardPlanningDraftViaRpc,
  executeCopyPlanningCopy,
  fetchSupabasePlanningBundle,
  publishPlanningViaRpc,
  removeAssignmentViaRpc,
  saveEventRequirementViaRpc,
  type ExecuteCopyPlanningInput,
  type SupabasePlanningBundle,
} from '../services/supabase/supabasePlanningService';
import type { UUID } from '../types/domain';

export type PlanningSaveState = 'idle' | 'saving' | 'saved' | 'error';

export function getSupabasePlanningQueryKey(ministryId: UUID) {
  return ['supabase-planning', MAIN_ORGANIZATION_ID, ministryId] as const;
}

const EMPTY_PLANNING_BUNDLE: SupabasePlanningBundle = {
  ministryId: '',
  events: [],
  eventMinistries: [],
  revisions: [],
  requirements: [],
  assignments: [],
  publicationBatches: [],
  profilesById: {},
};

export function useSupabasePlanning(ministryId: UUID) {
  const { env, isSupabasePlanning, currentUser } = usePlatform();
  const queryClient = useQueryClient();

  const [saveState, setSaveState] = useState<PlanningSaveState>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [lastSaveError, setLastSaveError] = useState<string | null>(null);

  const enabled =
    isSupabasePlanning &&
    env.isSupabaseConfigured &&
    Boolean(currentUser && currentUser.account_status === 'active') &&
    Boolean(ministryId);

  const query = useQuery<SupabasePlanningBundle, Error>({
    queryKey: getSupabasePlanningQueryKey(ministryId || 'none'),
    queryFn: () =>
      fetchSupabasePlanningBundle({
        organizationId: MAIN_ORGANIZATION_ID,
        ministryId,
      }),
    enabled,
    retry: false,
  });

  const invalidatePlanningAndEvents = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['supabase-planning'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-events'] }),
      queryClient.invalidateQueries({ queryKey: ['supabase-event-detail'] }),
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

  const markSaving = useCallback(() => {
    setSaveState('saving');
    setLastSaveError(null);
  }, []);

  const markSaved = useCallback(() => {
    setSaveState('saved');
    setLastSavedAt(new Date().toISOString());
    setLastSaveError(null);
  }, []);

  const markError = useCallback((err: unknown) => {
    setSaveState('error');
    setLastSaveError(err instanceof Error ? err.message : 'Error al guardar en Supabase.');
  }, []);

  const createDraftMut = useMutation({
    mutationFn: async (input: Parameters<typeof createPlanningDraftViaRpc>[0]) => {
      markSaving();
      try {
        const res = await createPlanningDraftViaRpc(input);
        await invalidatePlanningAndEvents();
        markSaved();
        return res;
      } catch (err) {
        markError(err);
        throw err;
      }
    },
  });

  const saveRequirementMut = useMutation({
    mutationFn: async (input: Parameters<typeof saveEventRequirementViaRpc>[0]) => {
      markSaving();
      try {
        const res = await saveEventRequirementViaRpc(input);
        await invalidatePlanningAndEvents();
        markSaved();
        return res;
      } catch (err) {
        markError(err);
        throw err;
      }
    },
  });

  const assignServerMut = useMutation({
    mutationFn: async (input: Parameters<typeof assignServerViaRpc>[0]) => {
      markSaving();
      try {
        const res = await assignServerViaRpc(input);
        await invalidatePlanningAndEvents();
        markSaved();
        return res;
      } catch (err) {
        markError(err);
        throw err;
      }
    },
  });

  const removeAssignmentMut = useMutation({
    mutationFn: async (input: Parameters<typeof removeAssignmentViaRpc>[0]) => {
      markSaving();
      try {
        await removeAssignmentViaRpc(input);
        await invalidatePlanningAndEvents();
        markSaved();
      } catch (err) {
        markError(err);
        throw err;
      }
    },
  });

  const discardDraftMut = useMutation({
    mutationFn: async (input: Parameters<typeof discardPlanningDraftViaRpc>[0]) => {
      markSaving();
      try {
        await discardPlanningDraftViaRpc(input);
        await invalidatePlanningAndEvents();
        markSaved();
      } catch (err) {
        markError(err);
        throw err;
      }
    },
  });

  const publishPlanningMut = useMutation({
    mutationFn: async (input: Parameters<typeof publishPlanningViaRpc>[0]) => {
      markSaving();
      try {
        const res = await publishPlanningViaRpc(input);
        await invalidatePlanningAndEvents();
        markSaved();
        return res;
      } catch (err) {
        markError(err);
        throw err;
      }
    },
  });

  const copyPlanningMut = useMutation({
    mutationFn: async (input: ExecuteCopyPlanningInput) => {
      markSaving();
      try {
        const res = await executeCopyPlanningCopy(input);
        markSaved();
        return res;
      } catch (err) {
        markError(err);
        throw err;
      } finally {
        await invalidatePlanningAndEvents();
      }
    },
  });

  const verifySavedAndRefresh = useCallback(async () => {
    if (!enabled) return;
    if (
      createDraftMut.isPending ||
      saveRequirementMut.isPending ||
      assignServerMut.isPending ||
      removeAssignmentMut.isPending ||
      discardDraftMut.isPending ||
      publishPlanningMut.isPending ||
      copyPlanningMut.isPending
    ) {
      throw new Error('Espera a que terminen de guardarse los cambios pendientes.');
    }
    const res = await query.refetch();
    if (res.error) {
      markError(res.error);
      throw res.error;
    }
    markSaved();
  }, [
    assignServerMut.isPending,
    copyPlanningMut.isPending,
    createDraftMut.isPending,
    discardDraftMut.isPending,
    enabled,
    markError,
    markSaved,
    publishPlanningMut.isPending,
    query,
    removeAssignmentMut.isPending,
    saveRequirementMut.isPending,
  ]);

  const isMutating =
    createDraftMut.isPending ||
    saveRequirementMut.isPending ||
    assignServerMut.isPending ||
    removeAssignmentMut.isPending ||
    discardDraftMut.isPending ||
    publishPlanningMut.isPending ||
    copyPlanningMut.isPending;

  const bundle = enabled ? query.data ?? EMPTY_PLANNING_BUNDLE : EMPTY_PLANNING_BUNDLE;

  return {
    enabled,
    isSupabasePlanning,
    ...bundle,
    isLoading: enabled ? query.isLoading : false,
    isFetching: enabled ? query.isFetching : false,
    error: enabled ? query.error : null,
    isMutating,
    saveState: isMutating ? ('saving' as const) : saveState,
    lastSavedAt,
    lastSaveError,
    refetch: query.refetch,
    invalidatePlanningAndEvents,
    verifySavedAndRefresh,
    createDraft: createDraftMut.mutateAsync,
    saveRequirement: saveRequirementMut.mutateAsync,
    assignServer: assignServerMut.mutateAsync,
    removeAssignment: removeAssignmentMut.mutateAsync,
    discardDraft: discardDraftMut.mutateAsync,
    publishPlanning: publishPlanningMut.mutateAsync,
    copyPlanning: copyPlanningMut.mutateAsync,
  };
}
