import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  CalendarCheck,
  Check,
  Edit3,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { MinistryIcon } from '../../components/ui/MinistryIcon';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseEvents } from '../../hooks/useSupabaseEvents';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { createUuid } from '../../lib/uuid';
import {
  canManageAnyArea,
  canManageMinistry,
  canManageTeam,
  getManageableAreaIds,
  isGeneralAdmin,
} from '../../services/permissions';
import { formatSupabaseEventLocalTimes } from '../../services/supabase/supabaseEventsService';
import {
  buildMinistryAreaTree,
  getDescendantAreaIds,
  searchSupabaseAreaCandidates,
  type SupabaseAreaCandidateRow,
} from '../../services/supabase/supabaseMinistriesService';
import type {
  SupabaseMinistryAreaRow,
  SupabaseServiceRoleRow,
  SupabaseTeamRow,
} from '../../types/domain';
import { formatDateShortEs, getTodayLocalSantiago } from '../../utils/datetime';

type TabKey =
  | 'resumen'
  | 'servidores'
  | 'subareas'
  | 'equipos'
  | 'funciones'
  | 'planificacion'
  | 'configuracion';

const ICON_OPTIONS = [
  { key: 'music', label: 'Música' },
  { key: 'sliders', label: 'Producción' },
  { key: 'hand-heart', label: 'Servicio' },
  { key: 'camera', label: 'Cámara / Foto' },
  { key: 'mic', label: 'Voz / Predicación' },
  { key: 'video', label: 'Video / Streaming' },
  { key: 'shield', label: 'Cuidado / Seguridad' },
  { key: 'users', label: 'Comunidad' },
];

const COLOR_OPTIONS = ['#DC8541', '#2E7D6F', '#6B5B95', '#3B6E8C', '#C05640', '#5B7C4B'];

const TREE_INDENT_CLASSES = ['pl-0', 'pl-5', 'pl-10', 'pl-14', 'pl-16'] as const;

function getTabFromPathname(pathname: string): TabKey {
  if (pathname.endsWith('/servidores')) return 'servidores';
  if (pathname.endsWith('/subareas')) return 'subareas';
  if (pathname.endsWith('/equipos')) return 'equipos';
  if (pathname.endsWith('/funciones')) return 'funciones';
  return 'servidores';
}

const SupabaseMinistryDetailView: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { currentUser, currentPermissions, isSupabaseAuth, isSupabasePlanning } = usePlatform();
  const { showToast } = useToast();
  const {
    events: sbEvents,
    eventMinistries: sbEventMinistries,
    publishedRevisions: sbPublishedRevisions,
    isLoading: sbEventsLoading,
  } = useSupabaseEvents();
  const {
    ministries,
    areas,
    areaMemberships,
    teams,
    serviceRoles,
    ministryMemberships,
    teamMemberships,
    userServiceRoles,
    joinRequests,
    permissionAssignments,
    activeUsers,
    profilesById,
    isLoading,
    isFetching,
    error,
    isMutating,
    refetch,
    updateMinistry,
    createArea,
    updateArea,
    createTeam,
    updateTeam,
    createServiceRole,
    updateServiceRole,
    setMinistryLeader,
    setAreaLeader,
    setAreaMember,
    setTeamLeader,
    addMember,
    archiveMember,
    setTeamMember,
    setUserServiceRole,
    submitJoinRequest,
    cancelJoinRequest,
    resolveJoinRequest,
  } = useSupabaseMinistries();

  const [activeTab, setActiveTab] = useState<TabKey>(() => getTabFromPathname(location.pathname));

  useEffect(() => {
    setActiveTab(getTabFromPathname(location.pathname));
  }, [location.pathname]);

  // Servidores tab state
  const [selectedCandidateId, setSelectedCandidateId] = useState('');
  const [showArchivedMembers, setShowArchivedMembers] = useState(false);
  const [archiveMemberTarget, setArchiveMemberTarget] = useState<{
    userId: string;
    fullName: string;
  } | null>(null);

  // Resumen / Líderes state
  const [selectedLeaderCandidateId, setSelectedLeaderCandidateId] = useState('');

  // Subáreas state
  const [showArchivedAreas, setShowArchivedAreas] = useState(false);
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaDescription, setNewAreaDescription] = useState('');
  const [newParentAreaId, setNewParentAreaId] = useState('');
  const [editingArea, setEditingArea] = useState<SupabaseMinistryAreaRow | null>(null);
  const [editAreaName, setEditAreaName] = useState('');
  const [editAreaDescription, setEditAreaDescription] = useState('');
  const [editAreaParentId, setEditAreaParentId] = useState('');
  const [areaLeaderSelect, setAreaLeaderSelect] = useState<Record<string, string>>({});
  const [areaMemberSearch, setAreaMemberSearch] = useState<Record<string, string>>({});
  const [areaCandidates, setAreaCandidates] = useState<Record<string, SupabaseAreaCandidateRow[]>>({});
  const [areaCandidateLoading, setAreaCandidateLoading] = useState<Record<string, boolean>>({});

  // Equipos state
  const [showArchivedTeams, setShowArchivedTeams] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamDescription, setNewTeamDescription] = useState('');
  const [newTeamAreaId, setNewTeamAreaId] = useState('');
  const [editingTeam, setEditingTeam] = useState<SupabaseTeamRow | null>(null);
  const [editTeamName, setEditTeamName] = useState('');
  const [editTeamDescription, setEditTeamDescription] = useState('');
  const [editTeamAreaId, setEditTeamAreaId] = useState('');
  const [teamLeaderSelect, setTeamLeaderSelect] = useState<Record<string, string>>({});
  const [teamMemberSelect, setTeamMemberSelect] = useState<Record<string, string>>({});

  // Funciones state
  const [showArchivedRoles, setShowArchivedRoles] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDescription, setNewRoleDescription] = useState('');
  const [newRoleAreaId, setNewRoleAreaId] = useState('');
  const [editingRole, setEditingRole] = useState<SupabaseServiceRoleRow | null>(null);
  const [editRoleName, setEditRoleName] = useState('');
  const [editRoleDescription, setEditRoleDescription] = useState('');
  const [editRoleAreaId, setEditRoleAreaId] = useState('');

  // Configuración state
  const ministry = ministries.find((m) => m.id === id) ?? null;
  const [configName, setConfigName] = useState('');
  const [configDesc, setConfigDesc] = useState('');
  const [configIcon, setConfigIcon] = useState('music');
  const [configColor, setConfigColor] = useState('#DC8541');

  useEffect(() => {
    if (ministry) {
      setConfigName(ministry.name);
      setConfigDesc(ministry.description ?? '');
      setConfigIcon(ministry.icon || 'music');
      setConfigColor(ministry.color || '#DC8541');
    }
  }, [ministry]);

  const ministryAreas = useMemo(
    () => (ministry ? areas.filter((a) => a.ministry_id === ministry.id) : []),
    [areas, ministry]
  );

  const areaTree = useMemo(
    () => buildMinistryAreaTree(ministryAreas, { includeArchived: showArchivedAreas }),
    [ministryAreas, showArchivedAreas]
  );

  const editingAreaDescendants = useMemo(() => {
    if (!editingArea) return new Set<string>();
    return getDescendantAreaIds(ministryAreas, editingArea.id);
  }, [editingArea, ministryAreas]);

  if (!currentUser) return null;

  if (isLoading) {
    return (
      <AppShell title="Cargando ministerio..." maxWidthClass="max-w-6xl">
        <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center">
          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
            Consultando estructura ministerial en Supabase...
          </p>
        </div>
      </AppShell>
    );
  }

  if (error) {
    return (
      <AppShell title="Error al cargar ministerio" maxWidthClass="max-w-6xl">
        <div className="rounded-xl border border-light-error bg-light-error-container/25 dark:bg-dark-error-container/25 p-gutter-lg flex flex-col gap-gutter-sm">
          <div className="flex items-start gap-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-light-error dark:text-dark-error" />
            <div>
              <p className="font-title text-title-md">
                No fue posible cargar la información desde Supabase
              </p>
              <p className="mt-1">{error.message}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-gutter-sm">
            <button
              type="button"
              onClick={() => void refetch()}
              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reintentar consulta</span>
            </button>
            <Link
              to="/ministerios"
              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver a ministerios</span>
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  if (!ministry) {
    return (
      <AppShell title="Ministerio no encontrado">
        <EmptyState
          title="Ministerio no encontrado"
          description="El ministerio solicitado no existe en Supabase o no tienes acceso para consultarlo."
          action={
            <Link
              to="/ministerios"
              className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
            >
              Volver a ministerios
            </Link>
          }
        />
      </AppShell>
    );
  }

  const isAdmin = isGeneralAdmin(currentUser, currentPermissions);
  const canManage = canManageMinistry(currentUser, currentPermissions, ministry.id);
  const manageableAreaIds = getManageableAreaIds(currentUser, currentPermissions, ministry.id);
  const manageableAreaSet = new Set(manageableAreaIds);
  const canManageAnySubarea = canManageAnyArea(currentUser, currentPermissions, ministry.id);

  const activeAreas = ministryAreas.filter((a) => a.status === 'active');
  const archivedAreasCount = ministryAreas.filter((a) => a.status === 'archived').length;

  const ministryTeams = teams.filter((t) => t.ministry_id === ministry.id);
  const activeTeams = ministryTeams.filter((t) => t.status === 'active');
  const archivedTeamsCount = ministryTeams.filter((t) => t.status === 'archived').length;
  const visibleTeams = showArchivedTeams ? ministryTeams : activeTeams;

  const ministryRoles = serviceRoles.filter((r) => r.ministry_id === ministry.id);
  const activeRoles = ministryRoles.filter((r) => r.status === 'active');
  const archivedRolesCount = ministryRoles.filter((r) => r.status === 'archived').length;
  const visibleRoles = showArchivedRoles ? ministryRoles : activeRoles;

  const ministryMemberRows = ministryMemberships.filter((mm) => mm.ministry_id === ministry.id);
  const activeMembers = ministryMemberRows
    .filter((mm) => mm.status === 'active')
    .sort((a, b) => {
      const nameA = profilesById[a.user_id]?.full_name ?? '';
      const nameB = profilesById[b.user_id]?.full_name ?? '';
      return nameA.localeCompare(nameB, 'es');
    });
  const archivedMembers = ministryMemberRows
    .filter((mm) => mm.status === 'archived')
    .sort((a, b) => {
      const nameA = profilesById[a.user_id]?.full_name ?? '';
      const nameB = profilesById[b.user_id]?.full_name ?? '';
      return nameA.localeCompare(nameB, 'es');
    });

  const isCurrentUserMember = activeMembers.some((mm) => mm.user_id === currentUser.id);
  const nonMemberCandidates = activeUsers.filter(
    (u) => !activeMembers.some((mm) => mm.user_id === u.userId)
  );

  const ministryLeaderPerms = permissionAssignments.filter(
    (p) => p.ministry_id === ministry.id && p.permission === 'ministry_leader'
  );
  const ministryLeaderIds = new Set(ministryLeaderPerms.map((p) => p.user_id));
  const nonLeaderCandidates = activeUsers.filter((u) => !ministryLeaderIds.has(u.userId));

  const areaLeaderPerms = permissionAssignments.filter(
    (p) => p.ministry_id === ministry.id && p.permission === 'area_leader' && p.area_id
  );
  const activeAreaMemberships = areaMemberships.filter(
    (am) => am.ministry_id === ministry.id && am.status === 'active'
  );

  const teamLeaderPerms = permissionAssignments.filter(
    (p) => p.ministry_id === ministry.id && p.permission === 'team_leader' && p.team_id
  );

  const pendingJoinRequests = joinRequests.filter(
    (jr) => jr.ministry_id === ministry.id && jr.status === 'pending'
  );
  const myPendingJoinRequest =
    pendingJoinRequests.find((jr) => jr.user_id === currentUser.id) ?? null;

  const getUserDisplay = (userId: string) => {
    const profile = profilesById[userId];
    return {
      fullName: profile?.full_name?.trim() || 'Usuario sin nombre',
      avatarUrl: profile?.avatar_url ?? null,
    };
  };

  const handleSubmitJoinRequest = async () => {
    try {
      await submitJoinRequest({ ministryId: ministry.id, userId: currentUser.id });
      showToast('Solicitud de ingreso enviada.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo enviar la solicitud.',
        'error'
      );
    }
  };

  const handleCancelJoinRequest = async () => {
    if (!myPendingJoinRequest) return;
    try {
      await cancelJoinRequest({ requestId: myPendingJoinRequest.id, userId: currentUser.id });
      showToast('Solicitud cancelada.', 'info');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo cancelar la solicitud.',
        'error'
      );
    }
  };

  const handleResolveJoin = async (requestId: string, approved: boolean) => {
    try {
      await resolveJoinRequest({ requestId, approved });
      showToast(
        approved ? 'Solicitud aprobada e incorporación registrada.' : 'Solicitud rechazada.',
        approved ? 'success' : 'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo resolver la solicitud.',
        'error'
      );
    }
  };

  const handleAddMember = async () => {
    if (!selectedCandidateId || !canManage) return;
    try {
      await addMember({ ministryId: ministry.id, userId: selectedCandidateId });
      setSelectedCandidateId('');
      showToast('Servidor incorporado al ministerio.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo incorporar al servidor.',
        'error'
      );
    }
  };

  const handleConfirmArchiveMember = async () => {
    if (!archiveMemberTarget || !canManage) return;
    try {
      await archiveMember({ ministryId: ministry.id, userId: archiveMemberTarget.userId });
      showToast(`Membresía de ${archiveMemberTarget.fullName} archivada.`, 'info');
      setArchiveMemberTarget(null);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo archivar al miembro.',
        'error'
      );
    }
  };

  const handleReactivateMember = async (userId: string) => {
    if (!canManage) return;
    try {
      await addMember({ ministryId: ministry.id, userId });
      showToast('Servidor reactivado en el ministerio.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo reactivar al servidor.',
        'error'
      );
    }
  };

  const handleToggleUserRole = async (userId: string, roleId: string, currentlyEnabled: boolean) => {
    const role = ministryRoles.find((r) => r.id === roleId);
    const canToggleThisRole =
      canManage || Boolean(role?.area_id && manageableAreaSet.has(role.area_id));
    if (!canToggleThisRole) return;
    try {
      await setUserServiceRole({ roleId, userId, enabled: !currentlyEnabled });
      showToast('Función habilitada actualizada.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo actualizar la función.',
        'error'
      );
    }
  };

  const handleToggleMinistryLeader = async (userId: string, enabled: boolean) => {
    if (!isAdmin) return;
    try {
      await setMinistryLeader({ ministryId: ministry.id, userId, enabled });
      if (enabled) setSelectedLeaderCandidateId('');
      showToast(
        enabled ? 'Líder de ministerio asignado.' : 'Liderazgo de ministerio removido.',
        enabled ? 'success' : 'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo actualizar el liderazgo.',
        'error'
      );
    }
  };

  const handleToggleAreaLeader = async (areaId: string, userId: string, enabled: boolean) => {
    if (!canManage || !userId) return;
    try {
      await setAreaLeader({ areaId, userId, enabled });
      if (enabled) {
        setAreaLeaderSelect((prev) => ({ ...prev, [areaId]: '' }));
      }
      showToast(
        enabled ? 'Líder de subárea asignado.' : 'Liderazgo de subárea removido.',
        enabled ? 'success' : 'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo actualizar el liderazgo de la subárea.',
        'error'
      );
    }
  };

  const handleToggleAreaMember = async (areaId: string, userId: string, enabled: boolean) => {
    if ((!canManage && !manageableAreaSet.has(areaId)) || !userId) return;
    try {
      await setAreaMember({ areaId, userId, enabled });
      if (enabled) {
        setAreaCandidates((prev) => ({
          ...prev,
          [areaId]: (prev[areaId] ?? []).map((c) =>
            c.user_id === userId ? { ...c, is_area_member: true, is_ministry_member: true } : c
          ),
        }));
      }
      showToast(
        enabled ? 'Servidor incorporado a la subárea.' : 'Servidor removido de la subárea.',
        enabled ? 'success' : 'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo actualizar la membresía de la subárea.',
        'error'
      );
    }
  };

  const handleSearchAreaCandidates = async (areaId: string) => {
    if (!canManage && !manageableAreaSet.has(areaId)) return;
    setAreaCandidateLoading((prev) => ({ ...prev, [areaId]: true }));
    try {
      const results = await searchSupabaseAreaCandidates({
        areaId,
        search: areaMemberSearch[areaId] ?? '',
      });
      setAreaCandidates((prev) => ({ ...prev, [areaId]: results }));
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo buscar servidores disponibles.',
        'error'
      );
    } finally {
      setAreaCandidateLoading((prev) => ({ ...prev, [areaId]: false }));
    }
  };

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAreaName.trim() || !canManage) return;
    try {
      await createArea({
        ministryId: ministry.id,
        name: newAreaName.trim(),
        description: newAreaDescription.trim() || null,
        parentAreaId: newParentAreaId || null,
      });
      setNewAreaName('');
      setNewAreaDescription('');
      setNewParentAreaId('');
      showToast('Subárea agregada.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo crear la subárea.', 'error');
    }
  };

  const startEditingArea = (area: SupabaseMinistryAreaRow) => {
    setEditingArea(area);
    setEditAreaName(area.name);
    setEditAreaDescription(area.description ?? '');
    setEditAreaParentId(area.parent_area_id ?? '');
  };

  const handleSaveAreaEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingArea || !editAreaName.trim() || !canManage) return;
    try {
      await updateArea({
        areaId: editingArea.id,
        name: editAreaName.trim(),
        description: editAreaDescription.trim() || null,
        parentAreaId: editAreaParentId || null,
      });
      setEditingArea(null);
      showToast('Subárea actualizada.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo actualizar la subárea.',
        'error'
      );
    }
  };

  const handleToggleAreaStatus = async (area: SupabaseMinistryAreaRow) => {
    if (!canManage) return;
    const nextStatus = area.status === 'active' ? 'archived' : 'active';
    try {
      await updateArea({ areaId: area.id, status: nextStatus });
      showToast(
        nextStatus === 'archived' ? 'Subárea archivada.' : 'Subárea reactivada.',
        'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo cambiar el estado de la subárea.',
        'error'
      );
    }
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim() || !canManage) return;
    try {
      await createTeam({
        ministryId: ministry.id,
        name: newTeamName.trim(),
        description: newTeamDescription.trim() || null,
        areaId: newTeamAreaId || null,
      });
      setNewTeamName('');
      setNewTeamDescription('');
      setNewTeamAreaId('');
      showToast('Equipo creado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo crear el equipo.', 'error');
    }
  };

  const startEditingTeam = (team: SupabaseTeamRow) => {
    setEditingTeam(team);
    setEditTeamName(team.name);
    setEditTeamDescription(team.description ?? '');
    setEditTeamAreaId(team.area_id ?? '');
  };

  const handleSaveTeamEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTeam || !editTeamName.trim() || !canManage) return;
    try {
      await updateTeam({
        teamId: editingTeam.id,
        name: editTeamName.trim(),
        description: editTeamDescription.trim() || null,
        areaId: editTeamAreaId || null,
      });
      setEditingTeam(null);
      showToast('Equipo actualizado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo actualizar el equipo.', 'error');
    }
  };

  const handleToggleTeamStatus = async (team: SupabaseTeamRow) => {
    if (!canManage) return;
    const nextStatus = team.status === 'active' ? 'archived' : 'active';
    try {
      await updateTeam({ teamId: team.id, status: nextStatus });
      showToast(
        nextStatus === 'archived' ? 'Equipo archivado.' : 'Equipo reactivado.',
        'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo cambiar el estado del equipo.',
        'error'
      );
    }
  };

  const handleSetTeamLeader = async (teamId: string, userId: string, enabled: boolean) => {
    if (!canManage || !userId) return;
    try {
      await setTeamLeader({ teamId, userId, enabled });
      if (enabled) {
        setTeamLeaderSelect((prev) => ({ ...prev, [teamId]: '' }));
      }
      showToast(
        enabled ? 'Jefe de equipo asignado.' : 'Jefatura de equipo removida.',
        enabled ? 'success' : 'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo actualizar la jefatura del equipo.',
        'error'
      );
    }
  };

  const handleSetTeamMember = async (teamId: string, userId: string, enabled: boolean) => {
    if (!userId) return;
    try {
      await setTeamMember({ teamId, userId, enabled });
      if (enabled) {
        setTeamMemberSelect((prev) => ({ ...prev, [teamId]: '' }));
      }
      showToast(
        enabled ? 'Servidor incorporado al equipo.' : 'Servidor removido del equipo.',
        enabled ? 'success' : 'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo actualizar la membresía del equipo.',
        'error'
      );
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim() || !canManage) return;
    try {
      await createServiceRole({
        ministryId: ministry.id,
        name: newRoleName.trim(),
        description: newRoleDescription.trim() || null,
        areaId: newRoleAreaId || null,
      });
      setNewRoleName('');
      setNewRoleDescription('');
      setNewRoleAreaId('');
      showToast('Función creada correctamente.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo crear la función de servicio.',
        'error'
      );
    }
  };

  const startEditingRole = (role: SupabaseServiceRoleRow) => {
    setEditingRole(role);
    setEditRoleName(role.name);
    setEditRoleDescription(role.description ?? '');
    setEditRoleAreaId(role.area_id ?? '');
  };

  const handleSaveRoleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRole || !editRoleName.trim() || !canManage) return;
    try {
      await updateServiceRole({
        roleId: editingRole.id,
        name: editRoleName.trim(),
        description: editRoleDescription.trim() || null,
        areaId: editRoleAreaId || null,
      });
      setEditingRole(null);
      showToast('Función actualizada.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo actualizar la función.',
        'error'
      );
    }
  };

  const handleToggleRoleStatus = async (role: SupabaseServiceRoleRow) => {
    if (!canManage) return;
    const nextStatus = role.status === 'active' ? 'archived' : 'active';
    try {
      await updateServiceRole({ roleId: role.id, status: nextStatus });
      showToast(
        nextStatus === 'archived' ? 'Función archivada.' : 'Función reactivada.',
        'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo cambiar el estado de la función.',
        'error'
      );
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configName.trim() || !canManage) {
      showToast('El nombre del ministerio es obligatorio.', 'error');
      return;
    }
    try {
      await updateMinistry({
        ministryId: ministry.id,
        name: configName.trim(),
        description: configDesc.trim() || null,
        icon: configIcon,
        color: configColor,
      });
      showToast('Ministerio actualizado en Supabase.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo actualizar el ministerio.',
        'error'
      );
    }
  };

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'servidores', label: `Servidores (${activeMembers.length})` },
    { key: 'resumen', label: 'Resumen' },
    { key: 'subareas', label: `Subáreas (${activeAreas.length})` },
    { key: 'equipos', label: `Equipos (${activeTeams.length})` },
    { key: 'funciones', label: `Funciones (${activeRoles.length})` },
    { key: 'planificacion', label: 'Planificación' },
    { key: 'configuracion', label: 'Configuración' },
  ];

  return (
    <AppShell
      title={ministry.name}
      subtitle={`${activeMembers.length} servidores activos · ${activeRoles.length} funciones · Supabase`}
      headerActions={
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <button
            type="button"
            disabled={isFetching}
            onClick={() => void refetch()}
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
          <Link
            to="/ministerios"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Ministerios</span>
          </Link>
          {(canManage || canManageAnySubarea) && (!isSupabaseAuth || isSupabasePlanning) && (
            <button
              type="button"
              onClick={() => {
                const areaParam =
                  !canManage && manageableAreaIds.length > 0
                    ? `&areaId=${manageableAreaIds[0]}`
                    : '';
                navigate(`/planificacion?ministryId=${ministry.id}${areaParam}`);
              }}
              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
            >
              <CalendarCheck className="w-4 h-4" />
              <span>Planificar</span>
            </button>
          )}
        </div>
      }
      maxWidthClass="max-w-6xl"
    >
      <div className="flex flex-col gap-gutter-lg">
        {/* Cabecera ministerio + tabs */}
        <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <div
                className="w-11 h-11 rounded-lg flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: ministry.color || '#DC8541' }}
              >
                <MinistryIcon icon={ministry.icon || 'users'} className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-title text-title-lg truncate">{ministry.name}</h2>
                  {ministry.status === 'archived' && (
                    <span className="px-2 py-0.5 rounded-full bg-light-surface-subtle dark:bg-dark-surface text-label-sm font-label text-light-on-surface-muted">
                      Archivado
                    </span>
                  )}
                </div>
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  {ministry.description || 'Sin descripción registrada.'}
                </p>
              </div>
            </div>

            {!isCurrentUserMember && ministry.status === 'active' && (
              <div className="flex items-center gap-gutter-xs shrink-0">
                {myPendingJoinRequest ? (
                  <>
                    <span className="px-gutter-sm py-gutter-xs rounded-full bg-light-warning-container dark:bg-dark-warning-container text-light-on-warning-container dark:text-dark-on-warning-container font-label text-label-sm">
                      Solicitud pendiente
                    </span>
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => void handleCancelJoinRequest()}
                      className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Cancelar solicitud</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => void handleSubmitJoinRequest()}
                    className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    <span>Solicitar ingreso</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <nav
            aria-label="Secciones del ministerio"
            className="flex overflow-x-auto gap-gutter-md border-t border-light-outline dark:border-dark-outline pt-gutter-xs"
          >
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`py-gutter-sm font-label text-label-md whitespace-nowrap border-b-2 transition-colors ${
                  activeTab === tab.key
                    ? 'border-light-primary text-light-on-surface dark:text-dark-on-surface'
                    : 'border-transparent text-light-on-surface-muted dark:text-dark-on-surface-muted hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        {/* Tab: Resumen */}
        {activeTab === 'resumen' && (
          <div className="flex flex-col gap-gutter-md">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-md">
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md">
                <span className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Servidores activos
                </span>
                <p className="font-headline text-headline-lg tabular-nums mt-1">
                  {activeMembers.length}
                </p>
              </div>
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md">
                <span className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Subáreas / Equipos
                </span>
                <p className="font-headline text-headline-lg tabular-nums mt-1">
                  {activeAreas.length} / {activeTeams.length}
                </p>
              </div>
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md">
                <span className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Funciones activas
                </span>
                <p className="font-headline text-headline-lg tabular-nums mt-1">
                  {activeRoles.length}
                </p>
              </div>
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md">
                <span className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Solicitudes pendientes
                </span>
                <p className="font-headline text-headline-lg tabular-nums mt-1">
                  {pendingJoinRequests.length}
                </p>
              </div>
            </div>

            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Shield className="w-5 h-5 text-light-primary" />
                  <h3 className="font-title text-title-lg">Líderes del ministerio</h3>
                </div>
                <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Gestionado mediante RPC institucional
                </span>
              </div>

              {isAdmin && (
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <select
                    value={selectedLeaderCandidateId}
                    onChange={(e) => setSelectedLeaderCandidateId(e.target.value)}
                    className="flex-1 min-w-48 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                  >
                    <option value="">Designar usuario activo como líder...</option>
                    {nonLeaderCandidates.map((u) => (
                      <option key={u.userId} value={u.userId}>
                        {u.fullName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedLeaderCandidateId || isMutating}
                    onClick={() =>
                      void handleToggleMinistryLeader(selectedLeaderCandidateId, true)
                    }
                    className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-40"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Asignar líder</span>
                  </button>
                </div>
              )}

              {ministryLeaderPerms.length === 0 ? (
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Este ministerio aún no tiene líderes designados.
                </p>
              ) : (
                <div className="divide-y divide-light-outline dark:divide-dark-outline">
                  {ministryLeaderPerms.map((perm) => {
                    const user = getUserDisplay(perm.user_id);
                    return (
                      <div
                        key={perm.id}
                        className="py-gutter-sm flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-gutter-sm">
                          <UserAvatar fullName={user.fullName} avatarUrl={user.avatarUrl} />
                          <div>
                            <p className="font-title text-title-md">{user.fullName}</p>
                            <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                              Líder de ministerio
                            </p>
                          </div>
                        </div>
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={isMutating}
                            onClick={() => void handleToggleMinistryLeader(perm.user_id, false)}
                            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-sm hover:text-light-error disabled:opacity-50"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                            <span>Quitar liderazgo</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {activeAreas.length > 0 && (
              <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-title text-title-lg">Líderes por subárea</h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('subareas')}
                    className="font-label text-label-sm text-light-primary hover:underline"
                  >
                    Administrar subáreas
                  </button>
                </div>
                <div className="divide-y divide-light-outline dark:divide-dark-outline">
                  {activeAreas.map((area) => {
                    const leaders = areaLeaderPerms.filter((p) => p.area_id === area.id);
                    const memberCount = activeAreaMemberships.filter(
                      (am) => am.area_id === area.id
                    ).length;
                    return (
                      <div
                        key={area.id}
                        className="py-gutter-sm flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <p className="font-title text-title-md">{area.name}</p>
                          <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            {memberCount} servidor{memberCount === 1 ? '' : 'es'} en subárea
                          </p>
                        </div>
                        <div className="text-right">
                          {leaders.length === 0 ? (
                            <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                              Sin líder asignado
                            </span>
                          ) : (
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {leaders.map((lp) => {
                                const lu = getUserDisplay(lp.user_id);
                                return (
                                  <span
                                    key={lp.id}
                                    className="px-2 py-0.5 rounded bg-light-primary-container/50 dark:bg-dark-primary-container/50 text-light-on-primary-container dark:text-dark-on-primary-container text-label-sm font-label"
                                  >
                                    {lu.fullName}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {/* Tab: Servidores */}
        {activeTab === 'servidores' && (
          <div className="flex flex-col gap-gutter-md">
            {canManage && pendingJoinRequests.length > 0 && (
              <section className="rounded-xl border border-light-primary bg-light-primary-container/20 dark:bg-dark-primary-container/20 p-gutter-md flex flex-col gap-gutter-sm">
                <h3 className="font-title text-title-md">
                  Solicitudes de ingreso pendientes ({pendingJoinRequests.length})
                </h3>
                {pendingJoinRequests.map((jr) => {
                  const requester = getUserDisplay(jr.user_id);
                  return (
                    <div
                      key={jr.id}
                      className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-sm"
                    >
                      <div className="flex items-center gap-gutter-sm">
                        <UserAvatar
                          fullName={requester.fullName}
                          avatarUrl={requester.avatarUrl}
                        />
                        <div>
                          <p className="font-title text-title-md">{requester.fullName}</p>
                          <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            Solicitud de incorporación al ministerio
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-gutter-xs">
                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() => void handleResolveJoin(jr.id, false)}
                          className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-sm disabled:opacity-50"
                        >
                          Rechazar
                        </button>
                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() => void handleResolveJoin(jr.id, true)}
                          className="px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary text-label-sm disabled:opacity-50"
                        >
                          Aprobar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </section>
            )}

            {canManage && (
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-wrap items-center gap-gutter-sm">
                <UserPlus className="w-4 h-4 text-light-primary shrink-0" />
                <select
                  value={selectedCandidateId}
                  onChange={(e) => setSelectedCandidateId(e.target.value)}
                  className="flex-1 min-w-48 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  <option value="">
                    {nonMemberCandidates.length === 0
                      ? 'Todos los usuarios activos ya pertenecen al ministerio'
                      : 'Incorporar usuario activo validado...'}
                  </option>
                  {nonMemberCandidates.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!selectedCandidateId || isMutating}
                  onClick={() => void handleAddMember()}
                  className="px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-40"
                >
                  Incorporar
                </button>
              </div>
            )}

            {activeMembers.length === 0 ? (
              <EmptyState
                title="Este ministerio aún no tiene servidores activos"
                description={
                  canManage
                    ? 'Incorpora servidores validados de la organización usando el selector superior.'
                    : 'Solicita tu ingreso o espera a que un líder te incorpore al equipo.'
                }
              />
            ) : (
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-light-surface-subtle dark:bg-dark-surface border-b border-light-outline dark:border-dark-outline">
                    <tr>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                        Servidor
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                        Funciones habilitadas
                      </th>
                      {canManage && (
                        <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted text-right">
                          Membresía
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                    {activeMembers.map((member) => {
                      const user = getUserDisplay(member.user_id);
                      const isMinLeader = ministryLeaderIds.has(member.user_id);
                      const memberTeamNames = teamMemberships
                        .filter(
                          (tm) =>
                            tm.ministry_id === ministry.id &&
                            tm.user_id === member.user_id &&
                            tm.status === 'active'
                        )
                        .map((tm) => ministryTeams.find((t) => t.id === tm.team_id)?.name)
                        .filter(Boolean);

                      return (
                        <tr key={member.user_id}>
                          <td className="px-gutter-md py-gutter-sm align-top">
                            <div className="flex items-start gap-gutter-sm">
                              <UserAvatar fullName={user.fullName} avatarUrl={user.avatarUrl} />
                              <div>
                                <span className="font-title text-title-md block">
                                  {user.fullName}
                                </span>
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {isMinLeader && (
                                    <span className="inline-block px-gutter-xs py-0.5 rounded-full bg-light-success-container dark:bg-dark-success-container text-light-on-success-container dark:text-dark-on-success-container text-label-sm">
                                      Líder
                                    </span>
                                  )}
                                  {memberTeamNames.map((tName) => (
                                    <span
                                      key={tName}
                                      className="inline-block px-gutter-xs py-0.5 rounded-full bg-light-surface-subtle dark:bg-dark-surface text-light-on-surface-muted dark:text-dark-on-surface-muted text-label-sm"
                                    >
                                      {tName}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-gutter-md py-gutter-sm">
                            {activeRoles.length === 0 ? (
                              <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                                Sin funciones creadas en este ministerio
                              </span>
                            ) : (
                              <div className="flex flex-wrap gap-gutter-xs">
                                {activeRoles.map((r) => {
                                  const enabled = userServiceRoles.some(
                                    (u) =>
                                      u.user_id === member.user_id &&
                                      u.ministry_id === ministry.id &&
                                      u.service_role_id === r.id &&
                                      u.status === 'active'
                                  );
                                  const canToggleRole =
                                    canManage || Boolean(r.area_id && manageableAreaSet.has(r.area_id));
                                  return (
                                    <button
                                      key={r.id}
                                      type="button"
                                      disabled={!canToggleRole || isMutating}
                                      onClick={() =>
                                        void handleToggleUserRole(member.user_id, r.id, enabled)
                                      }
                                      className={`inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded border text-label-sm transition-colors ${
                                        enabled
                                          ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                                          : 'border-light-outline dark:border-dark-outline text-light-on-surface-muted dark:text-dark-on-surface-muted opacity-75'
                                      } ${canToggleRole ? 'cursor-pointer hover:opacity-100' : 'cursor-default'}`}
                                    >
                                      {enabled && <Check className="w-3 h-3" />}
                                      <span>{r.name}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                          {canManage && (
                            <td className="px-gutter-md py-gutter-sm text-right align-top">
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() =>
                                  setArchiveMemberTarget({
                                    userId: member.user_id,
                                    fullName: user.fullName,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-sm text-light-on-surface-muted hover:text-light-error disabled:opacity-50"
                              >
                                <Archive className="w-3.5 h-3.5" />
                                <span>Archivar</span>
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {canManage && archivedMembers.length > 0 && (
              <div className="flex flex-col gap-gutter-sm">
                <label className="inline-flex items-center gap-2 font-label text-label-md cursor-pointer self-start">
                  <input
                    type="checkbox"
                    checked={showArchivedMembers}
                    onChange={(e) => setShowArchivedMembers(e.target.checked)}
                    className="rounded text-light-primary"
                  />
                  <span>Mostrar servidores archivados ({archivedMembers.length})</span>
                </label>

                {showArchivedMembers && (
                  <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md divide-y divide-light-outline dark:divide-dark-outline">
                    {archivedMembers.map((mm) => {
                      const user = getUserDisplay(mm.user_id);
                      return (
                        <div
                          key={mm.user_id}
                          className="py-gutter-xs flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-gutter-sm">
                            <UserAvatar fullName={user.fullName} avatarUrl={user.avatarUrl} />
                            <span className="font-title text-title-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                              {user.fullName}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={isMutating}
                            onClick={() => void handleReactivateMember(mm.user_id)}
                            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reactivar</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tab: Subáreas */}
        {activeTab === 'subareas' && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-title text-title-lg">Subáreas (opcionales y jerárquicas)</h3>
              {archivedAreasCount > 0 && (
                <label className="inline-flex items-center gap-2 font-label text-label-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showArchivedAreas}
                    onChange={(e) => setShowArchivedAreas(e.target.checked)}
                    className="rounded text-light-primary"
                  />
                  <span>Mostrar archivadas ({archivedAreasCount})</span>
                </label>
              )}
            </div>

            {canManage && (
              <form
                onSubmit={(e) => void handleCreateArea(e)}
                className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-sm p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface/40"
              >
                <input
                  type="text"
                  required
                  value={newAreaName}
                  onChange={(e) => setNewAreaName(e.target.value)}
                  placeholder="Nombre de subárea..."
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                />
                <input
                  type="text"
                  value={newAreaDescription}
                  onChange={(e) => setNewAreaDescription(e.target.value)}
                  placeholder="Descripción (opcional)"
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                />
                <select
                  value={newParentAreaId}
                  onChange={(e) => setNewParentAreaId(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  <option value="">Nivel raíz</option>
                  {activeAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      Dentro de: {a.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={isMutating}
                  className="inline-flex items-center justify-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>Agregar subárea</span>
                </button>
              </form>
            )}

            {areaTree.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Este ministerio funciona sin subáreas activas.
              </p>
            ) : (
              <div className="divide-y divide-light-outline dark:divide-dark-outline">
                {areaTree.map((node) => {
                  const a = node.area;
                  const indentClass =
                    TREE_INDENT_CLASSES[Math.min(node.depth, TREE_INDENT_CLASSES.length - 1)];
                  const isEditing = editingArea?.id === a.id;
                  const thisAreaLeaders = areaLeaderPerms.filter((p) => p.area_id === a.id);
                  const thisAreaLeaderIds = new Set(thisAreaLeaders.map((p) => p.user_id));
                  const thisAreaMembers = activeAreaMemberships
                    .filter((am) => am.area_id === a.id)
                    .sort((m1, m2) =>
                      getUserDisplay(m1.user_id).fullName.localeCompare(
                        getUserDisplay(m2.user_id).fullName,
                        'es'
                      )
                    );
                  const thisAreaMemberIds = new Set(thisAreaMembers.map((am) => am.user_id));
                  const canManageThisArea = canManage || manageableAreaSet.has(a.id);
                  const leaderCandidates = activeMembers.filter(
                    (mm) => !thisAreaLeaderIds.has(mm.user_id)
                  );
                  const searchResults = (areaCandidates[a.id] ?? []).filter(
                    (c) => !thisAreaMemberIds.has(c.user_id) && !c.is_area_member
                  );

                  return (
                    <div key={a.id} className={`py-gutter-md ${indentClass}`}>
                      {isEditing ? (
                        <form
                          onSubmit={(e) => void handleSaveAreaEdit(e)}
                          className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-xs p-gutter-sm rounded-lg border border-light-primary bg-light-primary-container/15 dark:bg-dark-primary-container/15"
                        >
                          <input
                            type="text"
                            required
                            value={editAreaName}
                            onChange={(e) => setEditAreaName(e.target.value)}
                            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                          />
                          <input
                            type="text"
                            value={editAreaDescription}
                            onChange={(e) => setEditAreaDescription(e.target.value)}
                            placeholder="Descripción"
                            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                          />
                          <select
                            value={editAreaParentId}
                            onChange={(e) => setEditAreaParentId(e.target.value)}
                            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                          >
                            <option value="">Nivel raíz</option>
                            {activeAreas
                              .filter(
                                (cand) =>
                                  cand.id !== a.id && !editingAreaDescendants.has(cand.id)
                              )
                              .map((cand) => (
                                <option key={cand.id} value={cand.id}>
                                  Dentro de: {cand.name}
                                </option>
                              ))}
                          </select>
                          <div className="flex items-center justify-end gap-gutter-xs">
                            <button
                              type="button"
                              onClick={() => setEditingArea(null)}
                              className="px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-sm"
                            >
                              Cancelar
                            </button>
                            <button
                              type="submit"
                              disabled={isMutating}
                              className="px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary text-label-sm"
                            >
                              Guardar
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex flex-col gap-gutter-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-title text-title-md">{a.name}</span>
                                {node.parentName && (
                                  <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                                    Subárea de {node.parentName}
                                  </span>
                                )}
                                {a.status === 'archived' && (
                                  <span className="px-2 py-0.5 rounded-full bg-light-surface-subtle dark:bg-dark-surface text-label-sm text-light-on-surface-muted">
                                    Archivada
                                  </span>
                                )}
                              </div>
                              {a.description && (
                                <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                                  {a.description}
                                </p>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-gutter-xs">
                              {canManageThisArea && a.status === 'active' && (!isSupabaseAuth || isSupabasePlanning) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigate(`/planificacion?ministryId=${ministry.id}&areaId=${a.id}`)
                                  }
                                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary text-label-sm"
                                >
                                  <CalendarCheck className="w-3.5 h-3.5" />
                                  <span>Planificar</span>
                                </button>
                              )}
                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEditingArea(a)}
                                    className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-sm"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                    <span>Editar</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isMutating}
                                    onClick={() => void handleToggleAreaStatus(a)}
                                    className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-sm"
                                  >
                                    {a.status === 'active' ? (
                                      <>
                                        <Archive className="w-3.5 h-3.5" />
                                        <span>Archivar</span>
                                      </>
                                    ) : (
                                      <>
                                        <RotateCcw className="w-3.5 h-3.5" />
                                        <span>Reactivar</span>
                                      </>
                                    )}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Líderes de la subárea */}
                          <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/40 dark:bg-dark-surface/40 p-gutter-sm flex flex-col gap-gutter-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted inline-flex items-center gap-1">
                                <Shield className="w-3.5 h-3.5 text-light-primary" />
                                Líderes de subárea ({thisAreaLeaders.length})
                              </span>
                            </div>
                            {thisAreaLeaders.length === 0 ? (
                              <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                                Sin líder asignado
                              </p>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {thisAreaLeaders.map((lp) => {
                                  const lu = getUserDisplay(lp.user_id);
                                  return (
                                    <span
                                      key={lp.id}
                                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-light-primary-container/50 dark:bg-dark-primary-container/50 text-light-on-primary-container dark:text-dark-on-primary-container text-label-sm font-label"
                                    >
                                      <span>{lu.fullName}</span>
                                      {canManage && (
                                        <button
                                          type="button"
                                          disabled={isMutating}
                                          onClick={() =>
                                            void handleToggleAreaLeader(a.id, lp.user_id, false)
                                          }
                                          title="Quitar líder de subárea"
                                          className="hover:text-light-error"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      )}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                            {canManage && a.status === 'active' && (
                              <div className="flex flex-wrap items-center gap-gutter-xs pt-1">
                                <select
                                  value={areaLeaderSelect[a.id] ?? ''}
                                  onChange={(e) =>
                                    setAreaLeaderSelect((prev) => ({
                                      ...prev,
                                      [a.id]: e.target.value,
                                    }))
                                  }
                                  className="flex-1 min-w-44 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-label-sm"
                                >
                                  <option value="">Asignar líder de subárea...</option>
                                  {leaderCandidates.map((mm) => (
                                    <option key={mm.user_id} value={mm.user_id}>
                                      {getUserDisplay(mm.user_id).fullName}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={!areaLeaderSelect[a.id] || isMutating}
                                  onClick={() =>
                                    void handleToggleAreaLeader(
                                      a.id,
                                      areaLeaderSelect[a.id],
                                      true
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary text-label-sm disabled:opacity-40"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Asignar</span>
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Servidores de la subárea */}
                          {canManageThisArea && a.status === 'active' && (
                            <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface p-gutter-sm flex flex-col gap-gutter-xs">
                              <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                                Servidores asignados a {a.name} ({thisAreaMembers.length})
                              </span>
                              {thisAreaMembers.length === 0 ? (
                                <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                                  No hay servidores registrados aún en esta subárea.
                                </p>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {thisAreaMembers.map((am) => {
                                    const mu = getUserDisplay(am.user_id);
                                    return (
                                      <span
                                        key={am.user_id}
                                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface-elevated text-label-sm"
                                      >
                                        <span>{mu.fullName}</span>
                                        <button
                                          type="button"
                                          disabled={isMutating}
                                          onClick={() =>
                                            void handleToggleAreaMember(a.id, am.user_id, false)
                                          }
                                          title="Retirar de la subárea"
                                          className="text-light-on-surface-muted hover:text-light-error"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                              <div className="flex flex-wrap items-center gap-gutter-xs pt-1">
                                <input
                                  type="text"
                                  value={areaMemberSearch[a.id] ?? ''}
                                  onChange={(e) =>
                                    setAreaMemberSearch((prev) => ({
                                      ...prev,
                                      [a.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Buscar servidor activo para sumar a la subárea..."
                                  className="flex-1 min-w-48 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-label-sm"
                                />
                                <button
                                  type="button"
                                  disabled={areaCandidateLoading[a.id] || isMutating}
                                  onClick={() => void handleSearchAreaCandidates(a.id)}
                                  className="px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-sm disabled:opacity-50"
                                >
                                  {areaCandidateLoading[a.id] ? 'Buscando...' : 'Buscar'}
                                </button>
                              </div>
                              {searchResults.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                  {searchResults.map((cand) => (
                                    <button
                                      key={cand.user_id}
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() =>
                                        void handleToggleAreaMember(a.id, cand.user_id, true)
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-light-primary text-light-primary hover:bg-light-primary-container/25 text-label-sm disabled:opacity-40"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>{cand.full_name}</span>
                                      {!cand.is_ministry_member && (
                                        <span className="text-light-on-surface-muted">(se sumará al ministerio)</span>
                                      )}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Tab: Equipos */}
        {activeTab === 'equipos' && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-title text-title-lg">Equipos (opcionales)</h3>
              {archivedTeamsCount > 0 && (
                <label className="inline-flex items-center gap-2 font-label text-label-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showArchivedTeams}
                    onChange={(e) => setShowArchivedTeams(e.target.checked)}
                    className="rounded text-light-primary"
                  />
                  <span>Mostrar archivados ({archivedTeamsCount})</span>
                </label>
              )}
            </div>

            {canManage && (
              <form
                onSubmit={(e) => void handleCreateTeam(e)}
                className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-sm p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface/40"
              >
                <input
                  type="text"
                  required
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                  placeholder="Nombre del equipo..."
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                />
                <input
                  type="text"
                  value={newTeamDescription}
                  onChange={(e) => setNewTeamDescription(e.target.value)}
                  placeholder="Descripción (opcional)"
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                />
                <select
                  value={newTeamAreaId}
                  onChange={(e) => setNewTeamAreaId(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  <option value="">Sin subárea asociada</option>
                  {activeAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      Subárea: {a.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={isMutating}
                  className="inline-flex items-center justify-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>Crear equipo</span>
                </button>
              </form>
            )}

            {visibleTeams.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Este ministerio no utiliza sub-equipos activos.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
                {visibleTeams.map((t) => {
                  const linkedArea = t.area_id
                    ? ministryAreas.find((a) => a.id === t.area_id)
                    : null;
                  const leadersForTeam = teamLeaderPerms.filter((p) => p.team_id === t.id);
                  const leaderIdSet = new Set(leadersForTeam.map((p) => p.user_id));
                  const activeTeamMembers = teamMemberships.filter(
                    (tm) => tm.team_id === t.id && tm.status === 'active'
                  );
                  const teamMemberIdSet = new Set(activeTeamMembers.map((tm) => tm.user_id));
                  const canEditTeamMembers =
                    canManage || canManageTeam(currentUser, currentPermissions, ministry.id, t.id);
                  const availableTeamMemberCandidates = activeMembers.filter(
                    (mm) => !teamMemberIdSet.has(mm.user_id)
                  );
                  const availableTeamLeaderCandidates = activeUsers.filter(
                    (u) => !leaderIdSet.has(u.userId)
                  );
                  const isEditingThisTeam = editingTeam?.id === t.id;

                  return (
                    <div
                      key={t.id}
                      className="p-gutter-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface flex flex-col gap-gutter-sm"
                    >
                      {isEditingThisTeam ? (
                        <form
                          onSubmit={(e) => void handleSaveTeamEdit(e)}
                          className="flex flex-col gap-gutter-xs p-gutter-sm rounded-lg border border-light-primary bg-light-primary-container/15 dark:bg-dark-primary-container/15"
                        >
                          <input
                            type="text"
                            required
                            value={editTeamName}
                            onChange={(e) => setEditTeamName(e.target.value)}
                            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                          />
                          <input
                            type="text"
                            value={editTeamDescription}
                            onChange={(e) => setEditTeamDescription(e.target.value)}
                            placeholder="Descripción"
                            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                          />
                          <select
                            value={editTeamAreaId}
                            onChange={(e) => setEditTeamAreaId(e.target.value)}
                            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                          >
                            <option value="">Sin subárea</option>
                            {activeAreas.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                          <div className="flex justify-end gap-gutter-xs">
                            <button
                              type="button"
                              onClick={() => setEditingTeam(null)}
                              className="px-gutter-sm py-1 rounded border border-light-outline-strong text-label-sm"
                            >
                              Cancelar
                            </button>
                            <button
                              type="submit"
                              disabled={isMutating}
                              className="px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary text-label-sm"
                            >
                              Guardar
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-title text-title-md">{t.name}</p>
                              {linkedArea && (
                                <span className="px-2 py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface-elevated text-label-sm text-light-on-surface-muted">
                                  {linkedArea.name}
                                </span>
                              )}
                              {t.status === 'archived' && (
                                <span className="px-2 py-0.5 rounded-full bg-light-surface-subtle text-label-sm text-light-on-surface-muted">
                                  Archivado
                                </span>
                              )}
                            </div>
                            {t.description && (
                              <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted mt-0.5">
                                {t.description}
                              </p>
                            )}
                          </div>
                          {canManage && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => startEditingTeam(t)}
                                aria-label={`Editar equipo ${t.name}`}
                                className="p-1.5 rounded border border-light-outline-strong dark:border-dark-outline-strong text-light-on-surface-muted hover:text-light-on-surface"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => void handleToggleTeamStatus(t)}
                                aria-label={
                                  t.status === 'active'
                                    ? `Archivar ${t.name}`
                                    : `Reactivar ${t.name}`
                                }
                                className="p-1.5 rounded border border-light-outline-strong dark:border-dark-outline-strong text-light-on-surface-muted hover:text-light-on-surface"
                              >
                                {t.status === 'active' ? (
                                  <Archive className="w-3.5 h-3.5" />
                                ) : (
                                  <RotateCcw className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Jefes de equipo */}
                      <div className="border-t border-light-outline dark:border-dark-outline pt-gutter-xs flex flex-col gap-1.5">
                        <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                          Jefe(s) de equipo
                        </span>
                        {leadersForTeam.length === 0 ? (
                          <span className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            Sin asignar
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {leadersForTeam.map((lp) => {
                              const leader = getUserDisplay(lp.user_id);
                              return (
                                <span
                                  key={lp.id}
                                  className="inline-flex items-center gap-1.5 px-gutter-sm py-0.5 rounded-full bg-light-primary-container/50 dark:bg-dark-primary-container/50 text-light-on-primary-container dark:text-dark-on-primary-container text-label-sm"
                                >
                                  <span>{leader.fullName}</span>
                                  {canManage && (
                                    <button
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() =>
                                        void handleSetTeamLeader(t.id, lp.user_id, false)
                                      }
                                      aria-label={`Quitar jefatura de ${leader.fullName}`}
                                      className="hover:text-light-error"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        )}
                        {canManage && availableTeamLeaderCandidates.length > 0 && (
                          <div className="flex gap-gutter-xs mt-1">
                            <select
                              value={teamLeaderSelect[t.id] ?? ''}
                              onChange={(e) =>
                                setTeamLeaderSelect((prev) => ({
                                  ...prev,
                                  [t.id]: e.target.value,
                                }))
                              }
                              className="flex-1 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated px-2 py-1 text-label-md"
                            >
                              <option value="">Asignar jefe de equipo...</option>
                              {availableTeamLeaderCandidates.map((u) => (
                                <option key={u.userId} value={u.userId}>
                                  {u.fullName}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!teamLeaderSelect[t.id] || isMutating}
                              onClick={() =>
                                void handleSetTeamLeader(t.id, teamLeaderSelect[t.id] ?? '', true)
                              }
                              className="px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm disabled:opacity-40"
                            >
                              Asignar
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Miembros del equipo */}
                      <div className="border-t border-light-outline dark:border-dark-outline pt-gutter-xs flex flex-col gap-1.5">
                        <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                          Integrantes del equipo ({activeTeamMembers.length})
                        </span>
                        {activeTeamMembers.length === 0 ? (
                          <span className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            Aún no hay servidores asignados a este equipo.
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {activeTeamMembers.map((tm) => {
                              const memberUser = getUserDisplay(tm.user_id);
                              return (
                                <span
                                  key={tm.user_id}
                                  className="inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded-full bg-light-surface-subtle dark:bg-dark-surface-elevated border border-light-outline dark:border-dark-outline text-label-sm"
                                >
                                  <span>{memberUser.fullName}</span>
                                  {canEditTeamMembers && (
                                    <button
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() =>
                                        void handleSetTeamMember(t.id, tm.user_id, false)
                                      }
                                      aria-label={`Quitar a ${memberUser.fullName} del equipo`}
                                      className="text-light-on-surface-muted hover:text-light-error"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {canEditTeamMembers && availableTeamMemberCandidates.length > 0 && (
                          <div className="flex gap-gutter-xs mt-1">
                            <select
                              value={teamMemberSelect[t.id] ?? ''}
                              onChange={(e) =>
                                setTeamMemberSelect((prev) => ({
                                  ...prev,
                                  [t.id]: e.target.value,
                                }))
                              }
                              className="flex-1 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated px-2 py-1 text-label-md"
                            >
                              <option value="">Agregar servidor del ministerio...</option>
                              {availableTeamMemberCandidates.map((mm) => {
                                const memberUser = getUserDisplay(mm.user_id);
                                return (
                                  <option key={mm.user_id} value={mm.user_id}>
                                    {memberUser.fullName}
                                  </option>
                                );
                              })}
                            </select>
                            <button
                              type="button"
                              disabled={!teamMemberSelect[t.id] || isMutating}
                              onClick={() =>
                                void handleSetTeamMember(t.id, teamMemberSelect[t.id] ?? '', true)
                              }
                              className="px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary font-label text-label-sm disabled:opacity-40"
                            >
                              Agregar
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Tab: Funciones */}
        {activeTab === 'funciones' && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-title text-title-lg">Funciones personalizadas de servicio</h3>
              {archivedRolesCount > 0 && (
                <label className="inline-flex items-center gap-2 font-label text-label-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showArchivedRoles}
                    onChange={(e) => setShowArchivedRoles(e.target.checked)}
                    className="rounded text-light-primary"
                  />
                  <span>Mostrar archivadas ({archivedRolesCount})</span>
                </label>
              )}
            </div>

            {canManage && (
              <form
                onSubmit={(e) => void handleCreateRole(e)}
                className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-sm p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface/40"
              >
                <input
                  type="text"
                  required
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder="Nombre de la función..."
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                />
                <input
                  type="text"
                  value={newRoleDescription}
                  onChange={(e) => setNewRoleDescription(e.target.value)}
                  placeholder="Descripción (opcional)"
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                />
                <select
                  value={newRoleAreaId}
                  onChange={(e) => setNewRoleAreaId(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  <option value="">Sin subárea asociada</option>
                  {activeAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      Subárea: {a.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={isMutating}
                  className="inline-flex items-center justify-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>Nueva función</span>
                </button>
              </form>
            )}

            {visibleRoles.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Aún no hay funciones de servicio configuradas en este ministerio.
              </p>
            ) : (
              <div className="divide-y divide-light-outline dark:divide-dark-outline">
                {visibleRoles.map((r) => {
                  const linkedArea = r.area_id
                    ? ministryAreas.find((a) => a.id === r.area_id)
                    : null;
                  const isEditingThisRole = editingRole?.id === r.id;

                  return (
                    <div key={r.id} className="py-gutter-sm">
                      {isEditingThisRole ? (
                        <form
                          onSubmit={(e) => void handleSaveRoleEdit(e)}
                          className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-xs p-gutter-sm rounded-lg border border-light-primary bg-light-primary-container/15 dark:bg-dark-primary-container/15"
                        >
                          <input
                            type="text"
                            required
                            value={editRoleName}
                            onChange={(e) => setEditRoleName(e.target.value)}
                            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                          />
                          <input
                            type="text"
                            value={editRoleDescription}
                            onChange={(e) => setEditRoleDescription(e.target.value)}
                            placeholder="Descripción"
                            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                          />
                          <select
                            value={editRoleAreaId}
                            onChange={(e) => setEditRoleAreaId(e.target.value)}
                            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                          >
                            <option value="">Sin subárea</option>
                            {activeAreas.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center justify-end gap-gutter-xs">
                            <button
                              type="button"
                              onClick={() => setEditingRole(null)}
                              className="px-gutter-sm py-1 rounded border border-light-outline-strong text-label-sm"
                            >
                              Cancelar
                            </button>
                            <button
                              type="submit"
                              disabled={isMutating}
                              className="px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary text-label-sm"
                            >
                              Guardar
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-title text-title-md">{r.name}</span>
                              {linkedArea && (
                                <span className="px-2 py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface text-label-sm text-light-on-surface-muted">
                                  {linkedArea.name}
                                </span>
                              )}
                              {r.status === 'archived' && (
                                <span className="px-2 py-0.5 rounded-full bg-light-surface-subtle dark:bg-dark-surface text-label-sm text-light-on-surface-muted">
                                  Archivada
                                </span>
                              )}
                            </div>
                            {r.description && (
                              <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                                {r.description}
                              </p>
                            )}
                          </div>
                          {canManage && (
                            <div className="flex items-center gap-gutter-xs">
                              <button
                                type="button"
                                onClick={() => startEditingRole(r)}
                                className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-sm"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Editar</span>
                              </button>
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => void handleToggleRoleStatus(r)}
                                className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-sm"
                              >
                                {r.status === 'active' ? (
                                  <>
                                    <Archive className="w-3.5 h-3.5" />
                                    <span>Archivar</span>
                                  </>
                                ) : (
                                  <>
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Reactivar</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Tab: Planificación */}
        {activeTab === 'planificacion' && (
          isSupabasePlanning ? (
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-title text-title-lg">Reuniones y planificación de {ministry.name}</h3>
                  <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    Reuniones programadas en las que participa este ministerio.
                  </p>
                </div>
                {canManage && (
                  <Link
                    to={`/planificacion?ministryId=${ministry.id}`}
                    className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
                  >
                    <CalendarCheck className="w-4 h-4" />
                    <span>Abrir matriz de turnos</span>
                  </Link>
                )}
              </div>

              {sbEventsLoading ? (
                <p className="text-body-md text-light-on-surface-muted">
                  Consultando reuniones del ministerio en Supabase...
                </p>
              ) : (() => {
                const participatingIds = new Set(
                  sbEventMinistries
                    .filter((em) => em.ministry_id === ministry.id && em.status === 'active')
                    .map((em) => em.event_id)
                );
                const today = getTodayLocalSantiago();
                const upcoming = sbEvents
                  .map((ev) => ({ raw: ev, local: formatSupabaseEventLocalTimes(ev) }))
                  .filter(
                    ({ raw, local }) =>
                      raw.status === 'scheduled' &&
                      participatingIds.has(raw.id) &&
                      local.dateLocal >= today
                  );

                if (upcoming.length === 0) {
                  return (
                    <EmptyState
                      title="Sin reuniones próximas asignadas a este ministerio"
                      description="Cuando un administrador programe reuniones convocando a este ministerio, aparecerán aquí para planificar sus turnos."
                    />
                  );
                }

                return (
                  <div className="divide-y divide-light-outline dark:divide-dark-outline">
                    {upcoming.map(({ raw, local }) => {
                      const isPub = sbPublishedRevisions.some(
                        (r) => r.event_id === raw.id && r.ministry_id === ministry.id
                      );
                      return (
                        <div
                          key={raw.id}
                          className="py-gutter-sm flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <p className="font-title text-title-md">{raw.name}</p>
                            <p className="text-label-md text-light-on-surface-muted tabular-nums">
                              {formatDateShortEs(local.dateLocal)} · {local.startTimeLocal}–
                              {local.endTimeLocal}
                              {raw.location ? ` · ${raw.location}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full font-label text-label-sm ${
                                isPub
                                  ? 'bg-light-success-container text-light-on-success-container'
                                  : 'bg-light-surface-subtle text-light-on-surface-muted'
                              }`}
                            >
                              {isPub ? 'Publicada' : 'Por revisar'}
                            </span>
                            {canManage ? (
                              <Link
                                to={`/planificacion/${raw.id}?ministryId=${ministry.id}`}
                                className="px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm hover:border-light-primary"
                              >
                                Planificar
                              </Link>
                            ) : (
                              <Link
                                to={`/eventos/${raw.id}`}
                                className="px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm hover:border-light-primary"
                              >
                                Ver evento
                              </Link>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </section>
          ) : (
            <ModuleNotEnabledNotice
              title="Planificación aún no conectada a Supabase"
              description="La programación de reuniones y asignación de turnos de este ministerio se habilitará en una próxima etapa. En sesiones reales no se muestran reuniones ni equipos ficticios."
            />
          )
        )}

        {/* Tab: Configuración */}
        {activeTab === 'configuracion' && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <h3 className="font-title text-title-lg">Configuración del ministerio</h3>

            {canManage ? (
              <form
                onSubmit={(e) => void handleSaveConfig(e)}
                className="flex flex-col gap-gutter-md"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Nombre del ministerio</span>
                    <input
                      type="text"
                      required
                      value={configName}
                      onChange={(e) => setConfigName(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                    />
                  </label>
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Descripción</span>
                    <input
                      type="text"
                      value={configDesc}
                      onChange={(e) => setConfigDesc(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                    />
                  </label>
                </div>

                <div>
                  <span className="font-label text-label-md block mb-2">Ícono</span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
                    {ICON_OPTIONS.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setConfigIcon(opt.key)}
                        className={`p-gutter-sm rounded-lg border flex items-center gap-2 font-label text-label-md ${
                          configIcon === opt.key
                            ? 'border-2 border-light-primary bg-light-primary-container/30 dark:bg-dark-primary-container/30'
                            : 'border-light-outline dark:border-dark-outline'
                        }`}
                      >
                        <MinistryIcon icon={opt.key} className="w-4 h-4" />
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="font-label text-label-md block mb-2">Color identificativo</span>
                  <div className="flex flex-wrap gap-gutter-sm">
                    {COLOR_OPTIONS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setConfigColor(c)}
                        aria-label={`Color ${c}`}
                        className={`w-9 h-9 rounded-lg border-2 ${
                          configColor === c
                            ? 'border-negro-institucional dark:border-white scale-105'
                            : 'border-transparent'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isMutating}
                    className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    <span>Guardar cambios</span>
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Estado: <strong>{ministry.status === 'active' ? 'Activo' : 'Archivado'}</strong> ·
                Color: <strong>{ministry.color}</strong>
              </p>
            )}

            <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface/50 p-gutter-md text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              El archivado de ministerios está deshabilitado en esta etapa para resguardar la
              integridad estructural.
              {isAdmin && (
                <span>
                  {' '}
                  Puedes revisar todas las asignaciones organizacionales en{' '}
                  <Link to="/admin/permisos" className="text-light-primary underline">
                    Permisos en Supabase
                  </Link>
                  .
                </span>
              )}
            </div>
          </section>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(archiveMemberTarget)}
        title="Archivar membresía del servidor"
        description={`Se archivará la participación de ${
          archiveMemberTarget?.fullName ?? 'este servidor'
        } en ${ministry.name}. Podrás reactivarlo cuando lo necesites.`}
        confirmLabel="Archivar servidor"
        destructive
        onCancel={() => setArchiveMemberTarget(null)}
        onConfirm={() => void handleConfirmArchiveMember()}
      />
    </AppShell>
  );
};

const DemoMinistryDetailView: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { db, currentUser, currentPermissions, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const initialTab: TabKey = useMemo(
    () => getTabFromPathname(location.pathname),
    [location.pathname]
  );

  const [activeTab, setActiveTab] = useState<TabKey>(initialTab);
  const [selectedCandidateId, setSelectedCandidateId] = useState('');
  const [newAreaName, setNewAreaName] = useState('');
  const [newParentAreaId, setNewParentAreaId] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamLeaderId, setNewTeamLeaderId] = useState('');
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleArrival, setNewRoleArrival] = useState(60);

  if (!db || !currentUser) return null;

  const ministry = db.ministries.find((m) => m.id === id);
  if (!ministry) {
    return (
      <AppShell title="Ministerio no encontrado">
        <EmptyState
          title="Ministerio no encontrado"
          description="El ministerio solicitado no existe o fue removido."
          action={
            <Link
              to="/ministerios"
              className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
            >
              Volver a ministerios
            </Link>
          }
        />
      </AppShell>
    );
  }

  const canManage = canManageMinistry(currentUser, currentPermissions, ministry.id);
  const members = db.ministryMemberships
    .filter((mm) => mm.ministry_id === ministry.id && mm.status === 'active')
    .map((mm) => db.profiles.find((p) => p.id === mm.profile_id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const nonMembers = db.profiles.filter(
    (p) => p.account_status === 'active' && !members.some((m) => m.id === p.id)
  );

  const areas = db.ministryAreas.filter((a) => a.ministry_id === ministry.id);
  const teams = db.teams.filter((t) => t.ministry_id === ministry.id);
  const roles = db.serviceRoles.filter((r) => r.ministry_id === ministry.id);
  const joinRequests = db.ministryJoinRequests.filter(
    (jr) => jr.ministry_id === ministry.id && jr.status === 'pending'
  );

  const todayLocal = getTodayLocalSantiago();
  const upcomingEvents = db.events
    .filter((e) => e.status === 'scheduled' && e.date_local >= todayLocal)
    .sort((a, b) => a.starts_at_utc.localeCompare(b.starts_at_utc));

  const toggleUserRole = async (profileId: string, roleId: string) => {
    if (!canManage) return;
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => {
      const existing = prev.userServiceRoles.find(
        (u) =>
          u.profile_id === profileId &&
          u.ministry_id === ministry.id &&
          u.service_role_id === roleId
      );
      if (existing) {
        return {
          ...prev,
          userServiceRoles: prev.userServiceRoles.map((u) =>
            u.id === existing.id ? { ...u, enabled: !u.enabled } : u
          ),
        };
      }
      return {
        ...prev,
        userServiceRoles: [
          ...prev.userServiceRoles,
          {
            id: createUuid(),
            profile_id: profileId,
            ministry_id: ministry.id,
            service_role_id: roleId,
            enabled: true,
            created_at: nowIso,
          },
        ],
      };
    });
    showToast('Función habilitada actualizada.', 'success');
  };

  const handleAddMember = async () => {
    if (!selectedCandidateId || !canManage) return;
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      ministryMemberships: [
        ...prev.ministryMemberships,
        {
          id: createUuid(),
          ministry_id: ministry.id,
          profile_id: selectedCandidateId,
          status: 'active',
          joined_at: nowIso,
        },
      ],
    }));
    setSelectedCandidateId('');
    showToast('Servidor incorporado al ministerio.', 'success');
  };

  const handleReviewJoin = async (reqId: string, approve: boolean) => {
    if (!canManage) return;
    const req = db.ministryJoinRequests.find((r) => r.id === reqId);
    if (!req) return;
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => {
      const nextMemberships = approve
        ? [
            ...prev.ministryMemberships.filter(
              (mm) => !(mm.ministry_id === ministry.id && mm.profile_id === req.profile_id)
            ),
            {
              id: createUuid(),
              ministry_id: ministry.id,
              profile_id: req.profile_id,
              status: 'active' as const,
              joined_at: nowIso,
            },
          ]
        : prev.ministryMemberships;
      return {
        ...prev,
        ministryJoinRequests: prev.ministryJoinRequests.map((r) =>
          r.id === req.id
            ? {
                ...r,
                status: approve ? 'approved' : 'rejected',
                reviewed_by: currentUser.id,
                reviewed_at: nowIso,
              }
            : r
        ),
        ministryMemberships: nextMemberships,
      };
    });
    showToast(approve ? 'Solicitud aprobada.' : 'Solicitud rechazada.', 'info');
  };

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAreaName.trim() || !canManage) return;
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      ministryAreas: [
        ...prev.ministryAreas,
        {
          id: createUuid(),
          ministry_id: ministry.id,
          parent_area_id: newParentAreaId || null,
          name: newAreaName.trim(),
          created_at: nowIso,
        },
      ],
    }));
    setNewAreaName('');
    setNewParentAreaId('');
    showToast('Subárea agregada.', 'success');
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim() || !canManage) return;
    const nowIso = new Date().toISOString();
    const teamId = createUuid();
    await updateDatabase((prev) => ({
      ...prev,
      teams: [
        ...prev.teams,
        {
          id: teamId,
          ministry_id: ministry.id,
          area_id: null,
          name: newTeamName.trim(),
          leader_profile_id: newTeamLeaderId || null,
          created_at: nowIso,
        },
      ],
      permissionAssignments: newTeamLeaderId
        ? [
            ...prev.permissionAssignments,
            {
              id: createUuid(),
              organization_id: prev.organization.id,
              profile_id: newTeamLeaderId,
              role: 'team_leader',
              ministry_id: ministry.id,
              team_id: teamId,
              can_publish: false,
              granted_by: currentUser.id,
              created_at: nowIso,
            },
          ]
        : prev.permissionAssignments,
    }));
    setNewTeamName('');
    setNewTeamLeaderId('');
    showToast('Equipo creado.', 'success');
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim() || !canManage) return;
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      serviceRoles: [
        ...prev.serviceRoles,
        {
          id: createUuid(),
          ministry_id: ministry.id,
          area_id: null,
          team_id: null,
          name: newRoleName.trim(),
          default_arrival_minutes_before: newRoleArrival,
          created_at: nowIso,
        },
      ],
    }));
    setNewRoleName('');
    showToast('Función creada correctamente.', 'success');
  };

  const handleDeleteRole = async (roleId: string) => {
    if (!canManage) return;
    await updateDatabase((prev) => ({
      ...prev,
      serviceRoles: prev.serviceRoles.filter((r) => r.id !== roleId),
      userServiceRoles: prev.userServiceRoles.filter((u) => u.service_role_id !== roleId),
    }));
    showToast('Función eliminada del catálogo del ministerio.', 'info');
  };

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'servidores', label: `Servidores (${members.length})` },
    { key: 'resumen', label: 'Resumen' },
    { key: 'subareas', label: `Subáreas (${areas.length})` },
    { key: 'equipos', label: `Equipos (${teams.length})` },
    { key: 'funciones', label: `Funciones (${roles.length})` },
    { key: 'planificacion', label: 'Planificación' },
    { key: 'configuracion', label: 'Configuración' },
  ];

  return (
    <AppShell
      title={ministry.name}
      subtitle={`${members.length} servidores activos · ${roles.length} funciones`}
      headerActions={
        <div className="flex items-center gap-gutter-sm">
          <Link
            to="/ministerios"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Ministerios</span>
          </Link>
          {canManage && (
            <button
              type="button"
              onClick={() => navigate(`/planificacion?ministryId=${ministry.id}`)}
              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
            >
              <CalendarCheck className="w-4 h-4" />
              <span>Planificar</span>
            </button>
          )}
        </div>
      }
      maxWidthClass="max-w-6xl"
    >
      <div className="flex flex-col gap-gutter-lg">
        <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <div
              className="w-11 h-11 rounded-lg flex items-center justify-center text-white"
              style={{ backgroundColor: ministry.color }}
            >
              <MinistryIcon icon={ministry.icon} className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-title text-title-lg">{ministry.name}</h2>
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                {ministry.description}
              </p>
            </div>
          </div>

          <nav
            aria-label="Secciones del ministerio"
            className="flex overflow-x-auto gap-gutter-md border-t border-light-outline dark:border-dark-outline pt-gutter-xs"
          >
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`py-gutter-sm font-label text-label-md whitespace-nowrap border-b-2 transition-colors ${
                  activeTab === tab.key
                    ? 'border-light-primary text-light-on-surface dark:text-dark-on-surface'
                    : 'border-transparent text-light-on-surface-muted dark:text-dark-on-surface-muted hover:text-light-on-surface'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        {activeTab === 'resumen' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
            <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md">
              <span className="text-label-md text-light-on-surface-muted">Servidores activos</span>
              <p className="font-headline text-headline-lg tabular-nums mt-1">{members.length}</p>
            </div>
            <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md">
              <span className="text-label-md text-light-on-surface-muted">Subáreas y equipos</span>
              <p className="font-headline text-headline-lg tabular-nums mt-1">
                {areas.length} / {teams.length}
              </p>
            </div>
            <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md">
              <span className="text-label-md text-light-on-surface-muted">Solicitudes pendientes</span>
              <p className="font-headline text-headline-lg tabular-nums mt-1">{joinRequests.length}</p>
            </div>
          </div>
        )}

        {activeTab === 'servidores' && (
          <div className="flex flex-col gap-gutter-md">
            {canManage && joinRequests.length > 0 && (
              <section className="rounded-xl border border-light-primary bg-light-primary-container/20 dark:bg-dark-primary-container/20 p-gutter-md flex flex-col gap-gutter-sm">
                <h3 className="font-title text-title-md">
                  Solicitudes de ingreso pendientes ({joinRequests.length})
                </h3>
                {joinRequests.map((jr) => {
                  const prof = db.profiles.find((p) => p.id === jr.profile_id);
                  return (
                    <div
                      key={jr.id}
                      className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-sm"
                    >
                      <div>
                        <p className="font-title text-title-md">{prof?.full_name}</p>
                        {jr.message && (
                          <p className="text-label-md text-light-on-surface-muted">{jr.message}</p>
                        )}
                      </div>
                      <div className="flex gap-gutter-xs">
                        <button
                          type="button"
                          onClick={() => handleReviewJoin(jr.id, false)}
                          className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong text-label-sm"
                        >
                          Rechazar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReviewJoin(jr.id, true)}
                          className="px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary text-label-sm"
                        >
                          Aprobar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </section>
            )}

            {canManage && nonMembers.length > 0 && (
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-wrap items-center gap-gutter-sm">
                <UserPlus className="w-4 h-4 text-light-primary" />
                <select
                  value={selectedCandidateId}
                  onChange={(e) => setSelectedCandidateId(e.target.value)}
                  className="flex-1 min-w-48 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  <option value="">Incorporar servidor validado...</option>
                  {nonMembers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.email})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!selectedCandidateId}
                  onClick={handleAddMember}
                  className="px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-40"
                >
                  Incorporar
                </button>
              </div>
            )}

            <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-light-surface-subtle dark:bg-dark-surface border-b border-light-outline dark:border-dark-outline">
                  <tr>
                    <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">
                      Servidor
                    </th>
                    <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">
                      Funciones habilitadas
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                  {members.map((member) => {
                    const isMinLeader = db.permissionAssignments.some(
                      (p) =>
                        p.profile_id === member.id &&
                        p.role === 'ministry_leader' &&
                        p.ministry_id === ministry.id
                    );
                    return (
                      <tr key={member.id}>
                        <td className="px-gutter-md py-gutter-sm align-top">
                          <span className="font-title text-title-md block">{member.full_name}</span>
                          {isMinLeader && (
                            <span className="inline-block mt-1 px-gutter-xs py-0.5 rounded-full bg-light-success-container text-light-on-success-container text-label-sm">
                              Líder
                            </span>
                          )}
                        </td>
                        <td className="px-gutter-md py-gutter-sm">
                          <div className="flex flex-wrap gap-gutter-xs">
                            {roles.map((r) => {
                              const enabled = db.userServiceRoles.some(
                                (u) =>
                                  u.profile_id === member.id &&
                                  u.ministry_id === ministry.id &&
                                  u.service_role_id === r.id &&
                                  u.enabled
                              );
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  disabled={!canManage}
                                  onClick={() => toggleUserRole(member.id, r.id)}
                                  className={`inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded border text-label-sm transition-colors ${
                                    enabled
                                      ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                                      : 'border-light-outline dark:border-dark-outline text-light-on-surface-muted opacity-70'
                                  } ${canManage ? 'cursor-pointer' : 'cursor-default'}`}
                                >
                                  {enabled && <Check className="w-3 h-3" />}
                                  <span>{r.name}</span>
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'subareas' && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <h3 className="font-title text-title-lg">Subáreas (opcionales y con jerarquía)</h3>
            {canManage && (
              <form onSubmit={handleCreateArea} className="flex flex-wrap gap-gutter-sm">
                <input
                  type="text"
                  value={newAreaName}
                  onChange={(e) => setNewAreaName(e.target.value)}
                  placeholder="Nombre de subárea..."
                  className="flex-1 min-w-48 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                />
                <select
                  value={newParentAreaId}
                  onChange={(e) => setNewParentAreaId(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  <option value="">Nivel raíz</option>
                  {areas.map((a) => (
                    <option key={a.id} value={a.id}>
                      Dentro de: {a.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
                >
                  <Plus className="w-4 h-4" />
                  <span>Agregar subárea</span>
                </button>
              </form>
            )}
            {areas.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted">
                Este ministerio funciona sin subáreas.
              </p>
            ) : (
              <div className="divide-y divide-light-outline dark:divide-dark-outline">
                {areas.map((a) => {
                  const parent = a.parent_area_id
                    ? areas.find((p) => p.id === a.parent_area_id)
                    : null;
                  return (
                    <div key={a.id} className="py-gutter-sm flex items-center justify-between">
                      <div>
                        <span className="font-title text-title-md">{a.name}</span>
                        {parent && (
                          <span className="ml-2 text-label-sm text-light-on-surface-muted">
                            Subárea de {parent.name}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {activeTab === 'equipos' && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <h3 className="font-title text-title-lg">Equipos (opcionales)</h3>
            {canManage && (
              <form onSubmit={handleCreateTeam} className="flex flex-wrap gap-gutter-sm">
                <input
                  type="text"
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                  placeholder="Nombre del equipo..."
                  className="flex-1 min-w-48 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                />
                <select
                  value={newTeamLeaderId}
                  onChange={(e) => setNewTeamLeaderId(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  <option value="">Jefe de equipo (opcional)</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
                >
                  <Plus className="w-4 h-4" />
                  <span>Crear equipo</span>
                </button>
              </form>
            )}
            {teams.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted">
                Este ministerio no utiliza sub-equipos.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                {teams.map((t) => {
                  const leader = t.leader_profile_id
                    ? db.profiles.find((p) => p.id === t.leader_profile_id)
                    : null;
                  return (
                    <div
                      key={t.id}
                      className="p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline"
                    >
                      <p className="font-title text-title-md">{t.name}</p>
                      <p className="text-label-md text-light-on-surface-muted">
                        Jefe: {leader?.full_name ?? 'Sin asignar'}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {activeTab === 'funciones' && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <h3 className="font-title text-title-lg">Funciones personalizadas de servicio</h3>
            {canManage && (
              <form onSubmit={handleCreateRole} className="flex flex-wrap gap-gutter-sm">
                <input
                  type="text"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder="Ej. Guitarra eléctrica, Cámara 2, Ujier..."
                  className="flex-1 min-w-48 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                />
                <label className="inline-flex items-center gap-1 text-label-md">
                  <span>Llegada (min antes):</span>
                  <input
                    type="number"
                    min={0}
                    max={240}
                    value={newRoleArrival}
                    onChange={(e) => setNewRoleArrival(Number(e.target.value))}
                    className="w-20 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-gutter-xs text-body-md tabular-nums"
                  />
                </label>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
                >
                  <Plus className="w-4 h-4" />
                  <span>Nueva función</span>
                </button>
              </form>
            )}
            <div className="divide-y divide-light-outline dark:divide-dark-outline">
              {roles.map((r) => (
                <div key={r.id} className="py-gutter-sm flex items-center justify-between">
                  <div>
                    <span className="font-title text-title-md">{r.name}</span>
                    <span className="ml-2 text-label-sm text-light-on-surface-muted tabular-nums">
                      Llegada {r.default_arrival_minutes_before} min antes
                    </span>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => handleDeleteRole(r.id)}
                      aria-label={`Eliminar ${r.name}`}
                      className="p-gutter-xs text-light-on-surface-muted hover:text-light-error"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {activeTab === 'planificacion' && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <h3 className="font-title text-title-lg">
                Próximas reuniones para {ministry.name}
              </h3>
              {canManage && (
                <Link
                  to={`/planificacion?ministryId=${ministry.id}`}
                  className="px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
                >
                  Abrir planificador completo
                </Link>
              )}
            </div>
            <div className="divide-y divide-light-outline dark:divide-dark-outline">
              {upcomingEvents.slice(0, 6).map((ev) => (
                <Link
                  key={ev.id}
                  to={`/planificacion/${ev.id}?ministryId=${ministry.id}`}
                  className="py-gutter-sm flex items-center justify-between hover:bg-light-surface-subtle/50 px-gutter-xs rounded"
                >
                  <span className="font-title text-title-md">{ev.title}</span>
                  <span className="text-label-md text-light-on-surface-muted tabular-nums">
                    {formatDateShortEs(ev.date_local)} · {ev.start_time_local}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {activeTab === 'configuracion' && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
            <h3 className="font-title text-title-lg">Configuración del ministerio</h3>
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Estado: <strong>{ministry.status === 'active' ? 'Activo' : 'Archivado'}</strong> ·
              Color: <strong>{ministry.color}</strong>
            </p>
            {canManage && (
              <p className="text-body-md text-light-on-surface-muted">
                Para delegar liderazgo o permisos de publicación de jefes de equipo, visita{' '}
                <Link to="/admin/permisos" className="text-light-primary underline">
                  Gestión de permisos
                </Link>
                .
              </p>
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
};

export const MinistryDetailPage: React.FC = () => {
  const { isSupabaseMinistries } = usePlatform();
  return isSupabaseMinistries ? <SupabaseMinistryDetailView /> : <DemoMinistryDetailView />;
};
