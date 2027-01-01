import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  Copy,
  Edit3,
  FileSpreadsheet,
  FolderPlus,
  Layers,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Send,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ConfirmationBadge, PlanningStatusBadge } from '../../components/ui/StatusBadge';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { useSupabasePlanning } from '../../hooks/useSupabasePlanning';
import { useSupabaseOrganizationSettingsReadOnly } from '../../hooks/useSupabaseSettings';
import {
  canManageMinistry,
  getManageableAreaIds,
  getManageableMinistryIds,
  isGeneralAdmin,
} from '../../services/permissions';
import {
  classifyCopyPlanningOutcome,
  derivePlanningStatus,
  isOccupyingAssignmentStatus,
  type ActiveAssignmentConflictCandidate,
} from '../../services/supabase/supabasePlanningService';
import type {
  PlanningStatus,
  SupabaseEventMinistryRow,
  SupabaseEventRequirementRow,
  SupabaseEventRow,
  SupabasePlanningRevisionRow,
  SupabasePublicAssignmentRow,
  SupabaseServiceRoleRow,
  SupabaseTeamRow,
  UUID,
} from '../../types/domain';
import {
  formatDateShortEs,
  getTodayLocalSantiago,
  utcIsoToLocalSantiago,
} from '../../utils/datetime';
import {
  CopyPlanningModal,
  PublishPreviewModal,
  RequirementEditorModal,
  ServerPickerModal,
  TeamsReferencePanel,
  type CopyPlanningMeetingOption,
  type DraftPublishCandidate,
  type SupabaseSlotPickerTarget,
} from './SupabasePlannerModals';

type PeriodScope = 'meeting' | 'day' | 'week' | 'month' | 'year' | 'custom';
type StatusFilter = 'all' | PlanningStatus;

interface MatrixRowKey {
  key: string;
  role: SupabaseServiceRoleRow;
  teamId: UUID | null;
  team?: SupabaseTeamRow;
}

interface RequirementModalState {
  event: SupabaseEventRow;
  eventMinistry?: SupabaseEventMinistryRow;
  revisionId: UUID;
  existingRequirement: SupabaseEventRequirementRow | null;
}

export const SupabasePlannerView: React.FC = () => {
  const { eventId: routeEventId } = useParams<{ eventId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { currentUser, currentPermissions } = usePlatform();
  const { showToast } = useToast();

  const {
    ministries,
    teams,
    serviceRoles,
    areas,
    createServiceRole,
    ministryMemberships,
    teamMemberships,
    userServiceRoles,
    activeUsers,
    profilesById: ministryProfilesById,
    isLoading: ministriesLoading,
    error: ministriesError,
    refetch: refetchMinistries,
  } = useSupabaseMinistries();
  const { settings: orgSettings } = useSupabaseOrganizationSettingsReadOnly();

  const todayLocal = getTodayLocalSantiago();
  const selectedMinistryId = searchParams.get('ministryId') ?? '';
  const selectedAreaParam = searchParams.get('areaId') ?? '';

  const activeMinistries = useMemo(
    () =>
      ministries
        .filter((m) => m.status === 'active')
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [ministries]
  );

  const manageableMinistryIds = useMemo(() => {
    if (!currentUser) return [];
    return getManageableMinistryIds(
      currentUser,
      currentPermissions,
      activeMinistries.map((m) => m.id)
    );
  }, [currentUser, currentPermissions, activeMinistries]);

  const roleMinistries = useMemo(() => activeMinistries
    .filter((m) => canManageMinistry(currentUser, currentPermissions, m.id))
    .map(({ id, name }) => ({
      id, name,
      areas: areas.filter((a) => a.ministry_id === id && a.status === 'active'),
      roles: serviceRoles.filter((r) => r.ministry_id === id && r.status === 'active'),
    })), [activeMinistries, currentUser, currentPermissions, areas, serviceRoles]);

  const activeMinistryId = manageableMinistryIds.includes(selectedMinistryId)
    ? selectedMinistryId
    : manageableMinistryIds[0] ?? '';

  const currentMinistry = activeMinistries.find((m) => m.id === activeMinistryId) ?? null;

  const {
    events,
    eventMinistries,
    revisions,
    requirements,
    assignments,
    publicationBatches,
    profilesById: planningProfilesById,
    isLoading: planningLoading,
    isFetching: planningFetching,
    error: planningError,
    isMutating,
    saveState,
    lastSavedAt,
    lastSaveError,
    refetch: refetchPlanning,
    verifySavedAndRefresh,
    createDraft,
    saveRequirement,
    assignServer,
    removeAssignment,
    discardDraft,
    publishPlanning,
    copyPlanning,
  } = useSupabasePlanning(activeMinistryId);

  const mergedProfilesById = useMemo(
    () => ({ ...ministryProfilesById, ...planningProfilesById }),
    [ministryProfilesById, planningProfilesById]
  );

  const [periodScope, setPeriodScope] = useState<PeriodScope>(
    routeEventId ? 'meeting' : 'month'
  );
  const [selectedMonth, setSelectedMonth] = useState<string>(todayLocal.slice(0, 7));
  const [selectedYear, setSelectedYear] = useState<string>(todayLocal.slice(0, 4));
  const [customFrom, setCustomFrom] = useState<string>(todayLocal);
  const [customTo, setCustomTo] = useState<string>(() => {
    const [y, m] = todayLocal.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${todayLocal.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;
  });
  const [selectedMeetingId, setSelectedMeetingId] = useState<string>(routeEventId ?? '');
  const [filterTeamId, setFilterTeamId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Toggle por evento entre borrador y versión publicada cuando existen ambas
  const [revisionViewModeByEvent, setRevisionViewModeByEvent] = useState<
    Record<UUID, 'draft' | 'published'>
  >({});

  // Selección explícita múltiple de reuniones (para publicación o copia de estructura)
  const [selectedEventIds, setSelectedEventIds] = useState<UUID[]>([]);

  // Modales y paneles
  const [teamsPanelOpen, setTeamsPanelOpen] = useState(false);
  const [requirementModal, setRequirementModal] = useState<RequirementModalState | null>(null);
  const [slotPickerTarget, setSlotPickerTarget] = useState<SupabaseSlotPickerTarget | null>(null);
  const [copyModalState, setCopyModalState] = useState<{
    open: boolean;
    sourceEventId: UUID | null;
    sourceRevisionMode?: 'draft' | 'published';
  }>({ open: false, sourceEventId: null });
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [discardTarget, setDiscardTarget] = useState<{
    revision: SupabasePlanningRevisionRow;
    eventName: string;
  } | null>(null);

  useEffect(() => {
    if (routeEventId) {
      setSelectedMeetingId(routeEventId);
      setPeriodScope('meeting');
    }
  }, [routeEventId]);

  useEffect(() => {
    setSelectedEventIds([]);
    setFilterTeamId('all');
  }, [activeMinistryId]);

  // Permisos del usuario actual sobre activeMinistryId
  const isAdmin = isGeneralAdmin(currentUser, currentPermissions);
  const isMinistryLeader = Boolean(
    currentUser &&
      activeMinistryId &&
      currentPermissions.some(
        (p) =>
          p.profile_id === currentUser.id &&
          p.role === 'ministry_leader' &&
          p.ministry_id === activeMinistryId
      )
  );
  const hasFullMinistryAccess = isAdmin || isMinistryLeader;
  const manageableAreaIds = useMemo(() => {
    if (!currentUser || !activeMinistryId) return [] as UUID[];
    return getManageableAreaIds(currentUser, currentPermissions, activeMinistryId);
  }, [currentUser, currentPermissions, activeMinistryId]);
  const isAreaLeaderOnly = !hasFullMinistryAccess && manageableAreaIds.length > 0;

  const activeMinistryAreas = useMemo(
    () =>
      areas
        .filter((a) => a.ministry_id === activeMinistryId && a.status === 'active')
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [areas, activeMinistryId]
  );

  const selectedAreaScope: 'all' | 'none' | UUID = useMemo(() => {
    if (isAreaLeaderOnly) {
      return manageableAreaIds.includes(selectedAreaParam)
        ? selectedAreaParam
        : manageableAreaIds[0];
    }
    if (selectedAreaParam === 'none') return 'none';
    if (selectedAreaParam && activeMinistryAreas.some((a) => a.id === selectedAreaParam)) {
      return selectedAreaParam;
    }
    return 'all';
  }, [isAreaLeaderOnly, manageableAreaIds, selectedAreaParam, activeMinistryAreas]);

  const currentAreaLabel = useMemo(() => {
    if (selectedAreaScope === 'all') return 'Todas las subáreas';
    if (selectedAreaScope === 'none') return 'Sin subárea (ministerio)';
    return activeMinistryAreas.find((a) => a.id === selectedAreaScope)?.name ?? 'Subárea';
  }, [selectedAreaScope, activeMinistryAreas]);

  const canManageRequirementsAndPublish =
    hasFullMinistryAccess ||
    (isAreaLeaderOnly &&
      selectedAreaScope !== 'all' &&
      selectedAreaScope !== 'none' &&
      manageableAreaIds.includes(selectedAreaScope));

  const teamLeaderTeamIds = useMemo(() => {
    if (!currentUser || !activeMinistryId) return [] as UUID[];
    return currentPermissions
      .filter(
        (p) =>
          p.profile_id === currentUser.id &&
          p.role === 'team_leader' &&
          p.ministry_id === activeMinistryId &&
          p.team_id
      )
      .map((p) => p.team_id as UUID);
  }, [currentUser, currentPermissions, activeMinistryId]);

  const ministryTeams = useMemo(
    () =>
      teams
        .filter((t) => t.ministry_id === activeMinistryId && t.status === 'active')
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [teams, activeMinistryId]
  );

  const teamsById = useMemo(() => {
    const map: Record<UUID, SupabaseTeamRow> = {};
    for (const t of teams) {
      if (t.ministry_id === activeMinistryId) map[t.id] = t;
    }
    return map;
  }, [teams, activeMinistryId]);

  const activeMinistryRoles = useMemo(
    () =>
      serviceRoles
        .filter((r) => r.ministry_id === activeMinistryId && r.status === 'active')
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [serviceRoles, activeMinistryId]
  );

  const rolesById = useMemo(() => {
    const map: Record<UUID, SupabaseServiceRoleRow> = {};
    for (const r of serviceRoles) {
      if (r.ministry_id === activeMinistryId) map[r.id] = r;
    }
    return map;
  }, [serviceRoles, activeMinistryId]);

  const eventMinistryByEventId = useMemo(() => {
    const map: Record<UUID, SupabaseEventMinistryRow> = {};
    for (const em of eventMinistries) {
      if (em.ministry_id === activeMinistryId && em.status === 'active') {
        map[em.event_id] = em;
      }
    }
    return map;
  }, [eventMinistries, activeMinistryId]);

  // Preindexado de revisiones, requerimientos y asignaciones por evento/revisión respetando subárea
  const revisionsByEventId = useMemo(() => {
    const map: Record<
      UUID,
      {
        draft: SupabasePlanningRevisionRow | null;
        published: SupabasePlanningRevisionRow | null;
        allDrafts: SupabasePlanningRevisionRow[];
        allPublished: SupabasePlanningRevisionRow[];
        status: PlanningStatus;
      }
    > = {};

    for (const ev of events) {
      const allEvRevs = revisions.filter(
        (r) => r.event_id === ev.id && r.ministry_id === activeMinistryId
      );
      const scopedRevs = allEvRevs.filter((r) => {
        if (selectedAreaScope === 'all') return true;
        if (selectedAreaScope === 'none') return r.area_id == null;
        return r.area_id === selectedAreaScope;
      });
      const allDrafts = scopedRevs.filter((r) => r.status === 'draft');
      const allPublished = scopedRevs.filter((r) => r.status === 'published');
      const draft =
        (selectedAreaScope === 'all' ? allDrafts.find((r) => r.area_id == null) : undefined) ??
        allDrafts[0] ??
        null;
      const published =
        (selectedAreaScope === 'all' ? allPublished.find((r) => r.area_id == null) : undefined) ??
        allPublished[0] ??
        null;
      map[ev.id] = {
        draft,
        published,
        allDrafts,
        allPublished,
        status: derivePlanningStatus(draft, published),
      };
    }
    return map;
  }, [events, revisions, activeMinistryId, selectedAreaScope]);

  const requirementsByRevisionId = useMemo(() => {
    const map: Record<UUID, SupabaseEventRequirementRow[]> = {};
    for (const req of requirements) {
      if (req.ministry_id !== activeMinistryId) continue;
      if (!map[req.planning_revision_id]) map[req.planning_revision_id] = [];
      map[req.planning_revision_id].push(req);
    }
    return map;
  }, [requirements, activeMinistryId]);

  const assignmentsByRevisionId = useMemo(() => {
    const map: Record<UUID, SupabasePublicAssignmentRow[]> = {};
    for (const a of assignments) {
      if (a.ministry_id !== activeMinistryId) continue;
      if (!map[a.planning_revision_id]) map[a.planning_revision_id] = [];
      map[a.planning_revision_id].push(a);
    }
    return map;
  }, [assignments, activeMinistryId]);

  const eventsWithLocal = useMemo(
    () =>
      events.map((ev) => ({
        event: ev,
        startLocal: utcIsoToLocalSantiago(ev.starts_at),
        endLocal: utcIsoToLocalSantiago(ev.ends_at),
      })),
    [events]
  );

  const nextUpcomingEvent = useMemo(
    () =>
      eventsWithLocal.find((e) => e.startLocal.dateLocal >= todayLocal) ??
      eventsWithLocal[0] ??
      null,
    [eventsWithLocal, todayLocal]
  );

  // Filtrado por período y estado de planificación
  const periodEvents = useMemo(() => {
    if (periodScope === 'meeting') {
      const targetId = routeEventId || selectedMeetingId || nextUpcomingEvent?.event.id;
      return targetId ? eventsWithLocal.filter((e) => e.event.id === targetId) : [];
    }
    if (periodScope === 'day') {
      const refDate =
        (routeEventId
          ? eventsWithLocal.find((e) => e.event.id === routeEventId)?.startLocal.dateLocal
          : undefined) ??
        nextUpcomingEvent?.startLocal.dateLocal ??
        todayLocal;
      return eventsWithLocal.filter((e) => e.startLocal.dateLocal === refDate);
    }
    if (periodScope === 'week') {
      const refDate = nextUpcomingEvent?.startLocal.dateLocal ?? todayLocal;
      const startMs = Date.parse(`${refDate}T00:00:00Z`);
      const endMs = startMs + 7 * 86_400_000;
      return eventsWithLocal.filter((e) => {
        const ms = Date.parse(`${e.startLocal.dateLocal}T00:00:00Z`);
        return ms >= startMs && ms < endMs;
      });
    }
    if (periodScope === 'month') {
      return eventsWithLocal.filter((e) =>
        e.startLocal.dateLocal.startsWith(selectedMonth)
      );
    }
    if (periodScope === 'year') {
      return eventsWithLocal.filter((e) =>
        e.startLocal.dateLocal.startsWith(selectedYear)
      );
    }
    return eventsWithLocal.filter(
      (e) =>
        e.startLocal.dateLocal >= customFrom && e.startLocal.dateLocal <= customTo
    );
  }, [
    eventsWithLocal,
    periodScope,
    routeEventId,
    selectedMeetingId,
    nextUpcomingEvent,
    todayLocal,
    selectedMonth,
    selectedYear,
    customFrom,
    customTo,
  ]);

  const visibleMeetings = useMemo(() => {
    return periodEvents.filter(({ event }) => {
      if (statusFilter === 'all') return true;
      const st = revisionsByEventId[event.id]?.status ?? 'unplanned';
      return st === statusFilter;
    });
  }, [periodEvents, statusFilter, revisionsByEventId]);

  const getDisplayedRevisionForEvent = (evId: UUID): SupabasePlanningRevisionRow | null => {
    const entry = revisionsByEventId[evId];
    if (!entry) return null;
    if (entry.draft && entry.published) {
      const pref = revisionViewModeByEvent[evId] ?? 'draft';
      return pref === 'published' ? entry.published : entry.draft;
    }
    return entry.draft ?? entry.published ?? null;
  };

  // Filas únicas (función × equipo opcional) a partir de requerimientos reales visibles
  const matrixRows: MatrixRowKey[] = useMemo(() => {
    const map = new Map<string, MatrixRowKey>();
    for (const { event } of visibleMeetings) {
      const rev = getDisplayedRevisionForEvent(event.id);
      if (!rev) continue;
      const reqs = requirementsByRevisionId[rev.id] ?? [];
      for (const req of reqs) {
        if (filterTeamId === 'none' && req.team_id !== null) continue;
        if (
          filterTeamId !== 'all' &&
          filterTeamId !== 'none' &&
          req.team_id !== filterTeamId
        ) {
          continue;
        }
        const role = rolesById[req.service_role_id];
        if (!role) continue;
        const key = `${req.service_role_id}::${req.team_id ?? 'none'}`;
        if (!map.has(key)) {
          map.set(key, {
            key,
            role,
            teamId: req.team_id ?? null,
            team: req.team_id ? teamsById[req.team_id] : undefined,
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const byRole = a.role.name.localeCompare(b.role.name, 'es');
      if (byRole !== 0) return byRole;
      return (a.team?.name ?? '').localeCompare(b.team?.name ?? '', 'es');
    });
  }, [visibleMeetings, revisionsByEventId, revisionViewModeByEvent, requirementsByRevisionId, filterTeamId, rolesById, teamsById]);

  // Opciones para Copiar Planificación (todas las reuniones participantes del ministerio)
  const copyMeetingOptions: CopyPlanningMeetingOption[] = useMemo(() => {
    return events.map((ev) => {
      const entry = revisionsByEventId[ev.id];
      const draftRevision = entry?.draft ?? null;
      const publishedRevision = entry?.published ?? null;
      const draftRequirements = draftRevision ? requirementsByRevisionId[draftRevision.id] ?? [] : [];
      const draftAssignments = draftRevision ? assignmentsByRevisionId[draftRevision.id] ?? [] : [];
      const publishedRequirements = publishedRevision ? requirementsByRevisionId[publishedRevision.id] ?? [] : [];
      const publishedAssignments = publishedRevision ? assignmentsByRevisionId[publishedRevision.id] ?? [] : [];
      return {
        event: ev,
        eventMinistry: eventMinistryByEventId[ev.id],
        draftRevision,
        publishedRevision,
        draftRequirements,
        draftAssignments,
        publishedRequirements,
        publishedAssignments,
        hasAnyRequirements: draftRequirements.length > 0 || publishedRequirements.length > 0,
      };
    });
  }, [events, revisionsByEventId, requirementsByRevisionId, assignmentsByRevisionId, eventMinistryByEventId]);

  // Conjuntos de elegibilidad ya cargados en memoria para la vista previa de copia
  const copyEligibilitySets = useMemo(() => {
    const activeUserIds = new Set<UUID>(activeUsers.map((u) => u.userId));
    const ministryMemberIds = new Set<UUID>(
      ministryMemberships
        .filter((mm) => mm.ministry_id === activeMinistryId && mm.status === 'active')
        .map((mm) => mm.user_id)
    );
    const enabledRoleKeys = new Set<string>(
      userServiceRoles
        .filter((ur) => ur.ministry_id === activeMinistryId && ur.status === 'active')
        .map((ur) => `${ur.user_id}::${ur.service_role_id}`)
    );
    const teamMemberKeys = new Set<string>(
      teamMemberships
        .filter((tm) => tm.status === 'active')
        .map((tm) => `${tm.user_id}::${tm.team_id}`)
    );
    return { activeUserIds, ministryMemberIds, enabledRoleKeys, teamMemberKeys };
  }, [activeUsers, ministryMemberships, userServiceRoles, teamMemberships, activeMinistryId]);

  const hasFutureCopyTarget = useMemo(() => {
    const nowMs = Date.now();
    return events.filter((ev) => ev.status === 'scheduled' && Date.parse(ev.starts_at) > nowMs).length > 0;
  }, [events]);

  // Turnos activos en memoria por servidor (en TODAS las subáreas del ministerio para continuidad y conflictos)
  const existingAssignmentsByUserId = useMemo(() => {
    const map: Record<UUID, ActiveAssignmentConflictCandidate[]> = {};
    for (const ev of events) {
      if (ev.status !== 'scheduled') continue;
      const revs = revisions.filter(
        (r) =>
          r.event_id === ev.id &&
          r.ministry_id === activeMinistryId &&
          (r.status === 'draft' || r.status === 'published')
      );
      for (const rev of revs) {
        const revAsgs = assignmentsByRevisionId[rev.id] ?? [];
        for (const a of revAsgs) {
          if (!a.user_id || !isOccupyingAssignmentStatus(a.status)) continue;
          if (!map[a.user_id]) map[a.user_id] = [];
          map[a.user_id].push({
            organization_id: rev.organization_id,
            event_id: ev.id,
            event_name: ev.name,
            event_starts_at: ev.starts_at,
            ministry_id: a.ministry_id,
            service_role_id: a.service_role_id,
            arrival_at: a.arrival_at,
            starts_at: a.starts_at,
            ends_at: a.ends_at,
            revision_status: rev.status === 'published' ? 'published' : 'draft',
          });
        }
      }
    }
    return map;
  }, [events, revisions, activeMinistryId, assignmentsByRevisionId]);

  // Borradores publicables dentro de las reuniones del filtro de período y subárea actual
  const visibleDraftCandidates: DraftPublishCandidate[] = useMemo(() => {
    const candidates: DraftPublishCandidate[] = [];
    for (const { event } of visibleMeetings) {
      const drafts = revisionsByEventId[event.id]?.allDrafts ?? [];
      for (const draft of drafts) {
        candidates.push({
          event,
          draftRevision: draft,
          requirements: requirementsByRevisionId[draft.id] ?? [],
          assignments: assignmentsByRevisionId[draft.id] ?? [],
        });
      }
    }
    return candidates;
  }, [visibleMeetings, revisionsByEventId, requirementsByRevisionId, assignmentsByRevisionId]);

  const initialPublishSelectedIds = useMemo(() => {
    const checkedDraftIds = selectedEventIds.flatMap(
      (evId) => revisionsByEventId[evId]?.allDrafts.map((d) => d.id) ?? []
    );
    return checkedDraftIds.length > 0
      ? checkedDraftIds
      : visibleDraftCandidates.map((c) => c.draftRevision.id);
  }, [selectedEventIds, revisionsByEventId, visibleDraftCandidates]);

  if (!currentUser) return null;

  const isLoading = ministriesLoading || (Boolean(activeMinistryId) && planningLoading);

  const periodLabel = useMemo(() => {
    if (periodScope === 'meeting') {
      const m = visibleMeetings[0];
      return m
        ? `${formatDateShortEs(m.startLocal.dateLocal)} · ${m.event.name}`
        : 'Vista por reunión';
    }
    if (periodScope === 'day') {
      const d = visibleMeetings[0]?.startLocal.dateLocal ?? todayLocal;
      return `Día ${formatDateShortEs(d)}`;
    }
    if (periodScope === 'week') return 'Vista semanal (próximos 7 días)';
    if (periodScope === 'month') return `Mes ${selectedMonth}`;
    if (periodScope === 'year') return `Año ${selectedYear}`;
    return `${customFrom} al ${customTo}`;
  }, [periodScope, visibleMeetings, todayLocal, selectedMonth, selectedYear, customFrom, customTo]);

  const canAssignRequirementSlot = (
    req: SupabaseEventRequirementRow,
    isEditingDraft: boolean
  ): boolean => {
    if (!isEditingDraft) return false;
    if (canManageRequirementsAndPublish) return true;
    return req.team_id !== null && teamLeaderTeamIds.includes(req.team_id);
  };

  const editorAreaId = revisions.find((r) => r.id === requirementModal?.revisionId)?.area_id ?? null;
  const needsAreaChoice = selectedAreaScope === 'all' && activeMinistryAreas.length > 0;
  const chooseScope = (scope: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('areaId', scope);
    setSearchParams(next, { replace: true });
  };

  const handleCreateDraft = async (ev: SupabaseEventRow) => {
    if (!canManageRequirementsAndPublish || !activeMinistryId || isMutating) return;
    if (needsAreaChoice) {
      showToast('Selecciona una subárea o «Sin subárea» en el filtro antes de crear el borrador.', 'error');
      return;
    }
    try {
      const targetAreaId =
        selectedAreaScope === 'all'
          ? undefined
          : selectedAreaScope === 'none'
          ? null
          : selectedAreaScope;
      await createDraft({
        eventId: ev.id,
        ministryId: activeMinistryId,
        ...(targetAreaId !== undefined ? { areaId: targetAreaId } : {}),
      });
      setRevisionViewModeByEvent((prev) => ({ ...prev, [ev.id]: 'draft' }));
      showToast(`Borrador habilitado para ${ev.name}.`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo crear el borrador.',
        'error'
      );
    }
  };

  const handleDiscardDraftConfirm = async () => {
    if (!discardTarget || !canManageRequirementsAndPublish || isMutating) return;
    try {
      await discardDraft({ revisionId: discardTarget.revision.id });
      showToast(
        `Borrador descartado para ${discardTarget.eventName}. La versión publicada previa y la reunión no fueron alteradas.`,
        'info'
      );
      setDiscardTarget(null);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo descartar el borrador.',
        'error'
      );
    }
  };

  const handleVerifySaved = async () => {
    try {
      await verifySavedAndRefresh();
      showToast('Borrador verificado y sincronizado con Supabase.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error al verificar guardado en Supabase.',
        'error'
      );
    }
  };

  const handleExportExcel = async () => {
    if (!currentMinistry || visibleMeetings.length === 0) return;
    const displayedReqs: SupabaseEventRequirementRow[] = [];
    const displayedAssignments: SupabasePublicAssignmentRow[] = [];
    for (const { event } of visibleMeetings) {
      const rev = getDisplayedRevisionForEvent(event.id);
      if (!rev) continue;
      displayedReqs.push(...(requirementsByRevisionId[rev.id] ?? []));
      displayedAssignments.push(...(assignmentsByRevisionId[rev.id] ?? []));
    }
    const { exportSupabasePlannerToExcel } = await import('../../utils/exportUtils');
    exportSupabasePlannerToExcel({
      ministryName: currentMinistry.name,
      events: visibleMeetings.map((m) => ({
        id: m.event.id,
        dateLocal: m.startLocal.dateLocal,
        startTimeLocal: m.startLocal.timeLocal,
        name: m.event.name,
      })),
      roles: matrixRows.map((r) => ({
        id: r.role.id,
        name: r.team ? `${r.role.name} (${r.team.name})` : r.role.name,
      })),
      requirements: displayedReqs,
      assignments: displayedAssignments,
      profilesById: mergedProfilesById,
    });
  };

  const toggleSelectEvent = (evId: UUID) => {
    setSelectedEventIds((prev) =>
      prev.includes(evId) ? prev.filter((id) => id !== evId) : [...prev, evId]
    );
  };

  const renderSlotListForRequirement = (params: {
    event: SupabaseEventRow;
    eventMinistry?: SupabaseEventMinistryRow;
    req: SupabaseEventRequirementRow;
    revAssignments: SupabasePublicAssignmentRow[];
    isEditingDraft: boolean;
  }) => {
    const { event, eventMinistry, req, revAssignments, isEditingDraft } = params;
    const role = rolesById[req.service_role_id];
    const team = req.team_id ? teamsById[req.team_id] : undefined;
    const editable = canAssignRequirementSlot(req, isEditingDraft);

    const hasCustomTimes = Boolean(req.arrival_at || req.starts_at || req.ends_at);
    const effectiveStart = utcIsoToLocalSantiago(req.starts_at ?? event.starts_at).timeLocal;
    const effectiveEnd = utcIsoToLocalSantiago(req.ends_at ?? event.ends_at).timeLocal;
    const effectiveArrivalIso = req.arrival_at ?? eventMinistry?.arrival_at ?? event.arrival_at;
    const effectiveArrival = effectiveArrivalIso
      ? utcIsoToLocalSantiago(effectiveArrivalIso).timeLocal
      : null;

    const slots: React.ReactNode[] = [];
    for (let slotNum = 1; slotNum <= req.required_count; slotNum += 1) {
      const existing =
        revAssignments.find(
          (a) =>
            a.event_requirement_id === req.id &&
            a.slot_number === slotNum &&
            isOccupyingAssignmentStatus(a.status)
        ) ??
        revAssignments.find(
          (a) =>
            !a.event_requirement_id &&
            a.service_role_id === req.service_role_id &&
            a.slot_number === slotNum &&
            isOccupyingAssignmentStatus(a.status)
        );

      const assignedProfile =
        existing?.user_id ? mergedProfilesById[existing.user_id] : undefined;

      slots.push(
        <button
          key={`${req.id}-slot-${slotNum}`}
          type="button"
          disabled={!editable || !role}
          onClick={() => {
            if (!editable || !role) return;
            setSlotPickerTarget({
              event,
              eventMinistry,
              requirement: req,
              role,
              team,
              slotNumber: slotNum,
              existingAssignment: existing,
              existingProfile: assignedProfile,
            });
          }}
          className={`w-full text-left px-gutter-xs py-1.5 rounded-lg border transition-colors flex items-center justify-between gap-2 ${
            assignedProfile
              ? 'border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface hover:border-light-primary'
              : editable
              ? 'border-dashed border-light-outline-strong dark:border-dark-outline-strong hover:border-light-primary text-light-on-surface-muted'
              : 'border-dashed border-light-outline dark:border-dark-outline bg-light-surface-subtle/40 dark:bg-dark-surface/40 text-light-on-surface-muted'
          } disabled:cursor-default`}
        >
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="text-label-sm text-light-on-surface-muted tabular-nums shrink-0">
              #{slotNum}
            </span>
            {assignedProfile ? (
              <span className="font-title text-title-sm truncate text-light-on-surface dark:text-dark-on-surface">
                {assignedProfile.full_name}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-label-sm">
                {editable ? (
                  <>
                    <UserPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>Vacante · Asignar</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>Vacante</span>
                  </>
                )}
              </span>
            )}
          </div>
          {existing && (
            <span className="shrink-0">
              {isEditingDraft ? (
                <span className="px-1.5 py-0.5 rounded bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container text-[11px] font-medium">
                  Borrador
                </span>
              ) : (
                <ConfirmationBadge status={existing.status} />
              )}
            </span>
          )}
        </button>
      );
    }

    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-1 text-label-sm text-light-on-surface-muted">
          <span className="tabular-nums truncate">
            {req.required_count} cupo{req.required_count > 1 ? 's' : ''}
            {hasCustomTimes
              ? ` · ${effectiveStart}–${effectiveEnd}${effectiveArrival ? ` (lleg. ${effectiveArrival})` : ''}`
              : ''}
          </span>
          {isEditingDraft && canManageRequirementsAndPublish && (
            <button
              type="button"
              onClick={() =>
                setRequirementModal({
                  event,
                  eventMinistry,
                  revisionId: req.planning_revision_id,
                  existingRequirement: req,
                })
              }
              title="Editar requerimiento y cupos"
              className="inline-flex items-center gap-0.5 text-light-primary hover:underline shrink-0"
            >
              <Edit3 className="w-3 h-3" />
              <span>Editar</span>
            </button>
          )}
        </div>
        {req.instructions && (
          <p className="text-[11px] text-light-on-surface-muted dark:text-dark-on-surface-muted line-clamp-2">
            {req.instructions}
          </p>
        )}
        <div className="flex flex-col gap-1">{slots}</div>
      </div>
    );
  };

  // Si está en /planificacion/:eventId y el evento solicitado no participa en el ministerio
  const routeEventNotInMinistry = Boolean(
    routeEventId &&
      !planningLoading &&
      activeMinistryId &&
      !events.some((e) => e.id === routeEventId)
  );

  return (
    <AppShell
      title={`Planificador · ${currentMinistry?.name ?? 'Ministerios'}`}
      subtitle={
        saveState === 'saving'
          ? 'Guardando cambios en Supabase...'
          : saveState === 'error'
          ? `Error al guardar: ${lastSaveError ?? 'revisa los detalles e intenta nuevamente'}`
          : saveState === 'saved' && lastSavedAt
          ? `Cambios guardados en Supabase (${utcIsoToLocalSantiago(lastSavedAt).timeLocal}) · Los servidores solo ven cambios publicados`
          : 'Planificación real en Supabase · Asignación manual cupo por cupo'
      }
      headerActions={
        <div className="no-print flex flex-wrap items-center gap-gutter-xs">
          <button
            type="button"
            disabled={!activeMinistryId || planningFetching}
            onClick={() => void handleVerifySaved()}
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-sm disabled:opacity-40"
          >
            <Save className="w-4 h-4" />
            <span className="hidden lg:inline">Guardar / verificar borrador</span>
          </button>

          <button
            type="button"
            disabled={!activeMinistryId}
            onClick={() => setTeamsPanelOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border font-label text-label-sm disabled:opacity-40 ${
              teamsPanelOpen
                ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container'
                : 'border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface'
            }`}
          >
            <Users className="w-4 h-4" />
            <span className="hidden sm:inline">Equipos</span>
          </button>

          {canManageRequirementsAndPublish && (
            <button
              type="button"
              disabled={
                !activeMinistryId ||
                !copyMeetingOptions.some((m) => m.hasAnyRequirements) ||
                !hasFutureCopyTarget ||
                events.length < 2
              }
              onClick={() =>
                setCopyModalState({
                  open: true,
                  sourceEventId: selectedEventIds[0] ?? null,
                })
              }
              className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-sm disabled:opacity-40"
            >
              <Copy className="w-4 h-4" />
              <span className="hidden sm:inline">Copiar planificación</span>
            </button>
          )}

          <button
            type="button"
            disabled={!currentMinistry || visibleMeetings.length === 0}
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-sm disabled:opacity-40"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          <button
            type="button"
            disabled={visibleMeetings.length === 0}
            onClick={() => {
              void import('../../utils/exportUtils').then(({ triggerPrintablePdfReport }) => {
                triggerPrintablePdfReport();
              });
            }}
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-sm disabled:opacity-40"
          >
            <Printer className="w-4 h-4" />
            <span className="hidden sm:inline">Imprimir / PDF</span>
          </button>

          {canManageRequirementsAndPublish ? (
            <button
              type="button"
              disabled={visibleDraftCandidates.length === 0 || isMutating}
              onClick={() => setPublishModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
              <span>Publicar planificación</span>
            </button>
          ) : (
            <span className="px-gutter-sm py-gutter-xs rounded bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container font-label text-label-sm">
              Jefatura de equipo (sin publicar)
            </span>
          )}
        </div>
      }
    >
      {ministriesError || planningError ? (
        <div className="rounded-xl border border-light-error bg-light-error-container/25 p-gutter-lg flex flex-col gap-gutter-sm">
          <div className="flex items-start gap-2 text-body-md text-light-on-error-container dark:text-dark-on-error-container">
            <AlertCircle className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
            <span>{(ministriesError ?? planningError)?.message}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              void refetchMinistries();
              void refetchPlanning();
            }}
            className="self-start inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong bg-light-surface font-label text-label-sm"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Reintentar consulta</span>
          </button>
        </div>
      ) : manageableMinistryIds.length === 0 && !ministriesLoading ? (
        <EmptyState
          title="Sin ministerios asignados para planificar"
          description="Solo administradores generales, líderes de ministerio o jefes de equipo activos pueden planificar turnos."
        />
      ) : !currentMinistry && !ministriesLoading ? (
        <EmptyState
          title="No hay ministerios activos en la iglesia"
          description="Crea primero un ministerio y sus funciones de servicio para iniciar la planificación."
          action={
            isAdmin ? (
              <Link
                to="/ministerios/nuevo"
                className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
              >
                Crear ministerio
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-gutter-md">
          {/* Barra de estado de guardado + alcance de permisos */}
          {saveState === 'error' && lastSaveError && (
            <div className="no-print rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm text-body-md text-light-on-error-container flex items-center justify-between gap-2">
              <span>{lastSaveError}</span>
              <button
                type="button"
                onClick={() => void handleVerifySaved()}
                className="px-gutter-sm py-1 rounded border border-light-outline-strong bg-light-surface font-label text-label-sm shrink-0"
              >
                Reintentar verificación
              </button>
            </div>
          )}

          {!canManageRequirementsAndPublish && (
            <div className="no-print rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/80 dark:bg-dark-surface p-gutter-sm text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted flex items-center gap-2">
              <Layers className="w-4 h-4 text-light-primary shrink-0" />
              <span>
                Modo <strong>Jefe de equipo</strong>: puedes asignar o retirar servidores en los cupos asignados a tu(s) equipo(s) dentro de borradores existentes. La creación/descarte de borradores, edición de requerimientos y publicación corresponden al líder del ministerio, líder de subárea o administrador.
              </span>
            </div>
          )}

          {currentMinistry && (
            <div className="no-print rounded-lg border border-light-primary/35 bg-light-primary-container/20 dark:bg-dark-primary-container/20 px-gutter-sm py-gutter-xs text-label-sm flex flex-wrap items-center justify-between gap-2">
              <span>
                Administrando: <strong>{currentMinistry.name}</strong>
                {selectedAreaScope !== 'all' ? ` / ${currentAreaLabel}` : ' (todas las subáreas)'}
                {isAreaLeaderOnly ? ' · Líder de subárea (publicación independiente)' : ''}
              </span>
              {selectedAreaScope === 'all' && visibleDraftCandidates.length > 1 && hasFullMinistryAccess && (
                <span className="font-label text-light-primary">
                  {visibleDraftCandidates.length} borrador(es) listos para publicación conjunta
                </span>
              )}
            </div>
          )}

          <div className="no-print rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface/60 px-gutter-sm py-gutter-xs text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted flex flex-wrap items-center justify-between gap-2 tabular-nums">
            <span>
              Umbrales referenciales de sobrecarga: <strong>{orgSettings.monthly_turn_warning}</strong> turnos/mes ·{' '}
              <strong>{orgSettings.consecutive_weeks_warning}</strong> semanas consecutivas · Doble reunión en el día:{' '}
              <strong>{orgSettings.warn_double_meeting ? 'advertir' : 'sin advertencia'}</strong>
            </span>
            {isAdmin && (
              <Link to="/admin/configuracion" className="text-light-primary hover:underline font-label">
                Ajustar en configuración
              </Link>
            )}
          </div>

          {/* Barra de filtros y selector de vistas */}
          <section className="no-print rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex flex-wrap items-center gap-gutter-xs">
                <select
                  aria-label="Seleccionar ministerio"
                  value={activeMinistryId}
                  onChange={(e) => {
                    const next = new URLSearchParams(searchParams);
                    next.set('ministryId', e.target.value);
                    next.delete('areaId');
                    setSearchParams(next, { replace: true });
                  }}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md font-medium"
                >
                  {manageableMinistryIds.map((mid) => {
                    const min = activeMinistries.find((m) => m.id === mid);
                    return min ? (
                      <option key={mid} value={mid}>
                        {min.name}
                      </option>
                    ) : null;
                  })}
                </select>

                {activeMinistryAreas.length > 0 && (
                  <select
                    aria-label="Filtrar por subárea"
                    value={selectedAreaScope}
                    onChange={(e) => {
                      const next = new URLSearchParams(searchParams);
                      if (e.target.value === 'all') next.delete('areaId');
                      else next.set('areaId', e.target.value);
                      setSearchParams(next, { replace: true });
                    }}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-label-md"
                  >
                    {!isAreaLeaderOnly && (
                      <>
                        <option value="all">Todas las subáreas</option>
                        <option value="none">Sin subárea (ministerio)</option>
                      </>
                    )}
                    {(isAreaLeaderOnly
                      ? activeMinistryAreas.filter((a) => manageableAreaIds.includes(a.id))
                      : activeMinistryAreas
                    ).map((a) => (
                      <option key={a.id} value={a.id}>
                        Subárea: {a.name}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  aria-label="Filtrar por equipo"
                  value={filterTeamId}
                  onChange={(e) => setFilterTeamId(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-label-md"
                >
                  <option value="all">Todos los equipos</option>
                  <option value="none">Sin equipo asignado</option>
                  {ministryTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      Equipo: {t.name}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filtrar por estado de planificación"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-label-md"
                >
                  <option value="all">Todos los estados</option>
                  <option value="unplanned">Sin iniciar</option>
                  <option value="draft">Borrador</option>
                  <option value="draft_with_pending_changes">Cambios pendientes</option>
                  <option value="published">Publicada</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-gutter-xs">
                {(
                  [
                    { key: 'year', label: 'Vista anual' },
                    { key: 'month', label: 'Vista mensual' },
                    { key: 'week', label: 'Vista semanal' },
                    { key: 'meeting', label: 'Vista por reunión' },
                    { key: 'day', label: 'Día' },
                    { key: 'custom', label: 'Personalizado' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setPeriodScope(p.key)}
                    className={`px-gutter-sm py-1 rounded border font-label text-label-sm ${
                      periodScope === p.key
                        ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                        : 'border-light-outline dark:border-dark-outline text-light-on-surface-muted'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}

                {periodScope === 'year' && (
                  <select
                    aria-label="Año a planificar"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md tabular-nums"
                  >
                    {Array.from({ length: 5 }, (_, i) => String(Number(todayLocal.slice(0, 4)) - 1 + i)).map(
                      (yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      )
                    )}
                  </select>
                )}

                {periodScope === 'month' && (
                  <input
                    type="month"
                    aria-label="Mes a planificar"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md tabular-nums"
                  />
                )}

                {periodScope === 'meeting' && eventsWithLocal.length > 0 && (
                  <select
                    aria-label="Seleccionar reunión"
                    value={
                      visibleMeetings[0]?.event.id ??
                      selectedMeetingId ??
                      nextUpcomingEvent?.event.id ??
                      ''
                    }
                    onChange={(e) => setSelectedMeetingId(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-label-md max-w-xs"
                  >
                    {eventsWithLocal.map(({ event, startLocal }) => (
                      <option key={event.id} value={event.id}>
                        {formatDateShortEs(startLocal.dateLocal)} {startLocal.timeLocal} ·{' '}
                        {event.name}
                      </option>
                    ))}
                  </select>
                )}

                {periodScope === 'custom' && (
                  <div className="flex items-center gap-1">
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-1 py-1 text-label-sm tabular-nums"
                    />
                    <span>–</span>
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-1 py-1 text-label-sm tabular-nums"
                    />
                  </div>
                )}
              </div>
            </div>

            {periodScope === 'year' && (
              <div className="flex flex-wrap items-center gap-1.5 pt-gutter-xs border-t border-light-outline dark:border-dark-outline">
                {['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'].map(
                  (label, idx) => {
                    const ym = `${selectedYear}-${String(idx + 1).padStart(2, '0')}`;
                    const count = eventsWithLocal.filter((e) =>
                      e.startLocal.dateLocal.startsWith(ym)
                    ).length;
                    return (
                      <button
                        key={ym}
                        type="button"
                        onClick={() => {
                          setSelectedMonth(ym);
                          setPeriodScope('month');
                        }}
                        className="px-2 py-1 rounded border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface text-label-sm hover:border-light-primary tabular-nums"
                      >
                        {label} ({count})
                      </button>
                    );
                  }
                )}
              </div>
            )}

            {/* Selección múltiple para publicar / copiar */}
            {visibleMeetings.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-gutter-xs border-t border-light-outline dark:border-dark-outline text-label-sm">
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <span className="text-light-on-surface-muted tabular-nums">
                    {visibleMeetings.length} reunión(es) en vista · {selectedEventIds.length}{' '}
                    seleccionada(s)
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedEventIds(visibleMeetings.map((m) => m.event.id))}
                    className="inline-flex items-center gap-1 text-light-primary hover:underline"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>Seleccionar todas</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedEventIds(
                        visibleMeetings
                          .filter((m) => Boolean(revisionsByEventId[m.event.id]?.draft))
                          .map((m) => m.event.id)
                      )
                    }
                    className="text-light-primary hover:underline"
                  >
                    Solo borradores
                  </button>
                  {selectedEventIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedEventIds([])}
                      className="text-light-on-surface-muted hover:underline"
                    >
                      Limpiar
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 text-light-on-surface-muted">
                  {saveState === 'saved' && (
                    <span className="inline-flex items-center gap-1 text-light-success">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Guardado en Supabase</span>
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Panel de consulta de equipos permanentes */}
          {teamsPanelOpen && (
            <TeamsReferencePanel
              teams={ministryTeams}
              teamMemberships={teamMemberships}
              profilesById={mergedProfilesById}
              onClose={() => setTeamsPanelOpen(false)}
            />
          )}

          {isLoading ? (
            <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center text-body-md text-light-on-surface-muted">
              Cargando reuniones, requerimientos y borradores desde Supabase...
            </div>
          ) : routeEventNotInMinistry ? (
            <EmptyState
              title="Este ministerio no está convocado en la reunión solicitada"
              description="Solo puedes planificar reuniones en las que el ministerio participa activamente."
              action={
                <div className="flex flex-wrap justify-center gap-gutter-sm">
                  <Link
                    to={`/eventos/${routeEventId}`}
                    className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
                  >
                    Ver detalle del evento
                  </Link>
                  <button
                    type="button"
                    onClick={() => setPeriodScope('month')}
                    className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
                  >
                    Ver vista mensual
                  </button>
                </div>
              }
            />
          ) : visibleMeetings.length === 0 ? (
            <EmptyState
              title="No hay reuniones del ministerio en este período"
              description={
                events.length === 0
                  ? `Aún no existen reuniones programadas en las que participe ${currentMinistry?.name ?? 'este ministerio'}.`
                  : 'Prueba otro mes, cambia el filtro de estado o selecciona la próxima reunión programada.'
              }
              action={
                nextUpcomingEvent && periodScope === 'month' ? (
                  <button
                    type="button"
                    onClick={() => setSelectedMonth(nextUpcomingEvent.startLocal.dateLocal.slice(0, 7))}
                    className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
                  >
                    <Calendar className="w-4 h-4" />
                    <span>
                      Ir a {nextUpcomingEvent.startLocal.dateLocal.slice(0, 7)} (próxima reunión)
                    </span>
                  </button>
                ) : undefined
              }
            />
          ) : periodScope === 'meeting' ? (
            /* =====================================================
               VISTA POR REUNIÓN (detallada e individualizada)
               ===================================================== */
            <div className="flex flex-col gap-gutter-md">
              {visibleMeetings.map(({ event, startLocal, endLocal }) => {
                const entry = revisionsByEventId[event.id];
                const draftRev = entry?.draft ?? null;
                const publishedRev = entry?.published ?? null;
                const displayedRev = getDisplayedRevisionForEvent(event.id);
                const isEditingDraft = Boolean(
                  draftRev && displayedRev && displayedRev.id === draftRev.id
                );
                const revReqs = (
                  displayedRev ? requirementsByRevisionId[displayedRev.id] ?? [] : []
                ).filter((r) => {
                  if (filterTeamId === 'none') return r.team_id === null;
                  if (filterTeamId !== 'all') return r.team_id === filterTeamId;
                  return true;
                });
                const revAssignments = displayedRev
                  ? assignmentsByRevisionId[displayedRev.id] ?? []
                  : [];
                const em = eventMinistryByEventId[event.id];

                return (
                  <section
                    key={event.id}
                    className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-gutter-sm border-b border-light-outline dark:border-dark-outline pb-gutter-sm">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-headline text-headline-md">{event.name}</h2>
                          <PlanningStatusBadge status={entry?.status ?? 'unplanned'} />
                        </div>
                        <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums mt-0.5">
                          {formatDateShortEs(startLocal.dateLocal)} · {startLocal.timeLocal}–
                          {endLocal.timeLocal}
                          {event.location ? ` · ${event.location}` : ''}
                        </p>
                      </div>

                      <div className="no-print flex flex-wrap items-center gap-gutter-xs">
                        {draftRev && publishedRev && (
                          <div className="inline-flex rounded border border-light-outline-strong dark:border-dark-outline-strong overflow-hidden text-label-sm">
                            <button
                              type="button"
                              onClick={() =>
                                setRevisionViewModeByEvent((prev) => ({
                                  ...prev,
                                  [event.id]: 'draft',
                                }))
                              }
                              className={`px-gutter-sm py-1 ${
                                isEditingDraft
                                  ? 'bg-light-primary text-light-on-primary'
                                  : 'bg-light-surface dark:bg-dark-surface'
                              }`}
                            >
                              Borrador v{draftRev.version}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setRevisionViewModeByEvent((prev) => ({
                                  ...prev,
                                  [event.id]: 'published',
                                }))
                              }
                              className={`px-gutter-sm py-1 ${
                                !isEditingDraft
                                  ? 'bg-light-primary text-light-on-primary'
                                  : 'bg-light-surface dark:bg-dark-surface'
                              }`}
                            >
                              Publicada v{publishedRev.version}
                            </button>
                          </div>
                        )}

                        {canManageRequirementsAndPublish && !draftRev && (
                          <button
                            type="button"
                            disabled={isMutating}
                            onClick={() => void handleCreateDraft(event)}
                            className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary font-label text-label-sm disabled:opacity-50"
                          >
                            <FolderPlus className="w-4 h-4" />
                            <span>
                              {publishedRev ? 'Crear borrador de cambios' : 'Crear borrador'}
                            </span>
                          </button>
                        )}

                        {canManageRequirementsAndPublish && isEditingDraft && draftRev && (
                          <>
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() =>
                                setRequirementModal({
                                  event,
                                  eventMinistry: em,
                                  revisionId: draftRev.id,
                                  existingRequirement: null,
                                })
                              }
                              className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary font-label text-label-sm disabled:opacity-50"
                            >
                              <Plus className="w-4 h-4" />
                              <span>Agregar función</span>
                            </button>
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() =>
                                setDiscardTarget({ revision: draftRev, eventName: event.name })
                              }
                              className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-error text-light-error font-label text-label-sm hover:bg-light-error-container/20 disabled:opacity-50"
                            >
                              <Trash2 className="w-4 h-4" />
                              <span>Descartar borrador</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {!displayedRev ? (
                      <EmptyState
                        title="Planificación sin iniciar"
                        description={
                          canManageRequirementsAndPublish
                            ? 'Crea un borrador para definir funciones, equipos, horarios y asignar servidores manualmente.'
                            : 'El líder de ministerio aún no crea un borrador para esta reunión.'
                        }
                      />
                    ) : revReqs.length === 0 ? (
                      <EmptyState
                        title="Sin funciones definidas en esta revisión"
                        description={
                          isEditingDraft && canManageRequirementsAndPublish
                            ? 'Agrega una o más funciones con sus cupos necesarios para comenzar a asignar servidores.'
                            : 'No hay requerimientos visibles con el filtro seleccionado.'
                        }
                      />
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
                        {revReqs.map((req) => {
                          const role = rolesById[req.service_role_id];
                          const team = req.team_id ? teamsById[req.team_id] : undefined;
                          return (
                            <article
                              key={req.id}
                              className="rounded-xl border border-light-outline dark:border-dark-outline p-gutter-md flex flex-col gap-gutter-sm"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <h3 className="font-title text-title-md truncate">
                                    {role?.name ?? 'Función'}
                                  </h3>
                                  {team && (
                                    <span className="text-label-sm text-light-on-surface-muted block truncate">
                                      Equipo: {team.name}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {renderSlotListForRequirement({
                                event,
                                eventMinistry: em,
                                req,
                                revAssignments,
                                isEditingDraft,
                              })}
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          ) : (
            <>
              {/* =====================================================
                  MATRIZ DESKTOP (Mensual / Semanal / Día / Rango)
                  Cada celda renderiza exactamente los cupos de ESA reunión
                  ===================================================== */}
              <section className="hidden md:block rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-light-surface-subtle dark:bg-dark-surface border-b border-light-outline dark:border-dark-outline">
                    <tr>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted min-w-48 sticky left-0 bg-light-surface-subtle dark:bg-dark-surface z-10 align-top">
                        Función / Equipo
                      </th>
                      {visibleMeetings.map(({ event, startLocal, endLocal }) => {
                        const entry = revisionsByEventId[event.id];
                        const draftRev = entry?.draft ?? null;
                        const publishedRev = entry?.published ?? null;
                        const displayedRev = getDisplayedRevisionForEvent(event.id);
                        const isEditingDraft = Boolean(
                          draftRev && displayedRev && displayedRev.id === draftRev.id
                        );
                        const checked = selectedEventIds.includes(event.id);
                        const em = eventMinistryByEventId[event.id];

                        return (
                          <th
                            key={event.id}
                            className="px-gutter-sm py-gutter-sm font-label text-label-sm min-w-60 border-l border-light-outline dark:border-dark-outline align-top"
                          >
                            <div className="flex flex-col gap-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleSelectEvent(event.id)}
                                    aria-label={`Seleccionar ${event.name}`}
                                    className="no-print rounded border-light-outline-strong text-light-primary focus:ring-light-primary"
                                  />
                                  <span className="font-title text-title-md tabular-nums">
                                    {formatDateShortEs(startLocal.dateLocal)} ·{' '}
                                    {startLocal.timeLocal}–{endLocal.timeLocal}
                                  </span>
                                </label>
                                <PlanningStatusBadge status={entry?.status ?? 'unplanned'} />
                              </div>

                              <div className="flex items-center justify-between gap-2">
                                <Link
                                  to={`/planificacion/${event.id}?ministryId=${activeMinistryId}`}
                                  className="text-label-sm text-light-on-surface-muted font-normal truncate hover:text-light-primary"
                                >
                                  {event.name}
                                </Link>
                              </div>

                              {/* Acciones del borrador para esta columna */}
                              <div className="no-print flex flex-wrap items-center gap-1 pt-0.5">
                                {draftRev && publishedRev && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRevisionViewModeByEvent((prev) => ({
                                        ...prev,
                                        [event.id]: isEditingDraft ? 'published' : 'draft',
                                      }))
                                    }
                                    className="px-1.5 py-0.5 rounded border border-light-outline-strong dark:border-dark-outline-strong text-[11px] bg-light-surface dark:bg-dark-surface-elevated hover:border-light-primary"
                                  >
                                    {isEditingDraft
                                      ? `Viendo Borrador v${draftRev.version}`
                                      : `Viendo Publicada v${publishedRev.version}`}
                                  </button>
                                )}

                                {canManageRequirementsAndPublish && !draftRev && (
                                  <button
                                    type="button"
                                    disabled={isMutating}
                                    onClick={() => void handleCreateDraft(event)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-light-primary text-light-on-primary text-[11px] font-medium disabled:opacity-50"
                                  >
                                    <FolderPlus className="w-3 h-3" />
                                    <span>
                                      {publishedRev ? 'Nuevo borrador' : 'Crear borrador'}
                                    </span>
                                  </button>
                                )}

                                {canManageRequirementsAndPublish && isEditingDraft && draftRev && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() =>
                                        setRequirementModal({
                                          event,
                                          eventMinistry: em,
                                          revisionId: draftRev.id,
                                          existingRequirement: null,
                                        })
                                      }
                                      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-light-primary text-light-on-primary text-[11px] font-medium disabled:opacity-50"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>Función</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() =>
                                        setDiscardTarget({
                                          revision: draftRev,
                                          eventName: event.name,
                                        })
                                      }
                                      title="Descartar borrador"
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-light-error text-light-error text-[11px] hover:bg-light-error-container/20 disabled:opacity-50"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span>Descartar</span>
                                    </button>
                                  </>
                                )}
                                {canManageRequirementsAndPublish &&
                                  displayedRev &&
                                  (requirementsByRevisionId[displayedRev.id]?.length ?? 0) > 0 && (
                                    <button
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() =>
                                        setCopyModalState({
                                          open: true,
                                          sourceEventId: event.id,
                                          sourceRevisionMode: isEditingDraft ? 'draft' : 'published',
                                        })
                                      }
                                      title="Copiar planificación hacia otra reunión"
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated text-[11px] hover:border-light-primary disabled:opacity-50"
                                    >
                                      <Copy className="w-3 h-3" />
                                      <span>Copiar planificación</span>
                                    </button>
                                  )}
                              </div>
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                    {matrixRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={visibleMeetings.length + 1}
                          className="px-gutter-lg py-gutter-xl text-center text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted"
                        >
                          Ninguna de las reuniones mostradas tiene funciones configuradas aún. Usa{' '}
                          <strong>Crear borrador</strong> y <strong>+ Función</strong> en cada reunión o{' '}
                          <strong>Copiar planificación</strong>.
                        </td>
                      </tr>
                    ) : (
                      matrixRows.map((row) => (
                        <tr key={row.key}>
                          <td className="px-gutter-md py-gutter-sm sticky left-0 bg-light-surface dark:bg-dark-surface-elevated align-top">
                            <span className="font-title text-title-md block">
                              {row.role.name}
                            </span>
                            {row.team && (
                              <span className="text-label-sm text-light-on-surface-muted block">
                                Equipo: {row.team.name}
                              </span>
                            )}
                          </td>
                          {visibleMeetings.map(({ event }) => {
                            const entry = revisionsByEventId[event.id];
                            const draftRev = entry?.draft ?? null;
                            const displayedRev = getDisplayedRevisionForEvent(event.id);
                            const isEditingDraft = Boolean(
                              draftRev && displayedRev && displayedRev.id === draftRev.id
                            );
                            const revReqs = displayedRev
                              ? requirementsByRevisionId[displayedRev.id] ?? []
                              : [];
                            const matchingReq = revReqs.find(
                              (r) =>
                                r.service_role_id === row.role.id &&
                                (r.team_id ?? null) === row.teamId
                            );
                            const revAssignments = displayedRev
                              ? assignmentsByRevisionId[displayedRev.id] ?? []
                              : [];
                            const em = eventMinistryByEventId[event.id];

                            return (
                              <td
                                key={event.id}
                                className="px-gutter-sm py-gutter-sm border-l border-light-outline dark:border-dark-outline align-top"
                              >
                                {!displayedRev ? (
                                  <span className="text-label-sm text-light-on-surface-muted italic">
                                    Sin borrador ni publicación
                                  </span>
                                ) : !matchingReq ? (
                                  <span className="text-label-sm text-light-on-surface-muted">
                                    No requerida en esta reunión
                                  </span>
                                ) : (
                                  renderSlotListForRequirement({
                                    event,
                                    eventMinistry: em,
                                    req: matchingReq,
                                    revAssignments,
                                    isEditingDraft,
                                  })
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </section>

              {/* =====================================================
                  TARJETAS MÓVILES (responsive por reunión)
                  ===================================================== */}
              <section className="md:hidden flex flex-col gap-gutter-md">
                {visibleMeetings.map(({ event, startLocal, endLocal }) => {
                  const entry = revisionsByEventId[event.id];
                  const draftRev = entry?.draft ?? null;
                  const publishedRev = entry?.published ?? null;
                  const displayedRev = getDisplayedRevisionForEvent(event.id);
                  const isEditingDraft = Boolean(
                    draftRev && displayedRev && displayedRev.id === draftRev.id
                  );
                  const revReqs = (
                    displayedRev ? requirementsByRevisionId[displayedRev.id] ?? [] : []
                  ).filter((r) => {
                    if (filterTeamId === 'none') return r.team_id === null;
                    if (filterTeamId !== 'all') return r.team_id === filterTeamId;
                    return true;
                  });
                  const revAssignments = displayedRev
                    ? assignmentsByRevisionId[displayedRev.id] ?? []
                    : [];
                  const em = eventMinistryByEventId[event.id];
                  const checked = selectedEventIds.includes(event.id);

                  return (
                    <article
                      key={event.id}
                      className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-sm"
                    >
                      <div className="flex items-start justify-between gap-2 border-b border-light-outline dark:border-dark-outline pb-gutter-xs">
                        <label className="flex items-start gap-2 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectEvent(event.id)}
                            className="mt-1 rounded border-light-outline-strong text-light-primary focus:ring-light-primary"
                          />
                          <div className="min-w-0">
                            <h2 className="font-title text-title-md tabular-nums">
                              {formatDateShortEs(startLocal.dateLocal)} · {startLocal.timeLocal}–
                              {endLocal.timeLocal}
                            </h2>
                            <span className="text-label-sm text-light-on-surface-muted block truncate">
                              {event.name}
                            </span>
                          </div>
                        </label>
                        <PlanningStatusBadge status={entry?.status ?? 'unplanned'} />
                      </div>

                      <div className="flex flex-wrap items-center gap-gutter-xs">
                        {draftRev && publishedRev && (
                          <button
                            type="button"
                            onClick={() =>
                              setRevisionViewModeByEvent((prev) => ({
                                ...prev,
                                [event.id]: isEditingDraft ? 'published' : 'draft',
                              }))
                            }
                            className="px-gutter-xs py-1 rounded border border-light-outline-strong text-label-sm"
                          >
                            {isEditingDraft
                              ? `Viendo Borrador v${draftRev.version}`
                              : `Viendo Publicada v${publishedRev.version}`}
                          </button>
                        )}
                        {canManageRequirementsAndPublish && !draftRev && (
                          <button
                            type="button"
                            disabled={isMutating}
                            onClick={() => void handleCreateDraft(event)}
                            className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary text-label-sm"
                          >
                            <FolderPlus className="w-3.5 h-3.5" />
                            <span>{publishedRev ? 'Nuevo borrador' : 'Crear borrador'}</span>
                          </button>
                        )}
                        {canManageRequirementsAndPublish && isEditingDraft && draftRev && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setRequirementModal({
                                  event,
                                  eventMinistry: em,
                                  revisionId: draftRev.id,
                                  existingRequirement: null,
                                })
                              }
                              className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary text-label-sm"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Función</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDiscardTarget({ revision: draftRev, eventName: event.name })
                              }
                              className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-error text-light-error text-label-sm"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Descartar</span>
                            </button>
                          </>
                        )}
                        {canManageRequirementsAndPublish &&
                          displayedRev &&
                          (requirementsByRevisionId[displayedRev.id]?.length ?? 0) > 0 && (
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() =>
                                setCopyModalState({
                                  open: true,
                                  sourceEventId: event.id,
                                  sourceRevisionMode: isEditingDraft ? 'draft' : 'published',
                                })
                              }
                              className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface text-label-sm disabled:opacity-50"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copiar planificación</span>
                            </button>
                          )}
                      </div>

                      {!displayedRev ? (
                        <p className="text-label-md text-light-on-surface-muted">
                          Planificación sin iniciar.
                        </p>
                      ) : revReqs.length === 0 ? (
                        <p className="text-label-md text-light-on-surface-muted">
                          Sin funciones configuradas en esta reunión.
                        </p>
                      ) : (
                        <div className="flex flex-col gap-gutter-sm">
                          {revReqs.map((req) => {
                            const role = rolesById[req.service_role_id];
                            const team = req.team_id ? teamsById[req.team_id] : undefined;
                            return (
                              <div
                                key={req.id}
                                className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-1.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-title text-title-md">
                                    {role?.name ?? 'Función'}
                                    {team ? ` · ${team.name}` : ''}
                                  </span>
                                </div>
                                {renderSlotListForRequirement({
                                  event,
                                  eventMinistry: em,
                                  req,
                                  revAssignments,
                                  isEditingDraft,
                                })}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>
            </>
          )}

          {/* Historial reciente de lotes publicados */}
          {publicationBatches.length > 0 && (
            <section className="no-print rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-light-primary" />
                <h2 className="font-title text-title-md">Publicaciones recientes de {currentMinistry?.name}</h2>
              </div>
              <div className="divide-y divide-light-outline dark:divide-dark-outline text-label-md">
                {publicationBatches.slice(0, 5).map((batch) => {
                  const pubLocal = utcIsoToLocalSantiago(batch.published_at);
                  const publisher = mergedProfilesById[batch.published_by];
                  return (
                    <div
                      key={batch.id}
                      className="py-1.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="tabular-nums">
                        {formatDateShortEs(pubLocal.dateLocal)} {pubLocal.timeLocal} · Publicado por{' '}
                        <strong>{publisher?.full_name ?? 'Líder'}</strong>
                      </span>
                      <span className="text-label-sm text-light-on-surface-muted tabular-nums">
                        Lote {batch.id.slice(0, 8)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Modal crear / editar requerimiento de función y cupos */}
      {requirementModal && currentMinistry && (
        <RequirementEditorModal
          open={Boolean(requirementModal)}
          event={requirementModal.event}
          eventMinistry={requirementModal.eventMinistry}
          revisionId={requirementModal.revisionId}
          existingRequirement={requirementModal.existingRequirement}
          key={requirementModal.revisionId}
          activeRoles={activeMinistryRoles.filter((r) => (r.area_id ?? null) === editorAreaId)}
          areas={activeMinistryAreas.filter((a) => a.id === editorAreaId)}
          draftAreaId={editorAreaId}
          draftMinistry={currentMinistry}
          roleMinistries={roleMinistries}
          onCreateRole={hasFullMinistryAccess && roleMinistries.some((m) => m.id === activeMinistryId)
            ? async (ministryId, name, areaId) => {
                const target = roleMinistries.find((m) => m.id === ministryId);
                if (!target || (areaId && !target.areas.some((a) => a.id === areaId))) {
                  throw new Error('Revisa el ministerio y la subárea seleccionados.');
                }
                return createServiceRole({ ministryId, name, areaId, description: null });
              }
            : undefined}
          activeTeams={ministryTeams.filter((t) => t.area_id == null || t.area_id === editorAreaId)}
          isSubmitting={isMutating}
          onClose={() => setRequirementModal(null)}
          onSave={async (input) => {
            await saveRequirement(input);
            showToast(
              input.requirementId
                ? 'Requerimiento actualizado en borrador.'
                : 'Función agregada al borrador.',
              'success'
            );
          }}
        />
      )}

      {/* Modal selector manual de servidor disponible */}
      <ServerPickerModal
        target={slotPickerTarget}
        activeTeams={ministryTeams}
        teamMemberships={teamMemberships}
        orgSettings={orgSettings}
        organizationId={currentMinistry?.organization_id}
        existingAssignmentsByUserId={existingAssignmentsByUserId}
        isMutating={isMutating}
        onClose={() => setSlotPickerTarget(null)}
        onAssign={async (input) => {
          await assignServer(input);
          showToast('Servidor asignado al cupo en el borrador.', 'success');
        }}
        onRemove={async (assignmentId) => {
          await removeAssignment({ assignmentId });
          showToast('Asignación retirada del borrador.', 'info');
        }}
      />

      {copyModalState.open && needsAreaChoice && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <div role="dialog" aria-modal="true" aria-label="Elegir subárea" className="max-h-[80vh] overflow-auto rounded-lg bg-light-surface dark:bg-dark-surface p-5">
            <h2 className="font-bold">¿Qué planificación quieres copiar?</h2>
            <p className="my-3">La copia se guardará en la misma subárea de la otra reunión.</p>
            {[...activeMinistryAreas, { id: 'none', name: 'Sin subárea (ministerio)' }].map(a => (
              <button key={a.id} className="block w-full border-t p-3 text-left" onClick={() => chooseScope(a.id)}>{a.name}</button>
            ))}
            <button className="mt-3" onClick={() => setCopyModalState({open:false, sourceEventId:null})}>Cancelar</button>
          </div>
        </div>
      )}
      {/* Modal unificado: copiar planificación entre reuniones */}
      {activeMinistryId && currentMinistry && (
        <CopyPlanningModal
          open={copyModalState.open && !needsAreaChoice}
          ministryId={activeMinistryId}
          ministryName={currentMinistry.name}
          canManage={canManageRequirementsAndPublish}
          meetings={copyMeetingOptions}
          initialSourceEventId={copyModalState.sourceEventId}
          initialSourceRevisionMode={copyModalState.sourceRevisionMode}
          rolesById={rolesById}
          teamsById={teamsById}
          profilesById={mergedProfilesById}
          activeUserIds={copyEligibilitySets.activeUserIds}
          ministryMemberIds={copyEligibilitySets.ministryMemberIds}
          enabledRoleKeys={copyEligibilitySets.enabledRoleKeys}
          teamMemberKeys={copyEligibilitySets.teamMemberKeys}
          onClose={() => setCopyModalState({ open: false, sourceEventId: null })}
          onReviewTarget={(targetEventId) => {
            setRevisionViewModeByEvent((prev) => ({ ...prev, [targetEventId]: 'draft' }));
            if (!visibleMeetings.some((m) => m.event.id === targetEventId)) {
              setPeriodScope('meeting');
              setSelectedMeetingId(targetEventId);
            }
          }}
          onExecuteCopy={async (input) => {
            const origin = revisions.find(r => r.id === input.sourceRevisionId && r.ministry_id === activeMinistryId);
            const targetAreaId = selectedAreaScope === 'all' || selectedAreaScope === 'none' ? null : selectedAreaScope;
            if (!origin || (origin.area_id ?? null) !== targetAreaId || needsAreaChoice) {
              throw new Error('Revisa la subárea de origen antes de copiar.');
            }
            const res = await copyPlanning({ ...input, targetAreaId });
            const outcome = classifyCopyPlanningOutcome(res);
            showToast(
              outcome.kind === 'no_changes'
                ? 'Sin cambios realizados: no se agregaron nuevas funciones ni servidores.'
                : `${outcome.title} (${res.functionsCopied} función(es), ${res.serversAssigned} servidor(es) asignado(s)${res.pendingSlots > 0 ? `, ${res.pendingSlots} pendiente(s)` : ''}).`,
              outcome.kind === 'completed'
                ? 'success'
                : outcome.kind === 'partial'
                ? 'warning'
                : 'info'
            );
            return res;
          }}
        />
      )}

      {/* Modal vista previa y publicación */}
      {activeMinistryId && currentMinistry && (
        <PublishPreviewModal
          open={publishModalOpen}
          ministryId={activeMinistryId}
          ministryName={currentMinistry.name}
          periodLabel={periodLabel}
          draftCandidates={visibleDraftCandidates}
          initialSelectedRevisionIds={initialPublishSelectedIds}
          isPublishing={isMutating}
          onClose={() => setPublishModalOpen(false)}
          onPublish={async (input) => {
            const batchId = await publishPlanning(input);
            setSelectedEventIds([]);
            showToast(
              `Planificación publicada correctamente en Supabase (lote ${String(batchId).slice(
                0,
                8
              )}).`,
              'success'
            );
            return batchId;
          }}
        />
      )}

      {/* Confirmación descartar borrador */}
      <ConfirmDialog
        open={Boolean(discardTarget)}
        title="Descartar borrador de planificación"
        description={`Se descartará el borrador de ${
          discardTarget?.eventName ?? 'esta reunión'
        } y sus asignaciones no publicadas. Si existía una versión publicada previa o la reunión programada, permanecerán intactas.`}
        confirmLabel={isMutating ? 'Descartando...' : 'Sí, descartar borrador'}
        destructive
        onCancel={() => setDiscardTarget(null)}
        onConfirm={() => void handleDiscardDraftConfirm()}
      />
    </AppShell>
  );
};
