import React, { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, Check, Plus, Trash2, UserPlus } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { MinistryIcon } from '../../components/ui/MinistryIcon';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { canManageMinistry } from '../../services/permissions';
import { formatDateShortEs, getTodayLocalSantiago } from '../../utils/datetime';
import { createUuid } from '../../lib/uuid';

type TabKey = 'resumen' | 'servidores' | 'subareas' | 'equipos' | 'funciones' | 'planificacion' | 'configuracion';

export const MinistryDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { db, currentUser, currentPermissions, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const initialTab: TabKey = useMemo(() => {
    if (location.pathname.endsWith('/servidores')) return 'servidores';
    if (location.pathname.endsWith('/subareas')) return 'subareas';
    if (location.pathname.endsWith('/equipos')) return 'equipos';
    if (location.pathname.endsWith('/funciones')) return 'funciones';
    return 'servidores';
  }, [location.pathname]);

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
            <Link to="/ministerios" className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">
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
    (p) =>
      p.account_status === 'active' &&
      !members.some((m) => m.id === p.id)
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
        {/* Cabecera ministerio + tabs */}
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

          <nav aria-label="Secciones del ministerio" className="flex overflow-x-auto gap-gutter-md border-t border-light-outline dark:border-dark-outline pt-gutter-xs">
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

        {/* Contenido de pestañas */}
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
                <h3 className="font-title text-title-md">Solicitudes de ingreso pendientes ({joinRequests.length})</h3>
                {joinRequests.map((jr) => {
                  const prof = db.profiles.find((p) => p.id === jr.profile_id);
                  return (
                    <div key={jr.id} className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-sm">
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
                    <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">Servidor</th>
                    <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">Funciones habilitadas</th>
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
              <p className="text-body-md text-light-on-surface-muted">Este ministerio funciona sin subáreas.</p>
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
              <p className="text-body-md text-light-on-surface-muted">Este ministerio no utiliza sub-equipos.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                {teams.map((t) => {
                  const leader = t.leader_profile_id
                    ? db.profiles.find((p) => p.id === t.leader_profile_id)
                    : null;
                  return (
                    <div key={t.id} className="p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline">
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
              <h3 className="font-title text-title-lg">Próximas reuniones para {ministry.name}</h3>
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
              Estado: <strong>{ministry.status === 'active' ? 'Activo' : 'Archivado'}</strong> · Color: <strong>{ministry.color}</strong>
            </p>
            {canManage && (
              <p className="text-body-md text-light-on-surface-muted">
                Para delegar liderazgo o permisos de publicación de jefes de equipo, visita{' '}
                <Link to="/admin/permisos" className="text-light-primary underline">
                  Gestión de permisos
                </Link>.
              </p>
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
};
