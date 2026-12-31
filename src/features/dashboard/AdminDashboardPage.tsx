import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  CalendarPlus,
  Plus,
  RefreshCw,
  Repeat,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { PlanningStatusBadge } from '../../components/ui/StatusBadge';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseAdminUsers } from '../../hooks/useSupabaseAdminUsers';
import { useSupabaseEvents } from '../../hooks/useSupabaseEvents';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { useSupabaseNotificationStats } from '../../hooks/useSupabaseNotifications';
import { useSupabaseLeaderOperationalSnapshot } from '../../hooks/useSupabaseReplacements';
import { useSupabaseOrganizationSettingsReadOnly } from '../../hooks/useSupabaseSettings';
import { MAIN_ORGANIZATION_NAME } from '../../lib/env';
import { doesAvailabilityBlockInterval } from '../../services/conflictEngine';
import { formatSupabaseEventLocalTimes } from '../../services/supabase/supabaseEventsService';
import type { PlanningStatus } from '../../types/domain';
import { formatDateShortEs, getTodayLocalSantiago } from '../../utils/datetime';

export const AdminDashboardPage: React.FC = () => {
  const {
    db,
    currentUser,
    isSupabaseAuth,
    isSupabaseUsers,
    isSupabaseMinistries,
    isSupabaseEvents,
    isSupabasePlanning,
    isSupabaseServices,
    isSupabaseSettings,
    isSupabaseNotifications,
    updateDatabase,
  } = usePlatform();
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
  const {
    ministries: sbMinistries,
    isLoading: sbMinistriesLoading,
    error: sbMinistriesError,
  } = useSupabaseMinistries();
  const {
    events: sbEvents,
    eventMinistries: sbEventMinistries,
    isLoading: sbEventsLoading,
    error: sbEventsError,
  } = useSupabaseEvents();
  const {
    snapshot: sbLeaderOps,
    isLoading: sbLeaderOpsLoading,
    error: sbLeaderOpsError,
  } = useSupabaseLeaderOperationalSnapshot();
  const { settings: sbOrgSettings } = useSupabaseOrganizationSettingsReadOnly();
  const {
    stats: sbNotifStats,
    isLoading: sbNotifStatsLoading,
    error: sbNotifStatsError,
  } = useSupabaseNotificationStats();
  const [validatingUserId, setValidatingUserId] = useState<string | null>(null);

  if (!currentUser || (!isSupabaseAuth && !db)) return null;

  const todayLocal = getTodayLocalSantiago();
  const organizationName = isSupabaseAuth
    ? MAIN_ORGANIZATION_NAME
    : db?.organization.name ?? MAIN_ORGANIZATION_NAME;

  const activeMinistries = isSupabaseMinistries
    ? sbMinistries.filter((m) => m.status === 'active')
    : !isSupabaseAuth && db
    ? db.ministries.filter((m) => m.status === 'active')
    : [];

  const demoActiveServers = !isSupabaseAuth && db
    ? db.profiles.filter((p) => p.account_status === 'active')
    : [];
  const demoPendingAccounts = !isSupabaseAuth && db
    ? db.profiles.filter((p) => p.account_status === 'pending')
    : [];

  const activeUsersCount = isSupabaseUsers ? supabaseCounts.active : demoActiveServers.length;
  const pendingUsersCount = isSupabaseUsers ? supabaseCounts.pending : demoPendingAccounts.length;
  const supabasePendingUsers = supabaseUsers.filter((u) => u.status === 'pending');

  const sbUpcomingEvents = isSupabaseEvents
    ? sbEvents
        .map((ev) => ({ raw: ev, local: formatSupabaseEventLocalTimes(ev) }))
        .filter(({ raw, local }) => raw.status === 'scheduled' && local.dateLocal >= todayLocal)
    : [];

  const upcomingEvents =
    !isSupabaseAuth && !isSupabaseEvents && db
      ? db.events
          .filter((e) => e.status === 'scheduled' && e.date_local >= todayLocal)
          .sort((a, b) => a.starts_at_utc.localeCompare(b.starts_at_utc))
      : [];

  // Vacantes globales en eventos próximos (solo en modo demo completo)
  let totalVacancies = 0;
  if (!isSupabaseAuth && db) {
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
  }

  // Conflictos globales por indisponibilidad (solo en modo demo completo)
  const globalConflicts =
    !isSupabaseAuth && db
      ? db.assignments.filter((a) => {
          if (
            !a.profile_id ||
            a.confirmation_status === 'cancelled' ||
            a.confirmation_status === 'rejected'
          ) {
            return false;
          }
          const ev = upcomingEvents.find((e) => e.id === a.event_id);
          if (!ev) return false;
          return db.availabilities
            .filter((av) => av.profile_id === a.profile_id)
            .some((av) =>
              doesAvailabilityBlockInterval(av, ev.date_local, a.arrival_at_utc, a.ends_at_utc)
            );
        }).length
      : 0;

  const getCellStatus = (eventId: string, ministryId: string): PlanningStatus => {
    if (!db) return 'unplanned';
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
          summary: `Validó el acceso de ${
            prev.profiles.find((p) => p.id === profileId)?.full_name ?? 'usuario'
          }.`,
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
      subtitle={`${organizationName} · Estado operativo consolidado`}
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
        {(sbMinistriesError || sbLeaderOpsError) && (
          <div
            role="alert"
            className="rounded-xl border border-light-error bg-light-error-container/30 dark:bg-dark-error-container/20 p-gutter-md flex flex-col gap-1 text-body-md text-light-on-error-container dark:text-dark-on-error-container"
          >
            {sbMinistriesError && <p>{sbMinistriesError.message}</p>}
            {sbLeaderOpsError && <p>{sbLeaderOpsError.message}</p>}
          </div>
        )}

        {/* KPI Strip */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-gutter-md">
          <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Ministerios activos
            </span>
            <span className="font-headline text-headline-lg tabular-nums">
              {isSupabaseMinistries && (sbMinistriesLoading || sbMinistriesError)
                ? '—'
                : activeMinistries.length}
            </span>
            <Link
              to="/ministerios"
              className="font-label text-label-sm text-light-primary hover:underline"
            >
              Ver listado
            </Link>
          </article>

          <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              {isSupabaseUsers ? 'Usuarios activos' : 'Servidores activos'}
            </span>
            <span className="font-headline text-headline-lg tabular-nums">
              {isSupabaseUsers && (supabaseUsersLoading || supabaseUsersError)
                ? '—'
                : activeUsersCount}
            </span>
            <Link
              to="/admin/usuarios"
              className="font-label text-label-sm text-light-primary hover:underline"
            >
              Directorio
            </Link>
          </article>

          <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Por validar
            </span>
            <span
              className={`font-headline text-headline-lg tabular-nums ${
                !supabaseUsersError && pendingUsersCount > 0
                  ? 'text-light-warning dark:text-dark-warning'
                  : ''
              }`}
            >
              {isSupabaseUsers && (supabaseUsersLoading || supabaseUsersError)
                ? '—'
                : pendingUsersCount}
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
              Reuniones próximas
            </span>
            <span className="font-headline text-headline-lg tabular-nums">
              {isSupabaseEvents
                ? sbEventsLoading || sbEventsError
                  ? '—'
                  : sbUpcomingEvents.length
                : isSupabaseAuth
                ? '—'
                : upcomingEvents.length}
            </span>
            <Link
              to="/calendario"
              className="font-label text-label-sm text-light-primary hover:underline"
            >
              Calendario general
            </Link>
          </article>

          <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Vacantes abiertas
            </span>
            <span
              className={`font-headline text-headline-lg tabular-nums ${
                isSupabaseServices || !isSupabaseAuth
                  ? 'text-light-warning dark:text-dark-warning'
                  : 'text-light-on-surface-muted dark:text-dark-on-surface-muted'
              }`}
            >
              {isSupabaseServices
                ? sbLeaderOpsLoading || sbLeaderOpsError
                  ? '—'
                  : sbLeaderOps?.vacanciesCount ?? 0
                : isSupabaseAuth
                ? '—'
                : totalVacancies}
            </span>
            <Link
              to="/planificacion"
              className="font-label text-label-sm text-light-primary hover:underline"
            >
              {isSupabaseAuth && !isSupabasePlanning
                ? 'Módulo pendiente'
                : isSupabaseServices
                ? sbLeaderOpsError
                  ? 'Error al cargar métricas'
                  : `${sbLeaderOps?.pendingPlanningsCount ?? 0} planif. pendientes`
                : 'Planificador'}
            </Link>
          </article>

          <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              {isSupabaseServices ? 'Reemplazos pendientes' : 'Conflictos globales'}
            </span>
            <span
              className={`font-headline text-headline-lg tabular-nums ${
                isSupabaseServices
                  ? sbLeaderOpsError
                    ? 'text-light-on-surface-muted dark:text-dark-on-surface-muted'
                    : (sbLeaderOps?.pendingReplacementRequestsCount ?? 0) > 0
                    ? 'text-light-warning dark:text-dark-warning'
                    : 'text-light-success dark:text-dark-success'
                  : isSupabaseAuth
                  ? 'text-light-on-surface-muted dark:text-dark-on-surface-muted'
                  : globalConflicts > 0
                  ? 'text-light-error dark:text-dark-error'
                  : 'text-light-success dark:text-dark-success'
              }`}
            >
              {isSupabaseServices
                ? sbLeaderOpsLoading || sbLeaderOpsError
                  ? '—'
                  : sbLeaderOps?.pendingReplacementRequestsCount ?? 0
                : isSupabaseAuth
                ? '—'
                : globalConflicts}
            </span>
            {isSupabaseServices ? (
              <Link
                to="/reemplazos"
                className="font-label text-label-sm text-light-primary hover:underline"
              >
                Gestionar reemplazos
              </Link>
            ) : (
              <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                {isSupabaseAuth ? 'Módulo no habilitado aún' : 'Solapamientos e indisponibilidad'}
              </span>
            )}
          </article>
        </section>

        {/* Matriz de cobertura / Próximas reuniones */}
        <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div>
              <h2 className="font-title text-title-lg">
                {isSupabaseEvents
                  ? 'Próximas reuniones de la iglesia'
                  : 'Estado de cobertura por reunión'}
              </h2>
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                {isSupabaseEvents
                  ? isSupabasePlanning
                    ? 'Reuniones programadas en Supabase · Abre el planificador o un evento para gestionar turnos'
                    : 'Reuniones programadas en Supabase (la matriz de cupos se conectará junto al planificador)'
                  : 'Próximas reuniones × ministerios activos'}
              </p>
            </div>
            {(isSupabaseEvents || !isSupabaseAuth) && (
              <Link
                to="/eventos"
                className="font-label text-label-md text-light-primary hover:underline"
              >
                Ver todos los eventos (
                {isSupabaseEvents ? sbUpcomingEvents.length : upcomingEvents.length})
              </Link>
            )}
          </div>

          {isSupabaseEvents ? (
            sbEventsLoading ? (
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Consultando reuniones reales en Supabase...
              </p>
            ) : sbEventsError ? (
              <p className="text-body-md text-light-error">{sbEventsError.message}</p>
            ) : sbUpcomingEvents.length === 0 ? (
              <EmptyState
                title="No hay eventos futuros programados"
                description="Crea una reunión puntual o una serie recurrente para comenzar a organizar el calendario de la iglesia."
                action={
                  <div className="flex flex-wrap justify-center gap-gutter-sm">
                    <Link
                      to="/eventos/nuevo"
                      className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
                    >
                      Crear evento
                    </Link>
                    <Link
                      to="/eventos/recurrentes"
                      className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
                    >
                      Crear reuniones recurrentes
                    </Link>
                  </div>
                }
              />
            ) : (
              <div className="divide-y divide-light-outline dark:divide-dark-outline">
                {sbUpcomingEvents.slice(0, 6).map(({ raw, local }) => {
                  const minCount = sbEventMinistries.filter(
                    (em) => em.event_id === raw.id
                  ).length;
                  return (
                    <Link
                      key={raw.id}
                      to={`/eventos/${raw.id}`}
                      className="py-gutter-sm flex flex-wrap items-center justify-between gap-2 hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50 px-gutter-xs rounded"
                    >
                      <div>
                        <p className="font-title text-title-md">{raw.name}</p>
                        <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                          {formatDateShortEs(local.dateLocal)} · {local.startTimeLocal} –{' '}
                          {local.endTimeLocal}
                          {raw.location ? ` · ${raw.location}` : ''}
                        </p>
                      </div>
                      <span className="px-gutter-sm py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface border border-light-outline dark:border-dark-outline font-label text-label-sm tabular-nums">
                        {minCount} ministerio(s)
                      </span>
                    </Link>
                  );
                })}
              </div>
            )
          ) : isSupabaseAuth ? (
            <ModuleNotEnabledNotice
              compact
              title="Reuniones y cobertura aún no conectadas a Supabase"
              description="Los eventos, cupos y matriz de cobertura se conectarán en la próxima etapa. En sesiones reales no se muestran reuniones ni equipos de demostración."
            />
          ) : activeMinistries.length === 0 ? (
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

        {/* Pendientes de validación + Gobierno */}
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
                <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                  {isSupabaseSettings
                    ? `Día límite ${sbOrgSettings.availability_deadline_day} · ${sbOrgSettings.monthly_turn_warning} turnos/mes · ${sbOrgSettings.consecutive_weeks_warning} sem.`
                    : isSupabaseAuth
                    ? 'Módulo aún no conectado a Supabase'
                    : 'Día límite, sobrecarga y funciones compatibles'}
                </p>
              </Link>
              <Link
                to="/admin/auditoria"
                className="p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline hover:border-light-primary sm:col-span-2 flex items-center justify-between"
              >
                <div>
                  <p className="font-title text-title-md">Registro de auditoría</p>
                  <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    {isSupabaseSettings
                      ? 'Historial operativo administrativo en solo lectura (Supabase)'
                      : isSupabaseAuth
                      ? 'Módulo aún no conectado a Supabase'
                      : `${db?.auditLogs.length ?? 0} eventos registrados recientemente`}
                  </p>
                </div>
                <ShieldAlert className="w-4 h-4 text-light-on-surface-muted" />
              </Link>
            </div>
          </section>
        </div>

        {/* Estado general de notificaciones (solo Admin en Supabase) */}
        {isSupabaseNotifications && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="w-5 h-5 text-light-primary" />
                <div>
                  <h2 className="font-title text-title-lg">
                    Estado general de notificaciones
                  </h2>
                  <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    Estadísticas agregadas de trabajos y envíos en Supabase (`vc_get_notification_stats`)
                  </p>
                </div>
              </div>
              <Link
                to="/notificaciones"
                className="font-label text-label-md text-light-primary hover:underline"
              >
                Abrir centro de notificaciones
              </Link>
            </div>

            {sbNotifStatsLoading ? (
              <p className="text-body-md text-light-on-surface-muted">
                Consultando estadísticas en Supabase...
              </p>
            ) : sbNotifStatsError ? (
              <p className="text-body-md text-light-error">{sbNotifStatsError.message}</p>
            ) : sbNotifStats ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-gutter-sm text-center">
                <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface p-gutter-sm">
                  <span className="font-headline text-headline-sm tabular-nums block">
                    {sbNotifStats.pending}
                  </span>
                  <span className="text-label-sm text-light-on-surface-muted">Pendientes</span>
                </div>
                <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface p-gutter-sm">
                  <span className="font-headline text-headline-sm tabular-nums block">
                    {sbNotifStats.processing}
                  </span>
                  <span className="text-label-sm text-light-on-surface-muted">En proceso</span>
                </div>
                <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface p-gutter-sm">
                  <span className="font-headline text-headline-sm text-light-success tabular-nums block">
                    {sbNotifStats.sent}
                  </span>
                  <span className="text-label-sm text-light-on-surface-muted">Enviadas</span>
                </div>
                <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface p-gutter-sm">
                  <span
                    className={`font-headline text-headline-sm tabular-nums block ${
                      sbNotifStats.failed > 0 ? 'text-light-error' : ''
                    }`}
                  >
                    {sbNotifStats.failed}
                  </span>
                  <span className="text-label-sm text-light-on-surface-muted">Fallidas</span>
                </div>
                <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface p-gutter-sm">
                  <span className="font-headline text-headline-sm tabular-nums block">
                    {sbNotifStats.cancelled}
                  </span>
                  <span className="text-label-sm text-light-on-surface-muted">Canceladas</span>
                </div>
                <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface p-gutter-sm">
                  <span className="font-headline text-headline-sm tabular-nums block">
                    {sbNotifStats.emails_sent}
                  </span>
                  <span className="text-label-sm text-light-on-surface-muted">Correos</span>
                </div>
                <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface p-gutter-sm">
                  <span className="font-headline text-headline-sm tabular-nums block">
                    {sbNotifStats.internal_sent}
                  </span>
                  <span className="text-label-sm text-light-on-surface-muted">Internas</span>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-xs text-label-sm">
              <div className="rounded-lg border border-light-outline dark:border-dark-outline px-gutter-sm py-gutter-xs flex items-center justify-between gap-2">
                <span>Notificaciones internas</span>
                <span className="px-1.5 py-0.5 rounded bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container font-label">
                  Disponibles
                </span>
              </div>
              <div className="rounded-lg border border-light-outline dark:border-dark-outline px-gutter-sm py-gutter-xs flex items-center justify-between gap-2">
                <span>Recordatorios 48 h</span>
                <span className="px-1.5 py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface text-light-on-surface-muted dark:text-dark-on-surface-muted font-label">
                  Cron externo
                </span>
              </div>
              <div className="rounded-lg border border-light-outline dark:border-dark-outline px-gutter-sm py-gutter-xs flex items-center justify-between gap-2">
                <span>Motor de correo (Resend)</span>
                <span className="px-1.5 py-0.5 rounded bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container font-label">
                  Desplegado · Sin activar
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/40 dark:bg-dark-surface/40 p-gutter-sm text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted flex flex-col gap-1">
              <p>
                • Notificaciones internas disponibles · Integración de Resend implementada · Dominio institucional <code>notificaciones.vinaconnect.cl</code> verificado según la configuración documentada · Motor <code>vina-email-worker</code> desplegado · Automatización de correos pendiente de activación.
              </p>
              <p>
                • Estas cifras muestran trabajos en cola vía <code>vc_get_notification_stats</code> (distintos a avisos leídos en bandeja). El frontend no consulta <code>notification_jobs</code> ni puede comprobar el estado en vivo de los envíos externos.
              </p>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
};
