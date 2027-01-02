import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  Ban,
  Check,
  Clock,
  RefreshCw,
  Search,
  Shield,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { toZonedTime } from 'date-fns-tz';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { AccountStatusBadge } from '../../components/ui/StatusBadge';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseAdminUsers } from '../../hooks/useSupabaseAdminUsers';
import { createUuid } from '../../lib/uuid';
import { ParticipationManager } from './ParticipationManager';
import { isGeneralAdmin, getUserRoleSummaryLabels } from '../../services/permissions';
import {
  filterSupabaseAdminUsers,
  formatSupabasePermissionLabel,
  type SupabaseAdminUserRecord,
} from '../../services/supabase/supabaseUsersService';
import type { AccountStatus, Profile } from '../../types/domain';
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

const STATUS_LABELS_ES: Record<AccountStatus, string> = {
  pending: 'Pendiente',
  active: 'Activo',
  suspended: 'Suspendido',
  rejected: 'Rechazado',
};

interface PendingConfirmAction {
  user: SupabaseAdminUserRecord;
  nextStatus: 'rejected' | 'suspended';
}

const SupabaseUsersAdminView: React.FC<{ initialId?: string }> = ({ initialId }) => {
  const { currentUser, currentPermissions, isSupabaseMinistries } = usePlatform();
  const { showToast } = useToast();
  const {
    users,
    counts,
    isLoading,
    isFetching,
    error,
    refetch,
    validateUserStatus,
    isValidating,
  } = useSupabaseAdminUsers();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountStatus>('all');
  const [selectedUserId, setSelectedUserId] = useState<string>(initialId ?? '');
  const [confirmAction, setConfirmAction] = useState<PendingConfirmAction | null>(null);
  const [activeUserActionId, setActiveUserActionId] = useState<string | null>(null);
  const [rpcError, setRpcError] = useState<string | null>(null);

  if (!currentUser) return null;

  const filteredUsers = filterSupabaseAdminUsers(users, statusFilter, search);
  const inspectedUser =
    users.find((u) => u.userId === (selectedUserId || initialId)) ??
    filteredUsers[0] ??
    null;

  const executeStatusChange = async (
    target: SupabaseAdminUserRecord,
    nextStatus: AccountStatus
  ) => {
    setRpcError(null);
    setActiveUserActionId(target.userId);
    try {
      await validateUserStatus({ userId: target.userId, status: nextStatus });
      const msgMap: Record<AccountStatus, string> = {
        active: `Acceso aprobado para ${target.fullName}.`,
        rejected: `Solicitud de ${target.fullName} marcada como rechazada.`,
        suspended: `Cuenta de ${target.fullName} suspendida.`,
        pending: `Cuenta de ${target.fullName} devuelta a estado pendiente.`,
      };
      showToast(msgMap[nextStatus], nextStatus === 'active' ? 'success' : 'info');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar el estado del usuario en Supabase.';
      setRpcError(message);
      showToast(message, 'error');
    } finally {
      setActiveUserActionId(null);
    }
  };

  const filterTabs: Array<{
    key: 'all' | AccountStatus;
    label: string;
    count: number;
  }> = [
    { key: 'all', label: 'Todos', count: counts.all },
    { key: 'pending', label: 'Pendientes', count: counts.pending },
    { key: 'active', label: 'Activos', count: counts.active },
    { key: 'suspended', label: 'Suspendidos', count: counts.suspended },
    { key: 'rejected', label: 'Rechazados', count: counts.rejected },
  ];

  const isSelf = inspectedUser?.userId === currentUser.id;
  const isRowBusy = (userId: string) => isValidating && activeUserActionId === userId;

  return (
    <AppShell
      title="Administración de usuarios"
      subtitle="Usuarios reales registrados en Iglesia Viña Los Ángeles (Supabase)"
      headerActions={
        <div className="flex flex-wrap items-center gap-gutter-sm">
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
            to="/admin/validaciones"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
          >
            <UserCheck className="w-4 h-4 text-light-warning dark:text-dark-warning" />
            <span>Pendientes ({counts.pending})</span>
          </Link>
          <Link
            to="/admin/permisos"
            className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
          >
            <Shield className="w-4 h-4" />
            <span>Permisos</span>
          </Link>
        </div>
      }
    >
      <div className="flex flex-col gap-gutter-md">
        {rpcError && (
          <div
            role="alert"
            className="rounded-xl border border-light-error bg-light-error-container/35 dark:bg-dark-error-container/35 p-gutter-md flex items-start justify-between gap-gutter-sm"
          >
            <div className="flex items-start gap-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-light-error dark:text-dark-error" />
              <span>{rpcError}</span>
            </div>
            <button
              type="button"
              onClick={() => setRpcError(null)}
              className="text-label-sm font-label underline shrink-0"
            >
              Ocultar
            </button>
          </div>
        )}

        {/* Tabs de estado con contadores reales */}
        <div className="flex flex-wrap items-center gap-gutter-xs">
          {filterTabs.map((tab) => {
            const active = statusFilter === tab.key;
            const hasPendingHighlight = tab.key === 'pending' && tab.count > 0 && !active;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded-lg border font-label text-label-md transition-colors ${
                  active
                    ? 'border-light-primary bg-light-primary text-light-on-primary'
                    : hasPendingHighlight
                    ? 'border-light-warning bg-light-warning-container/40 text-light-on-warning-container dark:bg-dark-warning-container/40 dark:text-dark-on-warning-container'
                    : 'border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-label-sm tabular-nums ${
                    active
                      ? 'bg-black/15 text-light-on-primary'
                      : 'bg-light-surface-subtle dark:bg-dark-surface text-light-on-surface-muted dark:text-dark-on-surface-muted'
                  }`}
                >
                  {isLoading ? '—' : tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start">
          {/* Directorio real */}
          <div className="lg:col-span-2 flex flex-col gap-gutter-md">
            <div className="relative">
              <Search className="w-4 h-4 text-light-on-surface-muted dark:text-dark-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nombre completo o correo electrónico..."
                className="w-full rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated pl-9 pr-gutter-sm py-gutter-xs text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </div>

            {isLoading ? (
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center">
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Consultando usuarios reales en Supabase...
                </p>
              </div>
            ) : error ? (
              <div className="rounded-xl border border-light-error bg-light-error-container/25 dark:bg-dark-error-container/25 p-gutter-lg flex flex-col gap-gutter-sm">
                <div className="flex items-start gap-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-light-error dark:text-dark-error" />
                  <div>
                    <p className="font-title text-title-md">
                      Error al consultar los usuarios reales
                    </p>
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
                icon={<Users className="w-5 h-5" />}
                title="No hay usuarios registrados en la organización"
                description="Supabase devolvió una lista vacía para Iglesia Viña Los Ángeles. Los nuevos registros aparecerán aquí automáticamente."
              />
            ) : filteredUsers.length === 0 ? (
              <EmptyState
                icon={<Search className="w-5 h-5" />}
                title="Sin coincidencias para el filtro aplicado"
                description="Prueba limpiando el texto de búsqueda o cambiando la pestaña de estado."
                action={
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setStatusFilter('all');
                    }}
                    className="px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
                  >
                    Mostrar todos ({counts.all})
                  </button>
                }
              />
            ) : (
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-light-surface-subtle dark:bg-dark-surface border-b border-light-outline dark:border-dark-outline">
                    <tr>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                        Usuario
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                        Permisos
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                        Registro
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                        Estado
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                    {filteredUsers.map((u) => {
                      const isSelected = inspectedUser?.userId === u.userId;
                      const isPending = u.status === 'pending';
                      const permissionLabels =
                        u.permissions.length > 0
                          ? Array.from(
                              new Set(
                                u.permissions.map((p) =>
                                  formatSupabasePermissionLabel(p.permission)
                                )
                              )
                            )
                          : ['Servidor'];

                      return (
                        <tr
                          key={u.userId}
                          onClick={() => setSelectedUserId(u.userId)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-light-primary-container/25 dark:bg-dark-primary-container/25'
                              : isPending
                              ? 'bg-light-warning-container/20 dark:bg-dark-warning-container/15 hover:bg-light-warning-container/35 dark:hover:bg-dark-warning-container/25'
                              : 'hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50'
                          }`}
                        >
                          <td className="px-gutter-md py-gutter-sm">
                            <div className="flex items-center gap-gutter-sm">
                              <UserAvatar fullName={u.fullName} avatarUrl={u.avatarUrl} />
                              <div className="min-w-0">
                                <span className="font-title text-title-md block truncate">
                                  {u.fullName}
                                </span>
                                <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block truncate">
                                  {u.email}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="px-gutter-md py-gutter-sm text-label-md text-light-on-surface dark:text-dark-on-surface">
                            {permissionLabels.join(' · ')}
                          </td>
                          <td className="px-gutter-md py-gutter-sm text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted whitespace-nowrap tabular-nums">
                            {formatTimestampSantiago(u.membershipCreatedAt)}
                          </td>
                          <td className="px-gutter-md py-gutter-sm">
                            <div className="flex items-center gap-2">
                              <AccountStatusBadge status={u.status} />
                              {isPending && (
                                <button
                                  type="button"
                                  disabled={isRowBusy(u.userId)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void executeStatusChange(u, 'active');
                                  }}
                                  className="px-2 py-0.5 rounded bg-light-primary text-light-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                                >
                                  {isRowBusy(u.userId) ? '...' : 'Aprobar'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Panel detalle usuario real */}
          <aside className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            {inspectedUser ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <UserAvatar
                      fullName={inspectedUser.fullName}
                      avatarUrl={inspectedUser.avatarUrl}
                      sizeClass="w-11 h-11"
                      textClass="text-title-md"
                    />
                    <div className="min-w-0">
                      <h2 className="font-headline text-headline-md truncate">
                        {inspectedUser.fullName}
                      </h2>
                      <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">
                        {inspectedUser.email}
                      </p>
                    </div>
                  </div>
                  <AccountStatusBadge status={inspectedUser.status} />
                </div>

                <dl className="grid grid-cols-1 gap-gutter-xs rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface/60 p-gutter-sm text-label-md">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
                      Fecha de registro
                    </dt>
                    <dd className="tabular-nums font-label">
                      {formatTimestampSantiago(inspectedUser.membershipCreatedAt)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
                      Validado el
                    </dt>
                    <dd className="tabular-nums font-label">
                      {inspectedUser.validatedAt
                        ? formatTimestampSantiago(inspectedUser.validatedAt)
                        : 'Aún sin validar'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
                      Estado actual
                    </dt>
                    <dd className="font-label">{STATUS_LABELS_ES[inspectedUser.status]}</dd>
                  </div>
                </dl>

                {inspectedUser.status === 'active' && isSupabaseMinistries &&
                  isGeneralAdmin(currentUser, currentPermissions) && (
                    <ParticipationManager key={inspectedUser.userId} user={inspectedUser} />
                  )}

                {/* Acciones de validación vía RPC vc_validate_user */}
                <div className="flex flex-col gap-gutter-xs">
                  <h3 className="font-title text-title-md">Gestión de acceso</h3>
                  <div className="flex flex-wrap gap-gutter-xs">
                    {inspectedUser.status !== 'active' && (
                      <button
                        type="button"
                        disabled={isRowBusy(inspectedUser.userId)}
                        onClick={() => void executeStatusChange(inspectedUser, 'active')}
                        className="inline-flex items-center gap-1 px-gutter-sm py-1.5 rounded bg-light-primary text-light-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>
                          {inspectedUser.status === 'suspended'
                            ? 'Reactivar acceso'
                            : 'Aprobar acceso'}
                        </span>
                      </button>
                    )}

                    {!isSelf && inspectedUser.status !== 'suspended' && (
                      <button
                        type="button"
                        disabled={isRowBusy(inspectedUser.userId)}
                        onClick={() =>
                          setConfirmAction({
                            user: inspectedUser,
                            nextStatus: 'suspended',
                          })
                        }
                        className="inline-flex items-center gap-1 px-gutter-sm py-1.5 rounded border border-light-error text-light-error dark:text-dark-error font-label text-label-sm hover:bg-light-error-container/30 disabled:opacity-50"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>Suspender</span>
                      </button>
                    )}

                    {!isSelf && inspectedUser.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={isRowBusy(inspectedUser.userId)}
                        onClick={() =>
                          setConfirmAction({
                            user: inspectedUser,
                            nextStatus: 'rejected',
                          })
                        }
                        className="inline-flex items-center gap-1 px-gutter-sm py-1.5 rounded border border-light-outline-strong dark:border-dark-outline-strong text-light-on-surface dark:text-dark-on-surface font-label text-label-sm hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Rechazar</span>
                      </button>
                    )}

                    {!isSelf && inspectedUser.status !== 'pending' && (
                      <button
                        type="button"
                        disabled={isRowBusy(inspectedUser.userId)}
                        onClick={() => void executeStatusChange(inspectedUser, 'pending')}
                        className="inline-flex items-center gap-1 px-gutter-sm py-1.5 rounded border border-light-outline-strong dark:border-dark-outline-strong text-light-on-surface-muted dark:text-dark-on-surface-muted font-label text-label-sm hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Devolver a pendiente</span>
                      </button>
                    )}
                  </div>
                  {isSelf && (
                    <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                      Esta es tu cuenta de administrador actual; no puedes suspenderla ni rechazarla desde aquí.
                    </p>
                  )}
                </div>

                {/* Permisos reales en Supabase (solo lectura) */}
                <div className="border-t border-light-outline dark:border-dark-outline pt-gutter-sm flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-title text-title-md">Permisos actuales</h3>
                    <Link
                      to={`/admin/permisos?profileId=${inspectedUser.userId}`}
                      className="inline-flex items-center gap-1 text-label-sm font-label text-light-primary hover:underline"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      <span>Ver detalle</span>
                    </Link>
                  </div>

                  {inspectedUser.permissions.length === 0 ? (
                    <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm">
                      Servidor común (sin permisos administrativos asignados en Supabase).
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-gutter-xs">
                      {inspectedUser.permissions.map((perm) => (
                        <li
                          key={perm.id}
                          className="p-gutter-sm rounded-lg border border-light-outline dark:border-dark-outline flex flex-col gap-0.5"
                        >
                          <span className="font-title text-title-md">
                            {formatSupabasePermissionLabel(perm.permission)}
                          </span>
                          <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            Rol: {perm.permission} · Asignado:{' '}
                            {formatTimestampSantiago(perm.created_at)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    Los módulos de ministerios y equipos aún operan en demostración; la asignación granular de ministerios se habilitará cuando se conecten a Supabase.
                  </p>
                </div>
              </>
            ) : (
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Selecciona un usuario real de la lista para revisar su estado de membresía, permisos y opciones de validación.
              </p>
            )}
          </aside>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.nextStatus === 'rejected'
            ? `Rechazar acceso de ${confirmAction?.user.fullName ?? ''}`
            : `Suspender cuenta de ${confirmAction?.user.fullName ?? ''}`
        }
        description={
          confirmAction?.nextStatus === 'rejected'
            ? 'La persona quedará bloqueada en la pantalla de acceso rechazado y no podrá ingresar a la plataforma.'
            : 'La persona perderá temporalmente el acceso a Viña Connect hasta que un administrador reactive su cuenta.'
        }
        confirmLabel={
          confirmAction?.nextStatus === 'rejected' ? 'Confirmar rechazo' : 'Suspender cuenta'
        }
        destructive
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          if (confirmAction) {
            await executeStatusChange(confirmAction.user, confirmAction.nextStatus);
          }
          setConfirmAction(null);
        }}
      />
    </AppShell>
  );
};

export const UsersAdminPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { db, currentUser, isSupabaseUsers, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountStatus>('all');
  const [selectedUserId, setSelectedUserId] = useState<string>(id ?? '');
  const [suspendTarget, setSuspendTarget] = useState<Profile | null>(null);

  if (isSupabaseUsers) {
    return <SupabaseUsersAdminView initialId={id} />;
  }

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
                  <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">
                    Persona
                  </th>
                  <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">
                    Roles
                  </th>
                  <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">
                    Estado
                  </th>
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
                    onClick={() => void updateAccountStatus(inspectedProfile, 'active')}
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
                            onChange={() => void toggleMinistryMembership(inspectedProfile.id, m.id)}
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
                                    void toggleUserRole(inspectedProfile.id, m.id, r.id)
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
