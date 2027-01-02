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
import { formatDateShortEs, getTodayLocalSantiago, utcIsoToLocalSantiago } from '../../utils/datetime';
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

import {
  periodMeetings,
  type PeriodScope,
  catalogGroups,
  indexRevisions,
  offsetDate,
  pickMeeting,
  revisionKey,
  shownRevision,
  type Scope,
  type Version,
} from './plannerDisplay';

type StatusFilter = 'all' | PlanningStatus;

interface RequirementModalState {
  areaId: Scope;
  roleId?: UUID;
  teamId?: UUID;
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

  const roleMinistries = useMemo(
    () =>
      activeMinistries
        .filter((m) => canManageMinistry(currentUser, currentPermissions, m.id))
        .map(({ id, name }) => ({
          id,
          name,
          areas: areas.filter((a) => a.ministry_id === id && a.status === 'active'),
          roles: serviceRoles.filter((r) => r.ministry_id === id && r.status === 'active'),
        })),
    [activeMinistries, currentUser, currentPermissions, areas, serviceRoles]
  );

  const activeMinistryId = manageableMinistryIds.includes(selectedMinistryId)
    ? selectedMinistryId
    : (manageableMinistryIds[0] ?? '');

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

  const [periodScope, setPeriodScope] = useState<PeriodScope>(routeEventId ? 'meeting' : 'month');
  const [focusDay, setFocusDay] = useState('');
  const [weekStart, setWeekStart] = useState(todayLocal);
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

  // Toggle por reunión y subárea entre borrador y versión publicada cuando existen ambas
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
    areaId?: Scope;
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
      setFocusDay('');
      setPeriodScope('meeting');
    }
  }, [routeEventId]);

  useEffect(() => {
    setSelectedEventIds([]);
    setFilterTeamId('all');
    setRevisionViewModeByEvent({});
    setSelectedMeetingId(routeEventId ?? '');
    setFocusDay('');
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
      return manageableAreaIds.includes(selectedAreaParam) ? selectedAreaParam : manageableAreaIds[0];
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

  const revisionIndex = useMemo(
    () => indexRevisions(revisions, activeMinistryId, selectedAreaScope),
    [revisions, activeMinistryId, selectedAreaScope]
  );
  const revisionsByEventId = useMemo(() => {
    const map: Record<
      UUID,
      { allDrafts: SupabasePlanningRevisionRow[]; allPublished: SupabasePlanningRevisionRow[] }
    > = {};
    for (const ev of events) map[ev.id] = { allDrafts: [], allPublished: [] };
    for (const pair of revisionIndex.values()) {
      if (pair.draft) map[pair.draft.event_id]?.allDrafts.push(pair.draft);
      if (pair.published) map[pair.published.event_id]?.allPublished.push(pair.published);
    }
    return map;
  }, [events, revisionIndex]);
  const areaName = (id: Scope) =>
    id ? (areas.find((a) => a.id === id)?.name ?? 'Subárea') : 'Sin subárea';
  const focusedArea =
    selectedAreaScope === 'all' || selectedAreaScope === 'none' ? null : selectedAreaScope;
  useEffect(() => {
    setFilterTeamId('all');
    setSelectedEventIds([]);
  }, [selectedAreaScope]);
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

  const timesById = useMemo(
    () => new Map(eventsWithLocal.map((m) => [m.event.id, m.startLocal])),
    [eventsWithLocal]
  );

  const nextUpcomingEvent = useMemo(
    () =>
      eventsWithLocal.find((e) => e.startLocal.dateLocal >= todayLocal) ?? eventsWithLocal[0] ?? null,
    [eventsWithLocal, todayLocal]
  );

  const selectedMeeting = eventsWithLocal.find((m) => m.event.id === selectedMeetingId);
  const day =
    focusDay ||
    selectedMeeting?.startLocal.dateLocal ||
    nextUpcomingEvent?.startLocal.dateLocal ||
    todayLocal;
  const rememberDay = (date: string, id = '') => {
    if (!date) return;
    setFocusDay(date);
    if (!id) setWeekStart(date);
    setSelectedMonth(date.slice(0, 7));
    setSelectedYear(date.slice(0, 4));
    setSelectedMeetingId(id);
  };
  const rememberEvent = (event: SupabaseEventRow) =>
    rememberDay(utcIsoToLocalSantiago(event.starts_at).dateLocal, event.id);

  const periodEvents = useMemo(
    () =>
      periodMeetings(eventsWithLocal, {
        scope: periodScope,
        meetingId: selectedMeetingId,
        day,
        weekStart,
        month: selectedMonth,
        year: selectedYear,
        from: customFrom,
        to: customTo,
      }),
    [
      eventsWithLocal,
      periodScope,
      selectedMeetingId,
      day,
      weekStart,
      selectedMonth,
      selectedYear,
      customFrom,
      customTo,
    ]
  );

  const matchesStatus = (eventId: UUID, areaId: Scope) => {
    const pair = revisionIndex.get(revisionKey(eventId, areaId));
    return (
      statusFilter === 'all' || statusFilter === derivePlanningStatus(pair?.draft, pair?.published)
    );
  };
  const visibleMeetings = useMemo(
    () =>
      periodEvents.filter(({ event }) => {
        if (statusFilter === 'all') return true;
        const entry = revisionsByEventId[event.id];
        const active = [...entry.allDrafts, ...entry.allPublished];
        if (statusFilter === 'unplanned')
          return selectedAreaScope === 'all'
            ? [null, ...activeMinistryAreas.map((a) => a.id)].some(
                (area) => !revisionIndex.has(revisionKey(event.id, area))
              )
            : active.length === 0;
        return active.some((r) => matchesStatus(event.id, r.area_id ?? null));
      }),
    [
      periodEvents,
      statusFilter,
      revisionsByEventId,
      revisionIndex,
      selectedAreaScope,
      activeMinistryAreas,
    ]
  );

  const switchPeriod = (period: PeriodScope) => {
    if (period === periodScope) return;
    const picked = pickMeeting(visibleMeetings, selectedMeetingId, day);
    let ref = day;
    const keepEmptyDay =
      focusDay &&
      !visibleMeetings.some((m) => m.startLocal.dateLocal === focusDay) &&
      ((periodScope === 'month' && focusDay.startsWith(selectedMonth)) ||
        (periodScope === 'year' && focusDay.startsWith(selectedYear)) ||
        (periodScope === 'custom' && focusDay >= customFrom && focusDay <= customTo) ||
        (periodScope === 'week' && focusDay >= weekStart && focusDay < offsetDate(weekStart, 7)));
    if (picked && (!keepEmptyDay || period === 'meeting')) {
      ref = picked.startLocal.dateLocal;
      rememberEvent(picked.event);
    } else {
      if (periodScope === 'month' && selectedMonth && !day.startsWith(selectedMonth))
        ref = selectedMonth + '-01';
      if (periodScope === 'year' && !day.startsWith(selectedYear)) ref = selectedYear + '-01-01';
      if (periodScope === 'custom' && customFrom && (day < customFrom || day > customTo))
        ref = customFrom;
      if (ref !== day) rememberDay(ref);
    }
    if (period === 'week') setWeekStart(ref);
    if (period === 'custom' && (!customFrom || ref < customFrom || ref > customTo)) {
      setCustomFrom(ref);
      setCustomTo(offsetDate(ref, 6));
    }
    setPeriodScope(period);
  };
  useEffect(() => {
    const ids = new Set(visibleMeetings.map((m) => m.event.id));
    setSelectedEventIds((prev) =>
      prev.some((id) => !ids.has(id)) ? prev.filter((id) => ids.has(id)) : prev
    );
  }, [visibleMeetings]);
  const displayed = useMemo(() => {
    const map = new Map<string, SupabasePlanningRevisionRow>();
    for (const { event } of visibleMeetings) {
      const entry = revisionsByEventId[event.id];
      for (const rev of [...entry.allDrafts, ...entry.allPublished]) {
        const area = rev.area_id ?? null;
        const key = revisionKey(event.id, area);
        if (map.has(key)) continue;
        const curr = shownRevision(revisionIndex.get(key), revisionViewModeByEvent[key]);
        if (curr && matchesStatus(event.id, area)) map.set(key, curr);
      }
    }
    return map;
  }, [visibleMeetings, revisionIndex, revisionsByEventId, revisionViewModeByEvent, statusFilter]);
  const roleGroups = useMemo(
    () =>
      catalogGroups(
        areas.filter(
          (a) =>
            a.ministry_id === activeMinistryId &&
            (a.status === 'active' || Array.from(displayed.values()).some((r) => r.area_id === a.id))
        ),
        Object.values(rolesById),
        selectedAreaScope,
        Array.from(displayed.values()),
        requirementsByRevisionId,
        filterTeamId
      ),
    [
      areas,
      activeMinistryId,
      rolesById,
      selectedAreaScope,
      displayed,
      requirementsByRevisionId,
      filterTeamId,
    ]
  );
  const visibleReqs = useMemo(
    () =>
      Array.from(displayed.values())
        .flatMap((r) => requirementsByRevisionId[r.id] ?? [])
        .filter((r) => filterTeamId === 'all' || (r.team_id ?? 'none') === filterTeamId),
    [displayed, requirementsByRevisionId, filterTeamId]
  );
  const reqIndex = useMemo(() => {
    const map = new Map<string, SupabaseEventRequirementRow[]>();
    for (const req of visibleReqs) {
      const key = req.planning_revision_id + '/' + req.service_role_id;
      const list = map.get(key) ?? [];
      list.push(req);
      map.set(key, list);
    }
    return map;
  }, [visibleReqs]);
  const [compact, setCompact] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 767px)').matches
  );
  useEffect(() => {
    const query = window.matchMedia?.('(max-width: 767px)');
    if (!query) return;
    const sync = () => setCompact(query.matches);
    sync();
    query.addEventListener?.('change', sync);
    return () => query.removeEventListener?.('change', sync);
  }, []);

  // La selección de copia no altera los filtros ni la fecha de trabajo.
  const copyArea = selectedAreaScope === 'all' ? (copyModalState.areaId ?? null) : focusedArea;
  const needsAreaChoice =
    selectedAreaScope === 'all' &&
    activeMinistryAreas.length > 0 &&
    copyModalState.areaId === undefined;
  // Opciones para Copiar Planificación (todas las reuniones participantes del ministerio)
  const copyMeetingOptions: CopyPlanningMeetingOption[] = useMemo(() => {
    return events.map((ev) => {
      const entry = revisionIndex.get(revisionKey(ev.id, copyArea));
      const draftRevision = entry?.draft ?? null;
      const publishedRevision = entry?.published ?? null;
      const draftRequirements = draftRevision ? (requirementsByRevisionId[draftRevision.id] ?? []) : [];
      const draftAssignments = draftRevision ? (assignmentsByRevisionId[draftRevision.id] ?? []) : [];
      const publishedRequirements = publishedRevision
        ? (requirementsByRevisionId[publishedRevision.id] ?? [])
        : [];
      const publishedAssignments = publishedRevision
        ? (assignmentsByRevisionId[publishedRevision.id] ?? [])
        : [];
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
  }, [
    events,
    revisionIndex,
    copyArea,
    requirementsByRevisionId,
    assignmentsByRevisionId,
    eventMinistryByEventId,
  ]);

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
      teamMemberships.filter((tm) => tm.status === 'active').map((tm) => `${tm.user_id}::${tm.team_id}`)
    );
    return { activeUserIds, ministryMemberIds, enabledRoleKeys, teamMemberKeys };
  }, [activeUsers, ministryMemberships, userServiceRoles, teamMemberships, activeMinistryId]);

  const hasFutureCopyTarget = useMemo(() => {
    const nowMs = Date.now();
    return (
      events.filter((ev) => ev.status === 'scheduled' && Date.parse(ev.starts_at) > nowMs).length > 0
    );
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

  const future = (event: SupabaseEventRow) =>
    event.status === 'scheduled' && Date.parse(event.starts_at) > Date.now();

  // Borradores publicables dentro de las reuniones del filtro de período y subárea actual
  const visibleDraftCandidates: DraftPublishCandidate[] = useMemo(() => {
    const candidates: DraftPublishCandidate[] = [];
    for (const { event } of visibleMeetings) {
      if (!future(event)) continue;
      const drafts = revisionsByEventId[event.id]?.allDrafts ?? [];
      for (const draft of drafts) {
        if (
          !matchesStatus(event.id, draft.area_id ?? null) ||
          (filterTeamId !== 'all' &&
            !(requirementsByRevisionId[draft.id] ?? []).some(
              (req) => (req.team_id ?? 'none') === filterTeamId
            )) ||
          displayed.get(revisionKey(event.id, draft.area_id ?? null))?.id !== draft.id
        )
          continue;
        candidates.push({
          areaLabel: areaName(draft.area_id ?? null),
          event,
          draftRevision: draft,
          requirements: requirementsByRevisionId[draft.id] ?? [],
          assignments: assignmentsByRevisionId[draft.id] ?? [],
        });
      }
    }
    return candidates;
  }, [
    visibleMeetings,
    revisionsByEventId,
    filterTeamId,
    requirementsByRevisionId,
    assignmentsByRevisionId,
    areas,
    statusFilter,
    revisionIndex,
    displayed,
  ]);

  const initialPublishSelectedIds = useMemo(() => {
    return visibleDraftCandidates
      .filter((c) => !selectedEventIds.length || selectedEventIds.includes(c.event.id))
      .map((c) => c.draftRevision.id);
  }, [selectedEventIds, visibleDraftCandidates]);

  const isLoading = ministriesLoading || (Boolean(activeMinistryId) && planningLoading);

  const periodLabel = useMemo(() => {
    if (periodScope === 'meeting') {
      const m = visibleMeetings[0];
      return m ? `${formatDateShortEs(m.startLocal.dateLocal)} · ${m.event.name}` : 'Vista por reunión';
    }
    if (periodScope === 'day') {
      const d = day;
      return `Día ${formatDateShortEs(d)}`;
    }
    if (periodScope === 'week')
      return formatDateShortEs(weekStart) + ' al ' + formatDateShortEs(offsetDate(weekStart, 6));
    if (periodScope === 'month') return `Mes ${selectedMonth}`;
    if (periodScope === 'year') return `Año ${selectedYear}`;
    return `${customFrom} al ${customTo}`;
  }, [periodScope, visibleMeetings, day, weekStart, selectedMonth, selectedYear, customFrom, customTo]);

  if (!currentUser) return null;
  const canAssignRequirementSlot = (
    req: SupabaseEventRequirementRow,
    isEditingDraft: boolean
  ): boolean => {
    if (!isEditingDraft) return false;
    if (canManageRequirementsAndPublish) return true;
    return req.team_id !== null && teamLeaderTeamIds.includes(req.team_id);
  };

  const editorAreaId = requirementModal?.areaId ?? null;
  const canEditArea = (area: Scope) =>
    canManageRequirementsAndPublish &&
    (selectedAreaScope === 'all' || focusedArea === area) &&
    (area === null || activeMinistryAreas.some((a) => a.id === area));
  const showVersion = (event: SupabaseEventRow, area: Scope, version: Version) => {
    rememberEvent(event);
    setRevisionViewModeByEvent((prev) => ({ ...prev, [revisionKey(event.id, area)]: version }));
  };
  const handleCreateDraft = async (event: SupabaseEventRow, area: Scope) => {
    if (!canEditArea(area) || isMutating) return;
    try {
      await createDraft({ eventId: event.id, ministryId: activeMinistryId, areaId: area });
      showVersion(event, area, 'draft');
      setStatusFilter('all');
      showToast('Borrador habilitado para ' + areaName(area) + '.', 'success');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'No se pudo crear el borrador.', 'error');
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
      showToast(err instanceof Error ? err.message : 'No se pudo descartar el borrador.', 'error');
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
    const ids = new Set(visibleReqs.map((r) => r.id));
    const displayedAssignments = Array.from(displayed.values())
      .flatMap((r) => assignmentsByRevisionId[r.id] ?? [])
      .filter((a) =>
        a.event_requirement_id
          ? ids.has(a.event_requirement_id)
          : reqIndex.get(a.planning_revision_id + '/' + a.service_role_id)?.length
      );
    const { exportSupabasePlannerToExcel } = await import('../../utils/exportUtils');
    exportSupabasePlannerToExcel({
      ministryName: currentMinistry.name,
      events: visibleMeetings.map((m) => ({
        id: m.event.id,
        dateLocal: m.startLocal.dateLocal,
        startTimeLocal: m.startLocal.timeLocal,
        name: m.event.name,
      })),
      roles: shownGroups.flatMap((g) =>
        g.roles.map((role) => ({ id: role.id, name: g.name + ' · ' + role.name }))
      ),
      requirements: visibleReqs,
      assignments: displayedAssignments,
      profilesById: mergedProfilesById,
    });
  };

  const toggleSelectEvent = (evId: UUID) => {
    const event = events.find((e) => e.id === evId);
    if (event) rememberEvent(event);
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
    const editable = future(event) && canAssignRequirementSlot(req, isEditingDraft);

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

      const assignedProfile = existing?.user_id ? mergedProfilesById[existing.user_id] : undefined;

      slots.push(
        <button
          key={`${req.id}-slot-${slotNum}`}
          type="button"
          disabled={!editable || !role}
          onClick={() => {
            if (!editable || !role) return;
            rememberEvent(event);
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
            existing?.user_id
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
            {existing?.user_id ? (
              <span className="font-title text-title-sm truncate text-light-on-surface dark:text-dark-on-surface">
                {assignedProfile?.full_name || 'Servidor asignado'}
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
          {isEditingDraft && future(event) && canManageRequirementsAndPublish && (
            <button
              type="button"
              onClick={() => {
                rememberEvent(event);
                setRequirementModal({
                  areaId: revisions.find((r) => r.id === req.planning_revision_id)?.area_id ?? null,
                  event,
                  eventMinistry,
                  revisionId: req.planning_revision_id,
                  existingRequirement: req,
                });
              }}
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

  const tool =
    'inline-flex items-center gap-1 rounded border border-light-outline-strong dark:border-dark-outline-strong px-2 py-1 text-label-sm hover:border-light-primary disabled:opacity-50';
  const action =
    'inline-flex items-center gap-1 text-label-sm font-medium text-light-primary dark:text-dark-primary hover:underline disabled:opacity-50';
  const openEditor = (event: SupabaseEventRow, areaId: Scope, roleId?: UUID) => {
    if (!canEditArea(areaId) || isMutating || !future(event)) return;
    rememberEvent(event);
    const draft = revisionIndex.get(revisionKey(event.id, areaId))?.draft;
    setRequirementModal({
      event,
      areaId,
      roleId,
      revisionId: draft?.id ?? '',
      existingRequirement: null,
      teamId: filterTeamId === 'all' || filterTeamId === 'none' ? undefined : filterTeamId,
      eventMinistry: eventMinistryByEventId[event.id],
    });
  };
  const meetingHeader = ({ event, startLocal, endLocal }: (typeof visibleMeetings)[number]) => {
    const label =
      formatDateShortEs(startLocal.dateLocal) + ' · ' + startLocal.timeLocal + '–' + endLocal.timeLocal;
    return (
      <div className="flex flex-col gap-1 text-left">
        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            className="no-print"
            checked={selectedEventIds.includes(event.id)}
            aria-label={'Seleccionar ' + event.name + ' ' + label}
            onChange={() => toggleSelectEvent(event.id)}
          />
          <button
            type="button"
            title="Ver este día"
            className="font-semibold tabular-nums hover:underline"
            onClick={() => {
              rememberEvent(event);
              setPeriodScope('day');
            }}
          >
            {label}
          </button>
        </div>
        <button
          type="button"
          className="text-left text-label-md hover:underline"
          title="Ver solo esta reunión"
          onClick={() => {
            rememberEvent(event);
            setPeriodScope('meeting');
          }}
        >
          {event.name}
        </button>
        {periodScope === 'meeting' && event.location && <span>{event.location}</span>}
      </div>
    );
  };
  const areaControls = (event: SupabaseEventRow, area: Scope) => {
    if (!matchesStatus(event.id, area)) return <span className="text-label-sm">Fuera del filtro</span>;
    const pair = revisionIndex.get(revisionKey(event.id, area));
    const draft = pair?.draft;
    const published = pair?.published;
    const current = displayed.get(revisionKey(event.id, area));
    const editable = canEditArea(area) && future(event);
    return (
      <div className="flex flex-wrap items-center gap-2 text-label-sm">
        {draft && published ? (
          (['draft', 'published'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={
                tool + (current?.status === mode ? ' bg-light-primary text-light-on-primary' : '')
              }
              aria-pressed={current?.status === mode}
              onClick={() => showVersion(event, area, mode)}
            >
              {mode === 'draft' ? 'Borrador v' + draft.version : 'Publicada v' + published.version}
            </button>
          ))
        ) : (
          <PlanningStatusBadge status={derivePlanningStatus(draft, published)} />
        )}
        <div className="no-print flex gap-2 flex-wrap">
          {editable && !draft && (
            <button
              type="button"
              className={tool}
              disabled={isMutating}
              onClick={() => void handleCreateDraft(event, area)}
            >
              <FolderPlus size={14} />
              {published ? 'Crear borrador de cambios' : 'Crear borrador'}
            </button>
          )}
          {editable && draft && current?.status === 'draft' && (
            <>
              <button
                type="button"
                className={action}
                disabled={isMutating}
                onClick={() => openEditor(event, area)}
              >
                <Plus size={14} />
                Agregar función
              </button>
              <button
                type="button"
                className={tool + ' text-light-error dark:text-dark-error'}
                disabled={isMutating}
                onClick={() => {
                  rememberEvent(event);
                  setDiscardTarget({
                    revision: draft,
                    eventName:
                      event.name +
                      ' · ' +
                      utcIsoToLocalSantiago(event.starts_at).timeLocal +
                      ' · ' +
                      areaName(area),
                  });
                }}
              >
                <Trash2 size={13} />
                Descartar
              </button>
            </>
          )}
          {canEditArea(area) && current && Boolean(requirementsByRevisionId[current.id]?.length) && (
            <button
              type="button"
              className={tool}
              disabled={isMutating}
              onClick={() => {
                rememberEvent(event);

                setCopyModalState({
                  open: true,
                  areaId: area,
                  sourceEventId: event.id,
                  sourceRevisionMode: current.status === 'draft' ? 'draft' : 'published',
                });
              }}
            >
              <Copy size={13} />
              Copiar planificación
            </button>
          )}
        </div>
      </div>
    );
  };
  const cell = (event: SupabaseEventRow, role: SupabaseServiceRoleRow, area: Scope) => {
    if (!matchesStatus(event.id, area)) return '—';
    const revision = displayed.get(revisionKey(event.id, area));
    const reqs = revision ? reqIndex.get(revision.id + '/' + role.id) : undefined;
    if (!revision || !reqs?.length) {
      if (
        canEditArea(area) &&
        future(event) &&
        role.status === 'active' &&
        filterTeamId === 'all' &&
        (!revision ||
          revision.status === 'draft' ||
          !revisionIndex.get(revisionKey(event.id, area))?.draft)
      )
        return (
          <button
            type="button"
            className={action + ' no-print'}
            disabled={isMutating}
            aria-label={
              'Agregar ' + role.name + ' a ' + event.name + ' ' + timesById.get(event.id)?.timeLocal
            }
            onClick={() => openEditor(event, area, role.id)}
          >
            <Plus size={15} />
            Agregar
          </button>
        );
      return (
        <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
          {filterTeamId === 'all' ? 'No requerida' : 'Sin cupos para este filtro'}
        </span>
      );
    }
    return reqs.map((req) => (
      <div key={req.id} className="mb-2 last:mb-0">
        {req.team_id && (
          <div className="text-label-sm font-semibold mb-1">
            {teamsById[req.team_id]?.name ?? 'Equipo'}
          </div>
        )}
        {renderSlotListForRequirement({
          event,
          eventMinistry: eventMinistryByEventId[event.id],
          req,
          revAssignments: assignmentsByRevisionId[revision.id] ?? [],
          isEditingDraft: revision.status === 'draft',
        })}
      </div>
    ));
  };
  const shownGroups = roleGroups.filter((g) =>
    visibleMeetings.some((m) => matchesStatus(m.event.id, g.id))
  );
  // Si está en /planificacion/:eventId y el evento solicitado no participa en el ministerio
  const routeEventNotInMinistry = Boolean(
    periodScope === 'meeting' &&
    routeEventId &&
    selectedMeetingId === routeEventId &&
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
                !(needsAreaChoice
                  ? revisions.some(
                      (r) =>
                        r.ministry_id === activeMinistryId && requirementsByRevisionId[r.id]?.length
                    )
                  : copyMeetingOptions.some((m) => m.hasAnyRequirements)) ||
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
              disabled={initialPublishSelectedIds.length === 0 || isMutating}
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
                Modo <strong>Jefe de equipo</strong>: puedes asignar o retirar servidores en los cupos
                asignados a tu(s) equipo(s) dentro de borradores existentes. La creación/descarte de
                borradores, edición de requerimientos y publicación corresponden al líder del
                ministerio, líder de subárea o administrador.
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
              {selectedAreaScope === 'all' &&
                visibleDraftCandidates.length > 1 &&
                hasFullMinistryAccess && (
                  <span className="font-label text-light-primary">
                    {visibleDraftCandidates.length} borrador(es) listos para publicación conjunta
                  </span>
                )}
            </div>
          )}

          <div className="no-print rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface/60 px-gutter-sm py-gutter-xs text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted flex flex-wrap items-center justify-between gap-2 tabular-nums">
            <span>
              Umbrales referenciales de sobrecarga: <strong>{orgSettings.monthly_turn_warning}</strong>{' '}
              turnos/mes · <strong>{orgSettings.consecutive_weeks_warning}</strong> semanas consecutivas
              · Doble reunión en el día:{' '}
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
                  {ministryTeams
                    .filter(
                      (t) => selectedAreaScope === 'all' || !t.area_id || t.area_id === focusedArea
                    )
                    .map((t) => (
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
                    onClick={() => switchPeriod(p.key)}
                    className={`px-gutter-sm py-1 rounded border font-label text-label-sm ${
                      periodScope === p.key
                        ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                        : 'border-light-outline dark:border-dark-outline text-light-on-surface-muted'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}

                {(periodScope === 'day' || periodScope === 'week') && (
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Período anterior"
                      className="rounded border px-3 py-1"
                      onClick={() =>
                        rememberDay(
                          offsetDate(
                            periodScope === 'day' ? day : weekStart,
                            periodScope === 'day' ? -1 : -7
                          )
                        )
                      }
                    >
                      ‹
                    </button>
                    <input
                      type="date"
                      aria-label={periodScope === 'day' ? 'Día a planificar' : 'Inicio de semana'}
                      className="rounded border bg-light-surface dark:bg-dark-surface px-2 py-1"
                      value={periodScope === 'day' ? day : weekStart}
                      onChange={(e) => rememberDay(e.target.value)}
                    />
                    <button
                      type="button"
                      aria-label="Período siguiente"
                      className="rounded border px-3 py-1"
                      onClick={() =>
                        rememberDay(
                          offsetDate(
                            periodScope === 'day' ? day : weekStart,
                            periodScope === 'day' ? 1 : 7
                          )
                        )
                      }
                    >
                      ›
                    </button>
                  </div>
                )}
                {periodScope === 'year' && (
                  <select
                    aria-label="Año a planificar"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md tabular-nums"
                  >
                    {Array.from({ length: 5 }, (_, i) =>
                      String(Number(todayLocal.slice(0, 4)) - 1 + i)
                    ).map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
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
                    onChange={(e) => {
                      const target = events.find((ev) => ev.id === e.target.value);
                      if (target) rememberEvent(target);
                    }}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-label-md max-w-xs"
                  >
                    {eventsWithLocal.map(({ event, startLocal }) => (
                      <option key={event.id} value={event.id}>
                        {formatDateShortEs(startLocal.dateLocal)} {startLocal.timeLocal} · {event.name}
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
                {[
                  'Ene',
                  'Feb',
                  'Mar',
                  'Abr',
                  'May',
                  'Jun',
                  'Jul',
                  'Ago',
                  'Sep',
                  'Oct',
                  'Nov',
                  'Dic',
                ].map((label, idx) => {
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
                })}
              </div>
            )}

            <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
              {canManageRequirementsAndPublish && '«Agregar» habilita la función solo en esa reunión. '}
              «Vacante» indica un cupo sin servidor. Pulsa la fecha para ver el día o el nombre para
              abrir una reunión.
            </p>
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
                          .filter((m) => visibleDraftCandidates.some((c) => c.event.id === m.event.id))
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
                    onClick={() => rememberEvent(nextUpcomingEvent.event)}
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
          ) : shownGroups.length === 0 ? (
            <EmptyState
              title="No hay funciones con estos filtros"
              description="Revisa la subárea y el equipo seleccionados."
              action={
                <button
                  className={tool}
                  onClick={() => {
                    setFilterTeamId('all');
                    setStatusFilter('all');
                  }}
                >
                  Limpiar filtros
                </button>
              }
            />
          ) : compact || periodScope === 'meeting' ? (
            <div className="flex flex-col gap-5">
              {visibleMeetings.map((meeting) => (
                <section
                  key={meeting.event.id}
                  className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-4"
                >
                  {meetingHeader(meeting)}
                  {shownGroups
                    .filter((g) => matchesStatus(meeting.event.id, g.id))
                    .map((g) => (
                      <section key={g.id ?? 'none'} className="mt-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 bg-light-surface-subtle dark:bg-dark-surface">
                          <h3 className="font-semibold">{g.name}</h3>
                          {areaControls(meeting.event, g.id)}
                        </div>
                        <div className="mt-2 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                          {g.roles.map((role) => (
                            <article
                              key={role.id}
                              className="rounded-lg border border-light-outline dark:border-dark-outline p-3"
                            >
                              <h4 className="font-semibold mb-2">{role.name}</h4>
                              {cell(meeting.event, role, g.id)}
                            </article>
                          ))}
                        </div>
                      </section>
                    ))}
                </section>
              ))}
            </div>
          ) : (
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated overflow-x-auto">
              <table className="w-full text-left border-collapse text-body-md">
                <thead>
                  <tr>
                    <th
                      scope="col"
                      className="sticky left-0 z-10 bg-light-surface dark:bg-dark-surface-elevated min-w-44 p-3"
                    >
                      Función
                    </th>
                    {visibleMeetings.map((meeting) => (
                      <th
                        key={meeting.event.id}
                        scope="col"
                        className="min-w-64 p-3 align-top border-l border-light-outline dark:border-dark-outline"
                      >
                        {meetingHeader(meeting)}
                      </th>
                    ))}
                  </tr>
                </thead>
                {shownGroups.map((g) => (
                  <tbody
                    key={g.id ?? 'none'}
                    className="divide-y divide-light-outline dark:divide-dark-outline"
                  >
                    <tr className="bg-light-surface-subtle dark:bg-dark-surface">
                      <th
                        scope="rowgroup"
                        className="sticky left-0 bg-light-surface-subtle dark:bg-dark-surface px-3 py-2 text-title-md"
                      >
                        {g.name}
                      </th>
                      {visibleMeetings.map(({ event }) => (
                        <td
                          key={event.id}
                          className="border-l border-light-outline dark:border-dark-outline p-2 align-top"
                        >
                          {areaControls(event, g.id)}
                        </td>
                      ))}
                    </tr>
                    {g.roles.map((role) => (
                      <tr key={role.id}>
                        <th
                          scope="row"
                          className="sticky left-0 bg-light-surface dark:bg-dark-surface-elevated p-3 align-top font-medium"
                        >
                          {role.name}
                        </th>
                        {visibleMeetings.map(({ event }) => (
                          <td
                            key={event.id}
                            className="border-l border-light-outline dark:border-dark-outline p-3 align-top"
                          >
                            {cell(event, role, g.id)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </section>
          )}

          {/* Historial reciente de lotes publicados */}
          {publicationBatches.length > 0 && (
            <section className="no-print rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-light-primary" />
                <h2 className="font-title text-title-md">
                  Publicaciones recientes de {currentMinistry?.name}
                </h2>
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
          initialRoleId={requirementModal.roleId}
          initialTeamId={requirementModal.teamId}
          activeRoles={activeMinistryRoles.filter((r) => (r.area_id ?? null) === editorAreaId)}
          areas={activeMinistryAreas.filter((a) => a.id === editorAreaId)}
          draftAreaId={editorAreaId}
          draftMinistry={currentMinistry}
          roleMinistries={roleMinistries}
          onCreateRole={
            hasFullMinistryAccess && roleMinistries.some((m) => m.id === activeMinistryId)
              ? async (ministryId, name, areaId) => {
                  const target = roleMinistries.find((m) => m.id === ministryId);
                  if (!target || (areaId && !target.areas.some((a) => a.id === areaId))) {
                    throw new Error('Revisa el ministerio y la subárea seleccionados.');
                  }
                  return createServiceRole({ ministryId, name, areaId, description: null });
                }
              : undefined
          }
          activeTeams={ministryTeams.filter((t) => t.area_id == null || t.area_id === editorAreaId)}
          isSubmitting={isMutating}
          onClose={() => setRequirementModal(null)}
          onSave={async (input) => {
            const { event, areaId } = requirementModal;
            if (!canEditArea(areaId)) throw new Error('Revisa la subárea antes de guardar.');
            const revisionId =
              input.revisionId ||
              (await createDraft({ eventId: event.id, ministryId: activeMinistryId, areaId }));
            if (!input.revisionId)
              setRequirementModal((prev) =>
                prev === requirementModal ? { ...prev, revisionId } : prev
              );
            try {
              await saveRequirement({ ...input, revisionId });
            } catch (error) {
              if (input.revisionId) throw error;
              throw new Error(
                'Borrador creado. La función no se guardó. ' +
                  (error instanceof Error ? error.message : 'Revisa los datos e inténtalo otra vez.')
              );
            }
            showVersion(event, areaId, 'draft');
            setStatusFilter('all');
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
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Elegir subárea"
            className="max-h-[80vh] overflow-auto rounded-lg bg-light-surface dark:bg-dark-surface p-5"
          >
            <h2 className="font-bold">¿Qué planificación quieres copiar?</h2>
            <p className="my-3">La copia se guardará en la misma subárea de la otra reunión.</p>
            {[...activeMinistryAreas, { id: 'none', name: 'Sin subárea (ministerio)' }].map((a) => (
              <button
                key={a.id}
                className="block w-full border-t p-3 text-left disabled:opacity-50"
                disabled={
                  !revisions.some(
                    (r) =>
                      r.ministry_id === activeMinistryId &&
                      (r.area_id ?? 'none') === a.id &&
                      (!copyModalState.sourceEventId || r.event_id === copyModalState.sourceEventId) &&
                      requirementsByRevisionId[r.id]?.length
                  )
                }
                onClick={() =>
                  setCopyModalState((prev) => ({ ...prev, areaId: a.id === 'none' ? null : a.id }))
                }
              >
                {a.name}
              </button>
            ))}
            <button
              className="mt-3"
              onClick={() => setCopyModalState({ open: false, sourceEventId: null })}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {/* Modal unificado: copiar planificación entre reuniones */}
      {activeMinistryId && currentMinistry && (
        <CopyPlanningModal
          open={copyModalState.open && !needsAreaChoice}
          ministryId={activeMinistryId}
          ministryName={currentMinistry.name + ' · ' + areaName(copyArea)}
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
            const target = events.find((e) => e.id === targetEventId);
            if (target) showVersion(target, copyArea, 'draft');
            setFilterTeamId('all');
            setStatusFilter('all');
            if (target) {
              setPeriodScope('meeting');
              setSelectedMeetingId(targetEventId);
            }
          }}
          onExecuteCopy={async (input) => {
            const origin = revisions.find(
              (r) => r.id === input.sourceRevisionId && r.ministry_id === activeMinistryId
            );
            const targetAreaId = copyArea;
            if (
              !origin ||
              (origin.area_id ?? null) !== targetAreaId ||
              needsAreaChoice ||
              !canEditArea(targetAreaId)
            ) {
              throw new Error('Revisa la subárea de origen antes de copiar.');
            }
            const res = await copyPlanning({ ...input, targetAreaId });
            const outcome = classifyCopyPlanningOutcome(res);
            showToast(
              outcome.kind === 'no_changes'
                ? 'Sin cambios realizados: no se agregaron nuevas funciones ni servidores.'
                : `${outcome.title} (${res.functionsCopied} función(es), ${res.serversAssigned} servidor(es) asignado(s)${res.pendingSlots > 0 ? `, ${res.pendingSlots} pendiente(s)` : ''}).`,
              outcome.kind === 'completed' ? 'success' : outcome.kind === 'partial' ? 'warning' : 'info'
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
          periodLabel={
            filterTeamId === 'all'
              ? periodLabel
              : periodLabel +
                ' · Se publica el borrador completo de cada subárea seleccionada, incluidos sus demás equipos.'
          }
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
