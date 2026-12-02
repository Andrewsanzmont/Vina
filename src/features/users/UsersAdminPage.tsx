import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, Search, Shield, UserCheck, UserX } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { AccountStatusBadge } from '../../components/ui/StatusBadge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { getUserRoleSummaryLabels } from '../../services/permissions';
import { createUuid } from '../../lib/uuid';
import type { AccountStatus, Profile } from '../../types/domain';

export const UsersAdminPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { db, currentUser, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountStatus>('all');
  const [selectedUserId, setSelectedUserId] = useState<string>(id ?? '');
  const [suspendTarget, setSuspendTarget] = useState<Profile | null>(null);

  if (!db || !currentUser) return null;

  const filteredProfiles = db.profiles.filter((p) => {
    if (statusFilter !== 'all' && p.account_status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        p.full_name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const inspectedProfile =
    db.profiles.find((p) => p.id === (selectedUserId || id)) ?? filteredProfiles[0] ?? null;

  const updateAccountStatus = async (profile: Profile, nextStatus: AccountStatus) => {
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === profile.id ? { ...p, account_status: nextStatus, updated_at: nowIso } : p
      ),
      organizationMemberships: prev.organizationMemberships.map((m) =>
        m.profile_id === profile.id
          ? {
              ...m,
              status: nextStatus,
              validated_by: nextStatus === 'active' ? currentUser.id : m.validated_by,
              validated_at: nextStatus === 'active' ? nowIso : m.validated_at,
              updated_at: nowIso,
            }
          : m
      ),
      auditLogs: [
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          actor_profile_id: currentUser.id,
          action: `SET_ACCOUNT_${nextStatus.toUpperCase()}`,
          entity_type: 'profile',
          entity_id: profile.id,
          summary: `Cambió estado de ${profile.full_name} a "${nextStatus}".`,
          created_at: nowIso,
        },
        ...prev.auditLogs,
      ],
    }));
    showToast(`Estado de ${profile.full_name} actualizado.`, 'success');
  };

  const toggleMinistryMembership = async (profileId: string, ministryId: string) => {
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => {
      const existing = prev.ministryMemberships.find(
        (mm) => mm.profile_id === profileId && mm.ministry_id === ministryId
      );
      if (existing) {
        const nextStatus = existing.status === 'active' ? 'inactive' : 'active';
        return {
          ...prev,
          ministryMemberships: prev.ministryMemberships.map((mm) =>
            mm.id === existing.id ? { ...mm, status: nextStatus } : mm
          ),
        };
      }
      return {
        ...prev,
        ministryMemberships: [
          ...prev.ministryMemberships,
          {
            id: createUuid(),
            ministry_id: ministryId,
            profile_id: profileId,
            status: 'active',
            joined_at: nowIso,
          },
        ],
      };
    });
    showToast('Membresía de ministerio actualizada.', 'success');
  };

  const toggleUserRole = async (profileId: string, ministryId: string, roleId: string) => {
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => {
      const existing = prev.userServiceRoles.find(
        (u) =>
          u.profile_id === profileId &&
          u.ministry_id === ministryId &&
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
            ministry_id: ministryId,
            service_role_id: roleId,
            enabled: true,
            created_at: nowIso,
          },
        ],
      };
    });
  };

  const pendingCount = db.profiles.filter((p) => p.account_status === 'pending').length;

  return (
    <AppShell
      title="Administración de usuarios"
      subtitle="Validación de cuentas, suspensión, pertenencia a ministerios y funciones habilitadas"
      headerActions={
        <div className="flex items-center gap-gutter-sm">
          <Link
            to="/admin/validaciones"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
          >
            <UserCheck className="w-4 h-4 text-light-warning" />
            <span>Validaciones ({pendingCount})</span>
          </Link>
          <Link
            to="/admin/permisos"
            className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
          >
            <Shield className="w-4 h-4" />
            <span>Permisos</span>
          </Link>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start">
        {/* Directorio */}
        <div className="lg:col-span-2 flex flex-col gap-gutter-md">
          <div className="flex flex-wrap gap-gutter-sm">
            <div className="relative flex-1 min-w-52">
              <Search className="w-4 h-4 text-light-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar persona o correo..."
                className="w-full rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated pl-9 pr-gutter-sm py-gutter-xs text-body-md"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | AccountStatus)}
              className="rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated px-gutter-sm py-gutter-xs text-body-md"
            >
              <option value="all">Todos los estados</option>
              <option value="active">Validados</option>
              <option value="pending">Pendientes</option>
              <option value="suspended">Suspendidos</option>
              <option value="rejected">Rechazados</option>
            </select>
          </div>

          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-subtle dark:bg-dark-surface border-b border-light-outline dark:border-dark-outline">
                <tr>
                  <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">Persona</th>
                  <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">Roles</th>
                  <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                {filteredProfiles.map((p) => {
                  const roles = getUserRoleSummaryLabels(p, db.permissionAssignments);
                  const isSelected = inspectedProfile?.id === p.id;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => setSelectedUserId(p.id)}
                      className={`cursor-pointer ${
                        isSelected
                          ? 'bg-light-primary-container/25 dark:bg-dark-primary-container/25'
                          : 'hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50'
                      }`}
                    >
                      <td className="px-gutter-md py-gutter-sm">
                        <span className="font-title text-title-md block">{p.full_name}</span>
                        <span className="text-label-sm text-light-on-surface-muted">{p.email}</span>
                      </td>
                      <td className="px-gutter-md py-gutter-sm text-label-md">
                        {roles.join(' · ')}
                      </td>
                      <td className="px-gutter-md py-gutter-sm">
                        <AccountStatusBadge status={p.account_status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Panel detalle usuario */}
        <aside className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
          {inspectedProfile ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-headline text-headline-md">{inspectedProfile.full_name}</h2>
                  <p className="text-label-md text-light-on-surface-muted">{inspectedProfile.email}</p>
                </div>
                <AccountStatusBadge status={inspectedProfile.account_status} />
              </div>

              <div className="flex flex-wrap gap-gutter-xs">
                {inspectedProfile.account_status !== 'active' && (
                  <button
                    type="button"
                    onClick={() => updateAccountStatus(inspectedProfile, 'active')}
                    className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary font-label text-label-sm"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Validar / Reactivar</span>
                  </button>
                )}
                {inspectedProfile.account_status === 'active' &&
                  inspectedProfile.id !== currentUser.id && (
                    <button
                      type="button"
                      onClick={() => setSuspendTarget(inspectedProfile)}
                      className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-error text-light-error font-label text-label-sm"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      <span>Suspender</span>
                    </button>
                  )}
                <Link
                  to={`/admin/permisos?profileId=${inspectedProfile.id}`}
                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>Editar permisos</span>
                </Link>
              </div>

              <div className="border-t border-light-outline dark:border-dark-outline pt-gutter-sm flex flex-col gap-gutter-sm">
                <h3 className="font-title text-title-md">Ministerios y funciones habilitadas</h3>
                {db.ministries
                  .filter((m) => m.status === 'active')
                  .map((m) => {
                    const isMember = db.ministryMemberships.some(
                      (mm) =>
                        mm.profile_id === inspectedProfile.id &&
                        mm.ministry_id === m.id &&
                        mm.status === 'active'
                    );
                    const roles = db.serviceRoles.filter((r) => r.ministry_id === m.id);
                    return (
                      <div
                        key={m.id}
                        className="p-gutter-sm rounded-lg border border-light-outline dark:border-dark-outline flex flex-col gap-gutter-xs"
                      >
                        <label className="flex items-center justify-between cursor-pointer">
                          <span className="font-title text-title-md">{m.name}</span>
                          <input
                            type="checkbox"
                            checked={isMember}
                            onChange={() => toggleMinistryMembership(inspectedProfile.id, m.id)}
                            className="rounded text-light-primary"
                          />
                        </label>
                        {isMember && roles.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {roles.map((r) => {
                              const enabled = db.userServiceRoles.some(
                                (u) =>
                                  u.profile_id === inspectedProfile.id &&
                                  u.ministry_id === m.id &&
                                  u.service_role_id === r.id &&
                                  u.enabled
                              );
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  onClick={() =>
                                    toggleUserRole(inspectedProfile.id, m.id, r.id)
                                  }
                                  className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded border text-label-sm ${
                                    enabled
                                      ? 'border-light-primary bg-light-primary-container text-light-on-primary-container'
                                      : 'border-light-outline text-light-on-surface-muted'
                                  }`}
                                >
                                  {enabled && <Check className="w-3 h-3" />}
                                  <span>{r.name}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </>
          ) : (
            <p className="text-body-md text-light-on-surface-muted">
              Selecciona un usuario de la tabla para editar su estado y funciones.
            </p>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={Boolean(suspendTarget)}
        title={`Suspender a ${suspendTarget?.full_name ?? ''}`}
        description="La persona no podrá acceder al sistema ni ser asignada en nuevas planificaciones hasta su reactivación."
        confirmLabel="Suspender cuenta"
        destructive
        onCancel={() => setSuspendTarget(null)}
        onConfirm={async () => {
          if (suspendTarget) {
            await updateAccountStatus(suspendTarget, 'suspended');
          }
          setSuspendTarget(null);
        }}
      />
    </AppShell>
  );
};
