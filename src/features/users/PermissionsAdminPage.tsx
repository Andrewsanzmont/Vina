import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { isGeneralAdmin } from '../../services/permissions';
import { createUuid } from '../../lib/uuid';
import type { PermissionRoleType } from '../../types/domain';

export const PermissionsAdminPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { db, currentUser, currentPermissions, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const activeProfiles = (db?.profiles ?? []).filter((p) => p.account_status === 'active');
  const initialId = searchParams.get('profileId') ?? activeProfiles[1]?.id ?? activeProfiles[0]?.id ?? '';
  const [selectedProfileId, setSelectedProfileId] = useState(initialId);

  const [newRole, setNewRole] = useState<PermissionRoleType>('ministry_leader');
  const [newMinistryId, setNewMinistryId] = useState<string>(db?.ministries[0]?.id ?? '');
  const [newTeamId, setNewTeamId] = useState<string>('');
  const [canPublishTeam, setCanPublishTeam] = useState(false);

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
        {/* Selector de persona */}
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
            {/* Rol global */}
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
                  onChange={handleToggleGlobalAdmin}
                  className="rounded text-light-primary"
                />
              </label>
            </section>

            {/* Responsabilidades por ministerio/equipo */}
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
                                handleToggleCanPublish(perm.id, Boolean(perm.can_publish))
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
                          onClick={() => handleRemovePermission(perm.id)}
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
