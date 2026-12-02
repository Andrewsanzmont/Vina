import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CalendarPlus, Plus, RefreshCw, Repeat, ShieldAlert, Users } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { PlanningStatusBadge } from '../../components/ui/StatusBadge';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseAdminUsers } from '../../hooks/useSupabaseAdminUsers';
import { doesAvailabilityBlockInterval } from '../../services/conflictEngine';
import { formatDateShortEs, getTodayLocalSantiago } from '../../utils/datetime';
import type { PlanningStatus } from '../../types/domain';

export const AdminDashboardPage: React.FC = () => {
  const { db, currentUser, isSupabaseUsers, updateDatabase } = usePlatform();
  const { showToast } = useToast();
  const {
    users: supabaseUsers,
    counts: supabaseCounts,
    isLoading: supabaseUsersLoading,
    error: supabaseUsersError,
    refetch: refetchSupabaseUsers,
    validateUserStatus,
    isValidating,
  } = useSupabaseAdminUsers();
  const [validatingUserId, setValidatingUserId] = useState<string | null>(null);

  if (!db || !currentUser) return null;

  const todayLocal = getTodayLocalSantiago();
  const activeMinistries = db.ministries.filter((m) => m.status === 'active');
  const demoActiveServers = db.profiles.filter((p) => p.account_status === 'active');
  const demoPendingAccounts = db.profiles.filter((p) => p.account_status === 'pending');

  const activeUsersCount = isSupabaseUsers ? supabaseCounts.active : demoActiveServers.length;
  const pendingUsersCount = isSupabaseUsers ? supabaseCounts.pending : demoPendingAccounts.length;
  const supabasePendingUsers = supabaseUsers.filter((u) => u.status === 'pending');

  const upcomingEvents = db.events
    .filter((e) => e.status === 'scheduled' && e.date_local >= todayLocal)
    .sort((a, b) => a.starts_at_utc.localeCompare(b.starts_at_utc));

  // Vacantes globales en eventos próximos
  let totalVacancies = 0;
  for (const ev of upcomingEvents) {
    for (const req of db.eventRequirements) {
      if (req.event_id !== ev.id) continue;
      const filled = db.assignments.filter(
        (a) =>
          a.event_id === ev.id &&
          a.ministry_id === req.ministry_id &&
          a.service_role_id === req.service_role_id &&
          a.profile_id !== null &&
          a.confirmation_status !== 'cancelled' &&
          a.confirmation_status !== 'rejected'
      ).length;
      if (filled < req.required_count) {
        totalVacancies += req.required_count - filled;
      }
    }
  }

  // Conflictos globales por indisponibilidad
  const globalConflicts = db.assignments.filter((a) => {
    if (!a.profile_id || a.confirmation_status === 'cancelled' || a.confirmation_status === 'rejected') {
      return false;
    }
    const ev = upcomingEvents.find((e) => e.id === a.event_id);
    if (!ev) return false;
    return db.availabilities
      .filter((av) => av.profile_id === a.profile_id)
      .some((av) =>
        doesAvailabilityBlockInterval(av, ev.date_local, a.arrival_at_utc, a.ends_at_utc)
      );
  }).length;

  const getCellStatus = (eventId: string, ministryId: string): PlanningStatus => {
    const rev = db.planningRevisions.find(
      (r) => r.event_id === eventId && r.ministry_id === ministryId
    );
    const cellAssignments = db.assignments.filter(
      (a) =>
        a.event_id === eventId &&
        a.ministry_id === ministryId &&
        a.confirmation_status !== 'cancelled'
    );
    if (cellAssignments.some((a) => !a.is_draft && a.has_unpublished_changes)) {
      return 'draft_with_pending_changes';
    }
    if (rev?.status) return rev.status;
    if (cellAssignments.some((a) => !a.is_draft)) return 'published';
    if (cellAssignments.some((a) => a.profile_id !== null)) return 'draft';
    return 'unplanned';
  };

  const handleQuickValidate = async (profileId: string) => {
    if (isSupabaseUsers) {
      setValidatingUserId(profileId);
      try {
        await validateUserStatus({ userId: profileId, status: 'active' });
        showToast('Cuenta validada en Supabase. La persona ya puede ingresar.', 'success');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'No se pudo validar la cuenta.',
          'error'
        );
      } finally {
        setValidatingUserId(null);
      }
      return;
    }

    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === profileId ? { ...p, account_status: 'active', updated_at: nowIso } : p
      ),
      organizationMemberships: prev.organizationMemberships.map((m) =>
        m.profile_id === profileId
          ? {
              ...m,
              status: 'active',
              validated_by: currentUser.id,
              validated_at: nowIso,
              updated_at: nowIso,
            }
          : m
      ),
      auditLogs: [
        {
          id: crypto.randomUUID(),
          organization_id: prev.organization.id,
          actor_profile_id: currentUser.id,
          action: 'VALIDATE_ACCOUNT',
          entity_type: 'profile',
          entity_id: profileId,
          summary: `Validó el acceso de ${prev.profiles.find((p) => p.id === profileId)?.full_name ?? 'usuario'}.`,
          created_at: nowIso,
        },
        ...prev.auditLogs,
      ],
    }));
    showToast('Cuenta validada. La persona ya puede acceder a la plataforma.', 'success');
  };

  return (
    <AppShell
      title="Panel general"
      subtitle={`${db.organization.name} · Estado operativo consolidado`}
      headerActions={
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <Link
            to="/ministerios/nuevo"
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo ministerio</span>
          </Link>
          <Link
            to="/eventos/recurrentes"
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
          >
            <Repeat className="w-4 h-4" />
            <span>Serie recurrente</span>
          </Link>
          <Link
            to="/eventos/nuevo"
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>Crear evento</span>
          </Link>
        </div>
      }
    >
      <div className="flex flex-col gap-gutter-lg">
        {/* KPI Strip (calculado dinámicamente) */}
        <section className="grid grid-cols-2 lg:grid-cols-5 gap-gutter-md">
          <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Ministerios activos
            </span>
            <span className="font-headline text-headline-lg tabular-nums">
              {activeMinistries.length}
            </span>
            <Link to="/ministerios" className="font-label text-label-sm text-light-primary hover:underline">
              Ver listado
            </Link>
          </article>

          <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              {isSupabaseUsers ? 'Usuarios activos' : 'Servidores activos'}
            </span>
            <span className="font-headline text-headline-lg tabular-nums">
              {isSupabaseUsers && supabaseUsersLoading ? '—' : activeUsersCount}
            </span>
            <Link to="/admin/usuarios" className="font-label text-label-sm text-light-primary hover:underline">
              Directorio
            </Link>
          </article>

          <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Por validar
            </span>
            <span
              className={`font-headline text-headline-lg tabular-nums ${
                pendingUsersCount > 0 ? 'text-light-warning dark:text-dark-warning' : ''
              }`}
            >
              {isSupabaseUsers && supabaseUsersLoading ? '—' : pendingUsersCount}
            </span>
            <Link
              to="/admin/validaciones"
              className="font-label text-label-sm text-light-on-primary-container dark:text-dark-on-primary-container hover:underline"
            >
              Revisar cuentas
            </Link>
          </article>

          <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Vacantes abiertas
            </span>
            <span className="font-headline text-headline-lg tabular-nums text-light-warning dark:text-dark-warning">
              {totalVacancies}
            </span>
            <Link to="/planificacion" className="font-label text-label-sm text-light-primary hover:underline">
              Planificador
            </Link>
          </article>

          <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs col-span-2 lg:col-span-1">
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Conflictos globales
            </span>
            <span
              className={`font-headline text-headline-lg tabular-nums ${
                globalConflicts > 0
                  ? 'text-light-error dark:text-dark-error'
                  : 'text-light-success dark:text-dark-success'
              }`}
            >
              {globalConflicts}
            </span>
            <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Solapamientos e indisponibilidad
            </span>
          </article>
        </section>

        {/* Matriz de cobertura Eventos × Ministerios */}
        <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div>
              <h2 className="font-title text-title-lg">Estado de cobertura por reunión</h2>
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Próximas reuniones × ministerios activos
              </p>
            </div>
            <Link
              to="/eventos"
              className="font-label text-label-md text-light-primary hover:underline"
            >
              Ver todos los eventos ({upcomingEvents.length})
            </Link>
          </div>

          {activeMinistries.length === 0 ? (
            <EmptyState
              title="Aún no hay ministerios configurados"
              description="La organización está en cero ministerios. Crea el primer ministerio para comenzar a planificar equipos y turnos."
              action={
                <Link
                  to="/ministerios/nuevo"
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
                >
                  <Plus className="w-4 h-4" />
                  <span>Crear primer ministerio</span>
                </Link>
              }
            />
          ) : upcomingEvents.length === 0 ? (
            <EmptyState
              title="No hay eventos futuros programados"
              description="Crea una reunión puntual o una serie recurrente (ej. todos los domingos del año) para comenzar."
              action={
                <Link
                  to="/eventos/recurrentes"
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
                >
                  Crear serie recurrente
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-light-outline dark:border-dark-outline">
                    <th className="py-gutter-sm pr-gutter-md font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                      Reunión
                    </th>
                    {activeMinistries.map((m) => (
                      <th
                        key={m.id}
                        className="py-gutter-sm px-gutter-sm font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted"
                      >
                        {m.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                  {upcomingEvents.slice(0, 6).map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-gutter-sm pr-gutter-md">
                        <Link
                          to={`/eventos/${ev.id}`}
                          className="font-title text-title-md hover:text-light-primary block"
                        >
                          {ev.title}
                        </Link>
                        <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                          {formatDateShortEs(ev.date_local)} · {ev.start_time_local}
                        </span>
                      </td>
                      {activeMinistries.map((m) => {
                        const status = getCellStatus(ev.id, m.id);
                        return (
                          <td key={m.id} className="py-gutter-sm px-gutter-sm">
                            <Link to={`/planificacion/${ev.id}?ministryId=${m.id}`}>
                              <PlanningStatusBadge status={status} />
                            </Link>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Pendientes de validación + accesos rápidos */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-start">
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-title text-title-lg">Cuentas pendientes de validación</h2>
                {isSupabaseUsers && (
                  <span className="px-2 py-0.5 rounded bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container font-label text-label-sm">
                    Supabase
                  </span>
                )}
              </div>
              <Link
                to="/admin/validaciones"
                className="font-label text-label-md text-light-primary hover:underline"
              >
                Ver todas
              </Link>
            </div>

            {isSupabaseUsers ? (
              supabaseUsersLoading ? (
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Consultando cuentas reales en Supabase...
                </p>
              ) : supabaseUsersError ? (
                <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm flex flex-col gap-2 text-label-md">
                  <div className="flex items-start gap-2 text-light-on-error-container dark:text-dark-on-error-container">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-light-error" />
                    <span>{supabaseUsersError.message}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refetchSupabaseUsers()}
                    className="self-start inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reintentar</span>
                  </button>
                </div>
              ) : supabasePendingUsers.length === 0 ? (
                <div className="flex items-center gap-gutter-sm text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  <Users className="w-4 h-4" />
                  <span>No hay registros pendientes por validar en Supabase.</span>
                </div>
              ) : (
                <div className="flex flex-col gap-gutter-sm">
                  {supabasePendingUsers.slice(0, 4).map((u) => (
                    <div
                      key={u.userId}
                      className="p-gutter-sm rounded-lg border border-light-warning/40 bg-light-warning-container/20 dark:bg-dark-warning-container/20 flex flex-wrap items-center justify-between gap-gutter-sm"
                    >
                      <div>
                        <p className="font-title text-title-md">{u.fullName}</p>
                        <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                          {u.email}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isValidating && validatingUserId === u.userId}
                        onClick={() => void handleQuickValidate(u.userId)}
                        className="px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                      >
                        {isValidating && validatingUserId === u.userId
                          ? 'Validando...'
                          : 'Validar acceso'}
                      </button>
                    </div>
                  ))}
                </div>
              )
            ) : demoPendingAccounts.length === 0 ? (
              <div className="flex items-center gap-gutter-sm text-body-md text-light-on-surface-muted">
                <Users className="w-4 h-4" />
                <span>No hay registros pendientes por validar.</span>
              </div>
            ) : (
              <div className="flex flex-col gap-gutter-sm">
                {demoPendingAccounts.slice(0, 4).map((p) => (
                  <div
                    key={p.id}
                    className="p-gutter-sm rounded-lg border border-light-outline dark:border-dark-outline flex flex-wrap items-center justify-between gap-gutter-sm"
                  >
                    <div>
                      <p className="font-title text-title-md">{p.full_name}</p>
                      <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                        {p.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleQuickValidate(p.id)}
                      className="px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-sm hover:opacity-90"
                    >
                      Validar acceso
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-title text-title-lg">Gobierno y auditoría</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <Link
                to="/admin/permisos"
                className="p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline hover:border-light-primary"
              >
                <p className="font-title text-title-md">Permisos acumulables</p>
                <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Administradores, líderes y jefes de equipo
                </p>
              </Link>
              <Link
                to="/admin/configuracion"
                className="p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline hover:border-light-primary"
              >
                <p className="font-title text-title-md">Reglas y compatibilidad</p>
                <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Día límite, sobrecarga y funciones compatibles
                </p>
              </Link>
              <Link
                to="/admin/auditoria"
                className="p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline hover:border-light-primary sm:col-span-2 flex items-center justify-between"
              >
                <div>
                  <p className="font-title text-title-md">Registro de auditoría</p>
                  <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    {db.auditLogs.length} eventos registrados recientemente
                  </p>
                </div>
                <ShieldAlert className="w-4 h-4 text-light-on-surface-muted" />
              </Link>
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
};
