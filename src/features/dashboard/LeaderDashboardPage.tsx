import { interfaceMessage } from '../../lib/interfaceMessage';
import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarCheck,
  ChevronRight,
  Repeat,
  Users,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { PlanningStatusBadge } from '../../components/ui/StatusBadge';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseEvents } from '../../hooks/useSupabaseEvents';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { useSupabaseAvailabilityConflictNotices } from '../../hooks/useSupabaseNotifications';
import { useSupabaseLeaderOperationalSnapshot } from '../../hooks/useSupabaseReplacements';
import { createUuid } from '../../lib/uuid';
import { doesAvailabilityBlockInterval } from '../../services/conflictEngine';
import { getManageableMinistryIds } from '../../services/permissions';
import { formatSupabaseEventLocalTimes } from '../../services/supabase/supabaseEventsService';
import { resolveSafeNotificationDestination } from '../../services/supabase/supabaseNotificationsService';
import type { PlanningStatus } from '../../types/domain';
import {
  formatDateShortEs,
  getTodayLocalSantiago,
  utcIsoToLocalSantiago,
} from '../../utils/datetime';

export const LeaderDashboardPage: React.FC = () => {
  const {
    db,
    currentUser,
    currentPermissions,
    isSupabaseAuth,
    isSupabaseMinistries,
    isSupabaseEvents,
    isSupabasePlanning,
    isSupabaseServices,
    isSupabaseNotifications,
    updateDatabase,
  } = usePlatform();
  const {
    ministries: sbMinistries,
    joinRequests: sbJoinRequests,
    profilesById: sbProfilesById,
    isLoading: sbLoading,
    error: sbMinistriesError,
    isMutating: sbMutating,
    resolveJoinRequest,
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
  const { showToast } = useToast();
  const navigate = useNavigate();

  const activeMinistriesSource = isSupabaseMinistries
    ? sbMinistries.filter((m) => m.status === 'active')
    : !isSupabaseAuth && db
    ? db.ministries.filter((m) => m.status === 'active')
    : [];

  const manageableIds = currentUser
    ? getManageableMinistryIds(
        currentUser,
        currentPermissions,
        activeMinistriesSource.map((m) => m.id)
      )
    : [];
  const manageableMinistries = activeMinistriesSource.filter((m) => manageableIds.includes(m.id));
  const manageableSet = new Set(manageableIds);

  const { notices: sbConflictNotices } = useSupabaseAvailabilityConflictNotices(
    manageableMinistries.length > 0
  );

  if (!currentUser || (!isSupabaseAuth && !db)) return null;

  const todayLocal = getTodayLocalSantiago();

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

  const myMinistryAssignments =
    !isSupabaseAuth && db
      ? db.assignments.filter(
          (a) =>
            manageableSet.has(a.ministry_id) &&
            a.confirmation_status !== 'cancelled' &&
            a.confirmation_status !== 'rejected' &&
            upcomingEvents.some((e) => e.id === a.event_id)
        )
      : [];

  let vacanciesCount = 0;
  if (!isSupabaseAuth && db) {
    for (const ev of upcomingEvents) {
      for (const req of db.eventRequirements) {
        if (req.event_id !== ev.id || !manageableSet.has(req.ministry_id)) continue;
        const filled = myMinistryAssignments.filter(
          (a) =>
            a.event_id === ev.id &&
            a.ministry_id === req.ministry_id &&
            a.service_role_id === req.service_role_id &&
            a.profile_id !== null
        ).length;
        if (filled < req.required_count) {
          vacanciesCount += req.required_count - filled;
        }
      }
    }
  }

  const pendingConfirmationsCount = !isSupabaseAuth
    ? myMinistryAssignments.filter(
        (a) => !a.is_draft && a.profile_id && a.confirmation_status === 'pending'
      ).length
    : 0;

  const pendingReplacements =
    !isSupabaseAuth && db
      ? db.replacementRequests.filter(
          (r) =>
            manageableSet.has(r.ministry_id) &&
            (r.status === 'open' || r.status === 'pending_leader')
        )
      : [];

  const activeAvailabilityConflicts =
    !isSupabaseAuth && db
      ? myMinistryAssignments.filter((a) => {
          if (!a.profile_id) return false;
          const ev = upcomingEvents.find((e) => e.id === a.event_id);
          if (!ev) return false;
          return db.availabilities
            .filter((av) => av.profile_id === a.profile_id)
            .some((av) =>
              doesAvailabilityBlockInterval(av, ev.date_local, a.arrival_at_utc, a.ends_at_utc)
            );
        })
      : [];

  const supabasePendingJoinRequests = isSupabaseMinistries
    ? sbJoinRequests.filter((jr) => manageableSet.has(jr.ministry_id) && jr.status === 'pending')
    : [];

  const demoPendingJoinRequests =
    !isSupabaseMinistries && !isSupabaseAuth && db
      ? db.ministryJoinRequests.filter(
          (jr) => manageableSet.has(jr.ministry_id) && jr.status === 'pending'
        )
      : [];

  const getPlanningStatusForEvent = (eventId: string, ministryId: string): PlanningStatus => {
    if (!db) return 'unplanned';
    const rev = db.planningRevisions.find(
      (r) => r.event_id === eventId && r.ministry_id === ministryId
    );
    const evAssignments = db.assignments.filter(
      (a) =>
        a.event_id === eventId &&
        a.ministry_id === ministryId &&
        a.confirmation_status !== 'cancelled'
    );
    if (evAssignments.some((a) => !a.is_draft && a.has_unpublished_changes)) {
      return 'draft_with_pending_changes';
    }
    if (rev?.status) return rev.status;
    if (evAssignments.some((a) => !a.is_draft)) return 'published';
    if (evAssignments.some((a) => a.profile_id !== null)) return 'draft';
    return 'unplanned';
  };

  const handleResolveSupabaseJoin = async (requestId: string, approved: boolean) => {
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

  const handleApproveDemoJoin = async (requestId: string) => {
    if (!db) return;
    const req = db.ministryJoinRequests.find((r) => r.id === requestId);
    if (!req) return;
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => {
      const alreadyMember = prev.ministryMemberships.some(
        (mm) => mm.ministry_id === req.ministry_id && mm.profile_id === req.profile_id
      );
      const ministry = prev.ministries.find((m) => m.id === req.ministry_id);
      return {
        ...prev,
        ministryJoinRequests: prev.ministryJoinRequests.map((r) =>
          r.id === req.id
            ? { ...r, status: 'approved', reviewed_by: currentUser.id, reviewed_at: nowIso }
            : r
        ),
        ministryMemberships: alreadyMember
          ? prev.ministryMemberships.map((mm) =>
              mm.ministry_id === req.ministry_id && mm.profile_id === req.profile_id
                ? { ...mm, status: 'active' }
                : mm
            )
          : [
              ...prev.ministryMemberships,
              {
                id: createUuid(),
                ministry_id: req.ministry_id,
                profile_id: req.profile_id,
                status: 'active',
                joined_at: nowIso,
              },
            ],
        notifications: [
          {
            id: createUuid(),
            organization_id: prev.organization.id,
            recipient_profile_id: req.profile_id,
            type: 'join_approved',
            title: `Incorporación aprobada · ${ministry?.name ?? 'Ministerio'}`,
            body: `Ya formas parte del ministerio ${ministry?.name ?? ''}. Tu líder habilitará tus funciones de servicio.`,
            link_path: `/ministerios/${req.ministry_id}`,
            read_at: null,
            email_queued: true,
            created_at: nowIso,
          },
          ...prev.notifications,
        ],
      };
    });
    showToast('Solicitud aprobada e incorporación registrada.', 'success');
  };

  const ministryNames = manageableMinistries.map((m) => m.name).join(', ');

  return (
    <AppShell
      title={`Panel de líder${ministryNames ? ` · ${ministryNames}` : ''}`}
      subtitle="Solicitudes, coordinación ministerial y seguimiento"
      headerActions={
        <Link
          to="/planificacion"
          className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
        >
          <CalendarCheck className="w-4 h-4" />
          <span>Abrir planificador</span>
        </Link>
      }
      maxWidthClass="max-w-6xl"
    >
      {isSupabaseMinistries && sbLoading ? (
        <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center">
          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
            Cargando tus ministerios...
          </p>
        </div>
      ) : isSupabaseMinistries && sbMinistriesError ? (
        <div
          role="alert"
          className="rounded-xl border border-light-error bg-light-error-container/30 dark:bg-dark-error-container/20 p-gutter-lg text-body-md text-light-on-error-container dark:text-dark-on-error-container"
        >
          {interfaceMessage(sbMinistriesError.message)}
        </div>
      ) : manageableMinistries.length === 0 ? (
        <EmptyState
          title="No tienes ministerios asignados como líder"
          description="Cuando un administrador general te asigne liderazgo en un ministerio o equipo, podrás coordinarlo desde aquí."
        />
      ) : (
        <div className="flex flex-col gap-gutter-lg">
          {/* KPIs */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-md">
            <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Funciones vacantes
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
                  : vacanciesCount}
              </span>
              {isSupabasePlanning ? (
                <Link
                  to="/planificacion"
                  className="font-label text-label-sm text-light-primary hover:underline"
                >
                  {isSupabaseServices
                    ? sbLeaderOpsError
                      ? 'Error al cargar métricas'
                      : `${sbLeaderOps?.pendingPlanningsCount ?? 0} planif. pendientes`
                    : 'Revisar en planificador'}
                </Link>
              ) : (
                <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  {isSupabaseAuth ? 'Módulo no habilitado aún' : 'En reuniones programadas'}
                </span>
              )}
            </article>

            <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Confirmaciones pendientes
              </span>
              <span className="font-headline text-headline-lg tabular-nums">
                {isSupabaseServices
                  ? sbLeaderOpsLoading || sbLeaderOpsError
                    ? '—'
                    : sbLeaderOps?.pendingConfirmationsCount ?? 0
                  : isSupabaseAuth
                  ? '—'
                  : pendingConfirmationsCount}
              </span>
              <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                {isSupabaseServices || !isSupabaseAuth
                  ? 'Turnos publicados sin respuesta'
                  : 'Módulo no habilitado aún'}
              </span>
            </article>

            <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Reemplazos por aprobar
              </span>
              <span className="font-headline text-headline-lg tabular-nums text-light-on-primary-container dark:text-dark-on-primary-container">
                {isSupabaseServices
                  ? sbLeaderOpsLoading || sbLeaderOpsError
                    ? '—'
                    : sbLeaderOps?.pendingReplacementRequestsCount ?? 0
                  : isSupabaseAuth
                  ? '—'
                  : pendingReplacements.length}
              </span>
              <Link
                to="/reemplazos"
                className="font-label text-label-sm text-light-primary hover:underline"
              >
                {isSupabaseServices || !isSupabaseAuth
                  ? 'Gestionar reemplazos'
                  : 'Módulo pendiente'}
              </Link>
            </article>

            <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                {isSupabaseAuth ? 'Solicitudes de ingreso' : 'Conflictos activos'}
              </span>
              <span
                className={`font-headline text-headline-lg tabular-nums ${
                  isSupabaseAuth
                    ? supabasePendingJoinRequests.length > 0
                      ? 'text-light-warning dark:text-dark-warning'
                      : 'text-light-success dark:text-dark-success'
                    : activeAvailabilityConflicts.length > 0
                    ? 'text-light-error dark:text-dark-error'
                    : 'text-light-success dark:text-dark-success'
                }`}
              >
                {isSupabaseAuth
                  ? supabasePendingJoinRequests.length
                  : activeAvailabilityConflicts.length}
              </span>
              <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                {isSupabaseAuth ? 'Pendientes' : 'Por indisponibilidad posterior'}
              </span>
            </article>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-start">
            {/* Próximas reuniones */}
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between">
                <h2 className="font-title text-title-lg">Próximas reuniones</h2>
                <Link
                  to={isSupabaseEvents ? '/calendario' : '/planificacion'}
                  className="font-label text-label-md text-light-primary hover:underline"
                >
                  {isSupabaseEvents ? 'Ver calendario' : 'Ir al planificador'}
                </Link>
              </div>
              {isSupabaseEvents ? (
                sbEventsLoading ? (
                  <p className="text-body-md text-light-on-surface-muted">
                    Cargando reuniones...
                  </p>
                ) : sbEventsError ? (
                  <p role="alert" className="text-body-md text-light-error dark:text-dark-error">
                    {interfaceMessage(sbEventsError.message)}
                  </p>
                ) : sbUpcomingEvents.length === 0 ? (
                  <p className="text-body-md text-light-on-surface-muted">
                    No hay reuniones próximas programadas todavía.
                  </p>
                ) : (
                  <div className="divide-y divide-light-outline dark:divide-dark-outline">
                    {sbUpcomingEvents.slice(0, 6).map(({ raw, local }) => {
                      const involvedInManageable = sbEventMinistries.some(
                        (em) => em.event_id === raw.id && manageableSet.has(em.ministry_id)
                      );
                      return (
                        <Link
                          key={raw.id}
                          to={
                            isSupabasePlanning && involvedInManageable
                              ? `/planificacion/${raw.id}`
                              : `/eventos/${raw.id}`
                          }
                          className="py-gutter-sm flex items-center justify-between gap-gutter-sm hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50 px-gutter-xs rounded"
                        >
                          <div>
                            <p className="font-title text-title-md tabular-nums">
                              {formatDateShortEs(local.dateLocal)} · {local.startTimeLocal}
                            </p>
                            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                              {raw.name}
                              {raw.location ? ` · ${raw.location}` : ''}
                            </p>
                          </div>
                          <span className="px-gutter-xs py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface border border-light-outline dark:border-dark-outline font-label text-label-sm shrink-0">
                            {involvedInManageable
                              ? isSupabasePlanning
                                ? 'Planificar turno'
                                : 'Tu ministerio convocado'
                              : 'Ver detalle'}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                )
              ) : isSupabaseAuth ? (
                <ModuleNotEnabledNotice
                  compact
                  title="Planificación de reuniones aún no conectada"
                  description="Las reuniones y turnos de servicio aún no están habilitados."
                />
              ) : upcomingEvents.length === 0 ? (
                <p className="text-body-md text-light-on-surface-muted">
                  No hay eventos próximos programados.
                </p>
              ) : (
                <div className="divide-y divide-light-outline dark:divide-dark-outline">
                  {upcomingEvents.slice(0, 6).map((ev) => {
                    const primaryMinistry = manageableMinistries[0];
                    const status = getPlanningStatusForEvent(ev.id, primaryMinistry.id);
                    const totalReq = (db?.eventRequirements ?? [])
                      .filter(
                        (r) => r.event_id === ev.id && r.ministry_id === primaryMinistry.id
                      )
                      .reduce((sum, r) => sum + r.required_count, 0);
                    const filledCount = (db?.assignments ?? []).filter(
                      (a) =>
                        a.event_id === ev.id &&
                        a.ministry_id === primaryMinistry.id &&
                        a.profile_id !== null &&
                        a.confirmation_status !== 'cancelled' &&
                        a.confirmation_status !== 'rejected'
                    ).length;

                    return (
                      <Link
                        key={ev.id}
                        to={`/planificacion/${ev.id}`}
                        className="py-gutter-sm flex items-center justify-between gap-gutter-sm hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50 px-gutter-xs rounded"
                      >
                        <div>
                          <p className="font-title text-title-md tabular-nums">
                            {formatDateShortEs(ev.date_local)} · {ev.start_time_local}
                          </p>
                          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            {ev.title} · {filledCount}/{totalReq || filledCount} funciones cubiertas
                          </p>
                        </div>
                        <PlanningStatusBadge status={status} />
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Alertas y solicitudes */}
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <h2 className="font-title text-title-lg">
                {isSupabaseMinistries
                  ? 'Solicitudes y gestión de ministerios'
                  : 'Alertas de equipo'}
              </h2>

              {!isSupabaseAuth &&
                db &&
                activeAvailabilityConflicts.map((conflict) => {
                  const prof = db.profiles.find((p) => p.id === conflict.profile_id);
                  const ev = db.events.find((e) => e.id === conflict.event_id);
                  const role = db.serviceRoles.find((r) => r.id === conflict.service_role_id);
                  return (
                    <div
                      key={conflict.id}
                      className="rounded-lg border border-light-error bg-light-error-container/30 dark:bg-dark-error-container/30 p-gutter-md flex items-start justify-between gap-gutter-sm"
                    >
                      <div className="flex items-start gap-gutter-sm">
                        <AlertTriangle className="w-4 h-4 text-light-error dark:text-dark-error shrink-0 mt-0.5" />
                        <div>
                          <p className="font-title text-title-md text-light-on-error-container dark:text-dark-on-error-container">
                            Indisponibilidad afecta turno
                          </p>
                          <p className="text-body-md text-light-on-error-container dark:text-dark-on-error-container">
                            {prof?.full_name} · {ev ? formatDateShortEs(ev.date_local) : ''} (
                            {conflict.start_time_local}) · {role?.name}
                          </p>
                        </div>
                      </div>
                      <Link
                        to={`/planificacion/${conflict.event_id}`}
                        className="px-gutter-sm py-gutter-xs rounded bg-light-surface dark:bg-dark-surface border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm shrink-0"
                      >
                        Resolver
                      </Link>
                    </div>
                  );
                })}

              {!isSupabaseAuth &&
                db &&
                pendingReplacements.map((rep) => {
                  const orig = db.profiles.find((p) => p.id === rep.original_profile_id);
                  const prop = rep.proposed_profile_id
                    ? db.profiles.find((p) => p.id === rep.proposed_profile_id)
                    : null;
                  const role = db.serviceRoles.find((r) => r.id === rep.service_role_id);
                  return (
                    <div
                      key={rep.id}
                      className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-md flex items-center justify-between gap-gutter-sm"
                    >
                      <div className="flex items-start gap-gutter-sm">
                        <Repeat className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />
                        <div>
                          <p className="font-title text-title-md">
                            Reemplazo solicitado · {role?.name}
                          </p>
                          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            {orig?.full_name}
                            {prop
                              ? ` propone a ${prop.full_name}`
                              : ' solicita reemplazo abierto'}
                          </p>
                        </div>
                      </div>
                      <Link
                        to="/reemplazos"
                        className="px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-sm shrink-0"
                      >
                        Revisar
                      </Link>
                    </div>
                  );
                })}

              {isSupabaseMinistries
                ? supabasePendingJoinRequests.map((jr) => {
                    const prof = sbProfilesById[jr.user_id];
                    const ministry = sbMinistries.find((m) => m.id === jr.ministry_id);
                    return (
                      <div
                        key={jr.id}
                        className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm"
                      >
                        <div className="flex items-start gap-gutter-sm">
                          <Users className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />
                          <div>
                            <p className="font-title text-title-md">Solicitud de incorporación</p>
                            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                              {prof?.full_name ?? 'Usuario'} solicita unirse a{' '}
                              {ministry?.name ?? 'Ministerio'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-gutter-xs shrink-0">
                          <button
                            type="button"
                            disabled={sbMutating}
                            onClick={() => void handleResolveSupabaseJoin(jr.id, false)}
                            className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong font-label text-label-sm disabled:opacity-50"
                          >
                            Rechazar
                          </button>
                          <button
                            type="button"
                            disabled={sbMutating}
                            onClick={() => void handleResolveSupabaseJoin(jr.id, true)}
                            className="px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-sm disabled:opacity-50"
                          >
                            Aprobar
                          </button>
                        </div>
                      </div>
                    );
                  })
                : demoPendingJoinRequests.map((jr) => {
                    const prof = db?.profiles.find((p) => p.id === jr.profile_id);
                    const ministry = db?.ministries.find((m) => m.id === jr.ministry_id);
                    return (
                      <div
                        key={jr.id}
                        className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-md flex items-center justify-between gap-gutter-sm"
                      >
                        <div className="flex items-start gap-gutter-sm">
                          <Users className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />
                          <div>
                            <p className="font-title text-title-md">Solicitud de incorporación</p>
                            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                              {prof?.full_name} solicita unirse a {ministry?.name}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleApproveDemoJoin(jr.id)}
                          className="px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-sm shrink-0"
                        >
                          Aprobar
                        </button>
                      </div>
                    );
                  })}

              {isSupabaseServices &&
                (sbLeaderOps?.recentPendingReplacements ?? []).map(({ request, event }) => {
                  const requester = sbProfilesById[request.requested_by];
                  return (
                    <div
                      key={request.id}
                      className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-md flex items-center justify-between gap-gutter-sm"
                    >
                      <div className="flex items-start gap-gutter-sm">
                        <Repeat className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />
                        <div>
                          <p className="font-title text-title-md">
                            Reemplazo solicitado{event ? ` · ${event.name}` : ''}
                          </p>
                          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            {requester?.full_name ?? 'Servidor'} solicita reemplazo pendiente de
                            revisión
                          </p>
                        </div>
                      </div>
                      <Link
                        to="/reemplazos"
                        className="px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-sm shrink-0"
                      >
                        Revisar
                      </Link>
                    </div>
                  );
                })}

              {isSupabaseNotifications &&
                sbConflictNotices.map((notice) => {
                  const local = utcIsoToLocalSantiago(notice.created_at);
                  return (
                    <div
                      key={notice.id}
                      className="rounded-lg border border-light-warning bg-light-warning-container/25 dark:bg-dark-warning-container/20 p-gutter-md flex flex-wrap items-start justify-between gap-gutter-sm"
                    >
                      <div className="flex items-start gap-gutter-sm min-w-0 flex-1">
                        <AlertTriangle className="w-4 h-4 text-light-warning shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="font-title text-title-md">{notice.title}</p>
                          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            {notice.message}
                          </p>
                          <span className="text-label-sm text-light-on-surface-muted tabular-nums block mt-0.5">
                            {formatDateShortEs(local.dateLocal)} · {local.timeLocal}
                            {notice.is_read ? '' : ' · Sin leer'}
                          </span>
                        </div>
                      </div>
                      {notice.action_url && (
                        <button
                          type="button"
                          onClick={() => {
                            const dest = resolveSafeNotificationDestination({
                              actionUrl: notice.action_url,
                              currentUser,
                              permissions: currentPermissions,
                              activeMinistryIds: activeMinistriesSource.map((m) => m.id),
                            });
                            if (!dest.allowed || !dest.path) {
                              showToast(
                                dest.reason ??
                                  'No tienes permisos para abrir el destino de este aviso.',
                                'warning'
                              );
                              return;
                            }
                            navigate(dest.path);
                          }}
                          className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-sm shrink-0"
                        >
                          Revisar
                        </button>
                      )}
                    </div>
                  );
                })}

              {(isSupabaseMinistries
                ? supabasePendingJoinRequests.length === 0 &&
                  (!isSupabaseServices ||
                    (sbLeaderOps?.recentPendingReplacements.length ?? 0) === 0) &&
                  (!isSupabaseNotifications || sbConflictNotices.length === 0)
                : activeAvailabilityConflicts.length === 0 &&
                  pendingReplacements.length === 0 &&
                  demoPendingJoinRequests.length === 0) && (
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  No hay solicitudes ni alertas pendientes en este momento.
                </p>
              )}

              <div className="pt-gutter-xs border-t border-light-outline dark:border-dark-outline flex flex-wrap gap-gutter-sm">
                {manageableMinistries.map((m) => (
                  <Link
                    key={m.id}
                    to={`/ministerios/${m.id}`}
                    className="inline-flex items-center gap-1 font-label text-label-md text-light-primary hover:underline"
                  >
                    <span>Gestionar {m.name}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
};
