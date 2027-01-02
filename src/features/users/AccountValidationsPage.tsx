import { interfaceMessage } from '../../lib/interfaceMessage';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  RefreshCw,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { toZonedTime } from 'date-fns-tz';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseAdminUsers } from '../../hooks/useSupabaseAdminUsers';
import { createUuid } from '../../lib/uuid';
import {
  formatSupabasePermissionLabel,
  type SupabaseAdminUserRecord,
} from '../../services/supabase/supabaseUsersService';
import type { Profile } from '../../types/domain';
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

interface PendingDecisionConfirm {
  user: SupabaseAdminUserRecord;
  nextStatus: 'rejected' | 'suspended';
}

const SupabaseAccountValidationsView: React.FC = () => {
  const { showToast } = useToast();
  const {
    users,
    isLoading,
    isFetching,
    error,
    refetch,
    validateUserStatus,
    isValidating,
  } = useSupabaseAdminUsers();

  const [confirmTarget, setConfirmTarget] = useState<PendingDecisionConfirm | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const pendingUsers = users.filter((u) => u.status === 'pending');

  const handleRpcDecision = async (
    target: SupabaseAdminUserRecord,
    nextStatus: 'active' | 'rejected' | 'suspended'
  ) => {
    setActionError(null);
    setBusyUserId(target.userId);
    try {
      await validateUserStatus({ userId: target.userId, status: nextStatus });
      const msgMap = {
        active: `Acceso validado para ${target.fullName}.`,
        rejected: `Solicitud de ${target.fullName} rechazada.`,
        suspended: `Cuenta de ${target.fullName} suspendida.`,
      };
      showToast(msgMap[nextStatus], nextStatus === 'active' ? 'success' : 'info');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo procesar la validación.';
      setActionError(msg);
      showToast(msg, 'error');
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <AppShell
      title="Validación de cuentas"
      subtitle={
        isLoading
          ? 'Cargando solicitudes reales...'
          : `${pendingUsers.length} persona(s) esperan confirmación de pertenencia a la iglesia`
      }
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
            <span>Directorio de usuarios</span>
          </Link>
        </div>
      }
      maxWidthClass="max-w-4xl"
    >
      <div className="flex flex-col gap-gutter-md">
        {actionError && (
          <div
            role="alert"
            className="rounded-xl border border-light-error bg-light-error-container/35 dark:bg-dark-error-container/35 p-gutter-md flex items-start justify-between gap-gutter-sm"
          >
            <div className="flex items-start gap-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-light-error dark:text-dark-error" />
              <span>{interfaceMessage(actionError)}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-label-sm font-label underline shrink-0"
            >
              Ocultar
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center">
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Cargando cuentas pendientes reales...
            </p>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-light-error bg-light-error-container/25 dark:bg-dark-error-container/25 p-gutter-lg flex flex-col gap-gutter-sm">
            <div className="flex items-start gap-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-light-error dark:text-dark-error" />
              <div>
                <p className="font-title text-title-md">Error al consultar cuentas pendientes</p>
                <p className="mt-1">{interfaceMessage(error.message)}</p>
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
        ) : pendingUsers.length === 0 ? (
          <EmptyState
            icon={<UserCheck className="w-5 h-5" />}
            title="No hay cuentas pendientes de validación"
            description="Todas las personas registradas para Iglesia Viña Los Ángeles ya fueron revisadas."
          />
        ) : (
          <div className="flex flex-col gap-gutter-md">
            {pendingUsers.map((u) => {
              const rowBusy = isValidating && busyUserId === u.userId;
              const permLabels =
                u.permissions.length > 0
                  ? Array.from(
                      new Set(
                        u.permissions.map((p) => formatSupabasePermissionLabel(p.permission))
                      )
                    ).join(' · ')
                  : 'Servidor';
              return (
                <article
                  key={u.userId}
                  className="rounded-xl border border-light-warning/50 bg-light-warning-container/15 dark:bg-dark-warning-container/15 p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md"
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <UserAvatar
                      fullName={u.fullName}
                      avatarUrl={u.avatarUrl}
                      sizeClass="w-11 h-11"
                      textClass="text-title-md"
                    />
                    <div className="min-w-0">
                      <h2 className="font-title text-title-lg truncate">{u.fullName}</h2>
                      <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">
                        {u.email}
                      </p>
                      <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted mt-0.5">
                        Registrado: {formatTimestampSantiago(u.membershipCreatedAt)} · Rol:{' '}
                        {permLabels}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-gutter-xs">
                    <button
                      type="button"
                      disabled={rowBusy}
                      onClick={() =>
                        setConfirmTarget({ user: u, nextStatus: 'suspended' })
                      }
                      className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-error text-light-error dark:text-dark-error font-label text-label-md hover:bg-light-error-container/30 disabled:opacity-50"
                    >
                      <UserX className="w-4 h-4" />
                      <span>Suspender</span>
                    </button>
                    <button
                      type="button"
                      disabled={rowBusy}
                      onClick={() =>
                        setConfirmTarget({ user: u, nextStatus: 'rejected' })
                      }
                      className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
                    >
                      <X className="w-4 h-4" />
                      <span>Rechazar</span>
                    </button>
                    <button
                      type="button"
                      disabled={rowBusy}
                      onClick={() => void handleRpcDecision(u, 'active')}
                      className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
                    >
                      <Check className="w-4 h-4" />
                      <span>{rowBusy ? 'Procesando...' : 'Validar acceso'}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.nextStatus === 'suspended'
            ? `Suspender cuenta de ${confirmTarget?.user.fullName ?? ''}`
            : `Rechazar cuenta de ${confirmTarget?.user.fullName ?? ''}`
        }
        description={
          confirmTarget?.nextStatus === 'suspended'
            ? 'La persona no podrá ingresar a la plataforma hasta ser reactivada por un administrador.'
            : 'La persona no podrá ingresar a los calendarios ni ministerios de la iglesia.'
        }
        confirmLabel={
          confirmTarget?.nextStatus === 'suspended' ? 'Suspender cuenta' : 'Rechazar acceso'
        }
        destructive
        onCancel={() => setConfirmTarget(null)}
        onConfirm={async () => {
          if (confirmTarget) {
            await handleRpcDecision(confirmTarget.user, confirmTarget.nextStatus);
          }
          setConfirmTarget(null);
        }}
      />
    </AppShell>
  );
};

export const AccountValidationsPage: React.FC = () => {
  const { db, currentUser, isSupabaseUsers, updateDatabase } = usePlatform();
  const { showToast } = useToast();
  const [rejectTarget, setRejectTarget] = useState<Profile | null>(null);

  if (isSupabaseUsers) {
    return <SupabaseAccountValidationsView />;
  }

  if (!db || !currentUser) return null;

  const pendingProfiles = db.profiles.filter((p) => p.account_status === 'pending');

  const handleDecision = async (profile: Profile, approve: boolean) => {
    const nowIso = new Date().toISOString();
    const nextStatus = approve ? 'active' : 'rejected';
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
              validated_by: currentUser.id,
              validated_at: nowIso,
              updated_at: nowIso,
            }
          : m
      ),
      auditLogs: [
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          actor_profile_id: currentUser.id,
          action: approve ? 'APPROVE_ACCOUNT' : 'REJECT_ACCOUNT',
          entity_type: 'profile',
          entity_id: profile.id,
          summary: `${approve ? 'Validó' : 'Rechazó'} el registro de ${profile.full_name}.`,
          created_at: nowIso,
        },
        ...prev.auditLogs,
      ],
    }));
    showToast(
      approve
        ? `Acceso validado para ${profile.full_name}.`
        : `Solicitud de ${profile.full_name} rechazada.`,
      approve ? 'success' : 'info'
    );
  };

  return (
    <AppShell
      title="Validación de cuentas"
      subtitle={`${pendingProfiles.length} persona(s) esperan confirmación de pertenencia a la iglesia`}
      headerActions={
        <Link
          to="/admin/usuarios"
          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Directorio de usuarios</span>
        </Link>
      }
      maxWidthClass="max-w-4xl"
    >
      {pendingProfiles.length === 0 ? (
        <EmptyState
          icon={<UserCheck className="w-5 h-5" />}
          title="No hay cuentas pendientes de validación"
          description="Todas las personas registradas ya fueron revisadas."
        />
      ) : (
        <div className="flex flex-col gap-gutter-md">
          {pendingProfiles.map((p) => (
            <article
              key={p.id}
              className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md"
            >
              <div>
                <h2 className="font-title text-title-lg">{p.full_name}</h2>
                <p className="text-body-md text-light-on-surface-muted">{p.email}</p>
              </div>
              <div className="flex items-center gap-gutter-sm">
                <button
                  type="button"
                  onClick={() => setRejectTarget(p)}
                  className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
                >
                  <X className="w-4 h-4" />
                  <span>Rechazar</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDecision(p, true)}
                  className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
                >
                  <Check className="w-4 h-4" />
                  <span>Validar acceso</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(rejectTarget)}
        title={`Rechazar cuenta de ${rejectTarget?.full_name ?? ''}`}
        description="La persona no podrá ingresar a los calendarios ni ministerios de la iglesia."
        confirmLabel="Rechazar acceso"
        destructive
        onCancel={() => setRejectTarget(null)}
        onConfirm={async () => {
          if (rejectTarget) {
            await handleDecision(rejectTarget, false);
          }
          setRejectTarget(null);
        }}
      />
    </AppShell>
  );
};
