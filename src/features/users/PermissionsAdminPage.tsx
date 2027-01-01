import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Info, Plus, RefreshCw, Shield, Trash2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { toZonedTime } from 'date-fns-tz';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { AccountStatusBadge } from '../../components/ui/StatusBadge';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseAdminUsers } from '../../hooks/useSupabaseAdminUsers';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { createUuid } from '../../lib/uuid';
import { isGeneralAdmin } from '../../services/permissions';
import { formatSupabasePermissionLabel } from '../../services/supabase/supabaseUsersService';
import type { PermissionRoleType } from '../../types/domain';
import { CHURCH_TIMEZONE } from '../../utils/datetime';

function formatTimestampSantiago(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const zoned = toZonedTime(parseISO(iso), CHURCH_TIMEZONE);
    return format(zoned, "d 'de' MMM yyyy, HH:mm", { locale: es });
  } catch {
    return iso;
  }
}

const SupabasePermissionsReadOnlyView: React.FC<{ initialProfileId: string }> = ({
  initialProfileId,
}) => {
  const { users, isLoading, isFetching, error, refetch } = useSupabaseAdminUsers();
  const { ministries: sbMinistries, areas: sbAreas, teams: sbTeams } = useSupabaseMinistries();
  const [selectedUserId, setSelectedUserId] = useState(initialProfileId);

  const selectedUser =
    users.find((u) => u.userId === selectedUserId) ??
    users.find((u) => u.permissions.length > 0) ??
    users[0] ??
    null;

  const usersWithPermissions = users.filter((u) => u.permissions.length > 0);

  return (
    <AppShell
      title="Permisos en Supabase"
      subtitle="Consulta real en modo lectura de permission_assignments para Iglesia Viña Los Ángeles"
      headerActions={
        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
          <Link
            to="/admin/usuarios"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Usuarios</span>
          </Link>
        </div>
      }
      maxWidthClass="max-w-4xl"
    >
      <div className="flex flex-col gap-gutter-lg">
        {/* Aviso de modo lectura */}
        <section
          role="note"
          className="rounded-xl border border-light-primary/40 bg-light-primary-container/25 dark:bg-dark-primary-container/25 p-gutter-md flex items-start gap-gutter-sm"
        >
          <Info className="w-5 h-5 text-light-primary shrink-0 mt-0.5" />
          <div className="text-body-md text-light-on-surface dark:text-dark-on-surface">
            <p className="font-title text-title-md">
              Visualización en modo lectura (datos reales de Supabase)
            </p>
            <p className="text-label-md text-light-on-surface-muted dark:text-zinc-300 mt-0.5">
              Los permisos mostrados provienen directamente de la tabla{' '}
              <span className="font-label">permission_assignments</span>. Para designar o revocar
              líderes de ministerio, líderes de subárea o jefes de equipo mediante RPCs de Supabase, ingresa al detalle
              de cada ministerio en{' '}
              <Link to="/ministerios" className="text-light-primary underline">
                Ministerios
              </Link>
              .
            </p>
          </div>
        </section>

        {isLoading ? (
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center">
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Consultando permisos reales en Supabase...
            </p>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-light-error bg-light-error-container/25 dark:bg-dark-error-container/25 p-gutter-lg flex flex-col gap-gutter-sm">
            <div className="flex items-start gap-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-light-error dark:text-dark-error" />
              <div>
                <p className="font-title text-title-md">Error al consultar permisos reales</p>
                <p className="mt-1">{error.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void refetch()}
              className="self-start inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reintentar consulta</span>
            </button>
          </div>
        ) : users.length === 0 ? (
          <EmptyState
            icon={<Shield className="w-5 h-5" />}
            title="No hay usuarios registrados en la organización"
            description="Supabase devolvió una lista vacía para Iglesia Viña Los Ángeles."
          />
        ) : (
          <>
            {/* Selector de persona real */}
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-title text-title-md">Seleccionar usuario real</span>
                <select
                  value={selectedUser?.userId ?? ''}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md text-light-on-surface dark:text-dark-on-surface"
                >
                  {users.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {u.fullName} ({u.email}) —{' '}
                      {u.permissions.length > 0
                        ? u.permissions
                            .map((p) => formatSupabasePermissionLabel(p.permission))
                            .join(', ')
                        : 'Servidor'}
                    </option>
                  ))}
                </select>
              </label>
            </section>

            {/* Detalle de permisos del usuario seleccionado */}
            {selectedUser && (
              <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
                <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <UserAvatar
                      fullName={selectedUser.fullName}
                      avatarUrl={selectedUser.avatarUrl}
                      sizeClass="w-11 h-11"
                      textClass="text-title-md"
                    />
                    <div className="min-w-0">
                      <h2 className="font-title text-title-lg truncate">
                        {selectedUser.fullName}
                      </h2>
                      <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">
                        {selectedUser.email}
                      </p>
                    </div>
                  </div>
                  <AccountStatusBadge status={selectedUser.status} />
                </div>

                {selectedUser.permissions.length === 0 ? (
                  <p className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface/50 p-gutter-md text-body-md text-light-on-surface-muted dark:text-zinc-300">
                    Este usuario no tiene filas en{' '}
                    <span className="font-label">permission_assignments</span>. Opera con rol
                    estándar de servidor una vez validado.
                  </p>
                ) : (
                  <div className="divide-y divide-light-outline dark:divide-dark-outline rounded-lg border border-light-outline dark:border-dark-outline">
                    {selectedUser.permissions.map((perm) => {
                      const minName = perm.ministry_id
                        ? sbMinistries.find((m) => m.id === perm.ministry_id)?.name
                        : undefined;
                      const areaName = perm.area_id
                        ? sbAreas.find((a) => a.id === perm.area_id)?.name
                        : undefined;
                      const teamName = perm.team_id
                        ? sbTeams.find((t) => t.id === perm.team_id)?.name
                        : undefined;
                      return (
                        <div
                          key={perm.id}
                          className="p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm"
                        >
                          <div className="flex flex-col gap-0.5">
                            <span className="font-title text-title-md">
                              {formatSupabasePermissionLabel(perm.permission)}
                              {minName ? ` · ${minName}` : ''}
                              {areaName ? ` / ${areaName}` : ''}
                              {teamName ? ` / ${teamName}` : ''}
                            </span>
                            <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                              Identificador de permiso: {perm.permission}
                              {perm.ministry_id && !minName
                                ? ` · Ministerio ID: ${perm.ministry_id}`
                                : ''}
                              {perm.area_id && !areaName ? ` · Subárea ID: ${perm.area_id}` : ''}
                              {perm.team_id && !teamName ? ` · Equipo ID: ${perm.team_id}` : ''}
                            </span>
                          </div>
                          <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                            Asignado: {formatTimestampSantiago(perm.created_at)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* Resumen general de asignaciones en la organización */}
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-title text-title-lg">
                  Cuentas con permisos asignados ({usersWithPermissions.length})
                </h2>
              </div>
              {usersWithPermissions.length === 0 ? (
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  No se encontraron registros en permission_assignments para esta organización.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-light-surface-subtle dark:bg-dark-surface border-b border-light-outline dark:border-dark-outline">
                      <tr>
                        <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                          Usuario
                        </th>
                        <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                          Permisos en Supabase
                        </th>
                        <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                          Estado
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                      {usersWithPermissions.map((u) => (
                        <tr
                          key={u.userId}
                          onClick={() => setSelectedUserId(u.userId)}
                          className={`cursor-pointer ${
                            selectedUser?.userId === u.userId
                              ? 'bg-light-primary-container/25 dark:bg-dark-primary-container/25'
                              : 'hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50'
                          }`}
                        >
                          <td className="px-gutter-md py-gutter-sm">
                            <div className="flex items-center gap-gutter-sm">
                              <UserAvatar fullName={u.fullName} avatarUrl={u.avatarUrl} />
                              <div>
                                <p className="font-title text-title-md">{u.fullName}</p>
                                <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                                  {u.email}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-gutter-md py-gutter-sm text-label-md">
                            {u.permissions
                              .map((p) => formatSupabasePermissionLabel(p.permission))
                              .join(' · ')}
                          </td>
                          <td className="px-gutter-md py-gutter-sm">
                            <AccountStatusBadge status={u.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
};

export const PermissionsAdminPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { db, currentUser, currentPermissions, isSupabaseUsers, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const initialParamId = searchParams.get('profileId') ?? '';
  const activeProfiles = (db?.profiles ?? []).filter((p) => p.account_status === 'active');
  const initialId = initialParamId || activeProfiles[1]?.id || activeProfiles[0]?.id || '';
  const [selectedProfileId, setSelectedProfileId] = useState(initialId);

  const [newRole, setNewRole] = useState<PermissionRoleType>('ministry_leader');
  const [newMinistryId, setNewMinistryId] = useState<string>(db?.ministries[0]?.id ?? '');
  const [newTeamId, setNewTeamId] = useState<string>('');
  const [canPublishTeam, setCanPublishTeam] = useState(false);

  if (isSupabaseUsers) {
    return <SupabasePermissionsReadOnlyView initialProfileId={initialParamId} />;
  }

  if (!db || !currentUser) return null;

  const canEditPermissions = isGeneralAdmin(currentUser, currentPermissions);
  const selectedProfile =
    db.profiles.find((p) => p.id === selectedProfileId) ?? activeProfiles[0] ?? null;
  const userPermissions = selectedProfile
    ? db.permissionAssignments.filter((p) => p.profile_id === selectedProfile.id)
    : [];

  const isGlobalAdmin = userPermissions.some(
    (p) => p.role === 'general_admin' || p.role === 'superadmin'
  );

  const handleToggleGlobalAdmin = async () => {
    if (!selectedProfile || !canEditPermissions) return;
    if (selectedProfile.id === currentUser.id && isGlobalAdmin) {
      showToast('No puedes remover tu propio permiso de administrador general.', 'warning');
      return;
    }

    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => {
      const nextPerms = isGlobalAdmin
        ? prev.permissionAssignments.filter(
            (p) =>
              !(
                p.profile_id === selectedProfile.id &&
                (p.role === 'general_admin' || p.role === 'superadmin')
              )
          )
        : [
            ...prev.permissionAssignments,
            {
              id: createUuid(),
              organization_id: prev.organization.id,
              profile_id: selectedProfile.id,
              role: 'general_admin' as const,
              granted_by: currentUser.id,
              created_at: nowIso,
            },
          ];

      return {
        ...prev,
        permissionAssignments: nextPerms,
        auditLogs: [
          {
            id: createUuid(),
            organization_id: prev.organization.id,
            actor_profile_id: currentUser.id,
            action: isGlobalAdmin ? 'REVOKE_GENERAL_ADMIN' : 'GRANT_GENERAL_ADMIN',
            entity_type: 'permission_assignment',
            entity_id: selectedProfile.id,
            summary: `${isGlobalAdmin ? 'Revocó' : 'Otorgó'} Administrador general a ${selectedProfile.full_name}.`,
            created_at: nowIso,
          },
          ...prev.auditLogs,
        ],
      };
    });
    showToast('Permiso global actualizado.', 'success');
  };

  const handleAddScopedPermission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProfile || !canEditPermissions) return;

    if ((newRole === 'ministry_leader' || newRole === 'team_leader') && !newMinistryId) {
      showToast('Selecciona un ministerio para este alcance.', 'error');
      return;
    }
    if (newRole === 'team_leader' && !newTeamId) {
      showToast('Selecciona un equipo para asignar Jefatura de equipo.', 'error');
      return;
    }

    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      permissionAssignments: [
        ...prev.permissionAssignments,
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          profile_id: selectedProfile.id,
          role: newRole,
          ministry_id:
            newRole === 'ministry_leader' || newRole === 'team_leader' ? newMinistryId : null,
          team_id: newRole === 'team_leader' ? newTeamId : null,
          can_publish: newRole === 'team_leader' ? canPublishTeam : undefined,
          granted_by: currentUser.id,
          created_at: nowIso,
        },
      ],
      auditLogs: [
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          actor_profile_id: currentUser.id,
          action: 'GRANT_PERMISSION',
          entity_type: 'permission_assignment',
          entity_id: selectedProfile.id,
          summary: `Asignó rol "${newRole}" a ${selectedProfile.full_name}.`,
          created_at: nowIso,
        },
        ...prev.auditLogs,
      ],
    }));
    showToast('Responsabilidad acumulable agregada.', 'success');
  };

  const handleToggleCanPublish = async (permId: string, currentVal: boolean) => {
    if (!canEditPermissions) return;
    await updateDatabase((prev) => ({
      ...prev,
      permissionAssignments: prev.permissionAssignments.map((p) =>
        p.id === permId ? { ...p, can_publish: !currentVal } : p
      ),
    }));
    showToast('Delegación de publicación actualizada.', 'success');
  };

  const handleRemovePermission = async (permId: string) => {
    if (!canEditPermissions) return;
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      permissionAssignments: prev.permissionAssignments.filter((p) => p.id !== permId),
      auditLogs: [
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          actor_profile_id: currentUser.id,
          action: 'REVOKE_PERMISSION',
          entity_type: 'permission_assignment',
          entity_id: permId,
          summary: `Revocó asignación de permiso de ${selectedProfile?.full_name ?? 'usuario'}.`,
          created_at: nowIso,
        },
        ...prev.auditLogs,
      ],
    }));
    showToast('Responsabilidad removida.', 'info');
  };

  const availableTeams = db.teams.filter((t) => t.ministry_id === newMinistryId);

  return (
    <AppShell
      title="Permisos acumulables"
      subtitle="Una misma persona puede ser Administrador, Líder en un ministerio, Jefe de equipo en otro y Servidor en un tercero"
      headerActions={
        <Link
          to="/admin/usuarios"
          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Usuarios</span>
        </Link>
      }
      maxWidthClass="max-w-4xl"
    >
      <div className="flex flex-col gap-gutter-lg">
        <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-title text-title-md">Seleccionar persona activa</span>
            <select
              value={selectedProfile?.id ?? ''}
              onChange={(e) => setSelectedProfileId(e.target.value)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
            >
              {activeProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.email})
                </option>
              ))}
            </select>
          </label>
        </section>

        {selectedProfile && (
          <>
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <h2 className="font-title text-title-lg">Rol global de iglesia</h2>
              <label className="flex items-center justify-between p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline cursor-pointer">
                <div>
                  <span className="font-title text-title-md block">Administrador general</span>
                  <span className="text-body-md text-light-on-surface-muted">
                    Puede crear ministerios, eventos masivos, validar cuentas, otorgar permisos y configurar la iglesia.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={isGlobalAdmin}
                  disabled={!canEditPermissions}
                  onChange={() => void handleToggleGlobalAdmin()}
                  className="rounded text-light-primary"
                />
              </label>
            </section>

            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <h2 className="font-title text-title-lg">
                Responsabilidades asignadas a {selectedProfile.full_name}
              </h2>

              <div className="divide-y divide-light-outline dark:divide-dark-outline">
                {userPermissions.map((perm) => {
                  const min = perm.ministry_id
                    ? db.ministries.find((m) => m.id === perm.ministry_id)
                    : null;
                  const team = perm.team_id
                    ? db.teams.find((t) => t.id === perm.team_id)
                    : null;
                  const label =
                    perm.role === 'superadmin'
                      ? 'Superadministrador'
                      : perm.role === 'general_admin'
                      ? 'Administrador general'
                      : perm.role === 'ministry_leader'
                      ? `Líder de ministerio · ${min?.name ?? ''}`
                      : perm.role === 'team_leader'
                      ? `Jefe de equipo · ${min?.name ?? ''} / ${team?.name ?? ''}`
                      : 'Servidor';

                  return (
                    <div
                      key={perm.id}
                      className="py-gutter-sm flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-title text-title-md">{label}</p>
                        {perm.role === 'team_leader' && (
                          <label className="inline-flex items-center gap-1 text-label-md text-light-on-surface-muted mt-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(perm.can_publish)}
                              onChange={() =>
                                void handleToggleCanPublish(perm.id, Boolean(perm.can_publish))
                              }
                              className="rounded text-light-primary"
                            />
                            <span>Delegar publicación de planificación en su equipo</span>
                          </label>
                        )}
                      </div>
                      {perm.role !== 'server' && perm.role !== 'superadmin' && (
                        <button
                          type="button"
                          onClick={() => void handleRemovePermission(perm.id)}
                          aria-label="Revocar responsabilidad"
                          className="p-gutter-xs text-light-on-surface-muted hover:text-light-error"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={handleAddScopedPermission}
                className="pt-gutter-md border-t border-light-outline dark:border-dark-outline flex flex-col gap-gutter-sm"
              >
                <h3 className="font-title text-title-md">Agregar responsabilidad</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as PermissionRoleType)}
                    className="rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                  >
                    <option value="ministry_leader">Líder de ministerio</option>
                    <option value="team_leader">Jefe de equipo</option>
                  </select>

                  <select
                    value={newMinistryId}
                    onChange={(e) => {
                      setNewMinistryId(e.target.value);
                      setNewTeamId('');
                    }}
                    className="rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                  >
                    <option value="">Seleccionar ministerio...</option>
                    {db.ministries
                      .filter((m) => m.status === 'active')
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                  </select>

                  {newRole === 'team_leader' && (
                    <select
                      value={newTeamId}
                      onChange={(e) => setNewTeamId(e.target.value)}
                      className="rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                    >
                      <option value="">Seleccionar equipo...</option>
                      {availableTeams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {newRole === 'team_leader' && (
                  <label className="inline-flex items-center gap-1 text-body-md">
                    <input
                      type="checkbox"
                      checked={canPublishTeam}
                      onChange={(e) => setCanPublishTeam(e.target.checked)}
                      className="rounded text-light-primary"
                    />
                    <span>Permitir publicar turnos de su equipo</span>
                  </label>
                )}

                <div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Asignar responsabilidad</span>
                  </button>
                </div>
              </form>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
};
