import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  Calendar,
  CalendarCheck,
  CalendarOff,
  Check,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Layers,
  MapPin,
  Repeat,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { ConfirmationBadge } from '../../components/ui/StatusBadge';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseEvents } from '../../hooks/useSupabaseEvents';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { useSupabaseNotificationBell } from '../../hooks/useSupabaseNotifications';
import { useSupabasePersonalCalendar } from '../../hooks/useSupabasePersonalCalendar';
import {
  useSupabaseLeaderOperationalSnapshot,
  useSupabaseReplacements,
} from '../../hooks/useSupabaseReplacements';
import { MAIN_ORGANIZATION_NAME } from '../../lib/env';
import { getManageableMinistryIds, isGeneralAdmin } from '../../services/permissions';
import { formatSupabaseEventLocalTimes } from '../../services/supabase/supabaseEventsService';
import { resolveSafeNotificationDestination } from '../../services/supabase/supabaseNotificationsService';
import {
  formatPersonalCalendarLocalTimes,
  isStaleAssignmentVersionError,
  toSupabaseCalendarExportItem,
} from '../../services/supabase/supabasePersonalCalendarService';
import {
  confirmAssignmentsForUser,
  rejectAssignmentWithNotification,
} from '../../services/schedulingService';
import type { Assignment, SupabaseMyCalendarRow } from '../../types/domain';
import {
  CHURCH_TIMEZONE,
  formatDateLongEs,
  formatDateShortEs,
  getTodayLocalSantiago,
  utcIsoToLocalSantiago,
} from '../../utils/datetime';
import {
  buildGoogleCalendarEventUrl,
  buildPersonalShiftsIcs,
  buildSupabaseGoogleCalendarEventUrl,
  buildSupabasePersonalShiftsIcs,
  downloadTextFile,
} from '../../utils/exportUtils';

export const HomePage: React.FC = () => {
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
    ministryMemberships: sbMemberships,
    isLoading: sbMinistriesLoading,
    error: sbMinistriesError,
  } = useSupabaseMinistries();
  const {
    events: sbEvents,
    isLoading: sbEventsLoading,
    error: sbEventsError,
  } = useSupabaseEvents();
  const todayLocal = getTodayLocalSantiago();
  const {
    shifts: sbShifts,
    isLoading: sbShiftsLoading,
    error: sbShiftsError,
    respondSingle: sbRespondSingle,
    isResponding: sbResponding,
  } = useSupabasePersonalCalendar({
    startDate: todayLocal,
    includeInactive: false,
  });
  const { bundle: sbReplacementsBundle } = useSupabaseReplacements();
  const { snapshot: sbLeaderOps } = useSupabaseLeaderOperationalSnapshot();
  const sbBell = useSupabaseNotificationBell();

  const { showToast } = useToast();
  const navigate = useNavigate();
  const [rejectTarget, setRejectTarget] = useState<Assignment | null>(null);
  const [sbRejectTarget, setSbRejectTarget] = useState<SupabaseMyCalendarRow | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [showCalMenu, setShowCalMenu] = useState(false);

  if (!currentUser || (!isSupabaseAuth && !db)) return null;
  const permissions = currentPermissions;
  const isAdmin = isGeneralAdmin(currentUser, permissions);

  const allMinistryIds = isSupabaseMinistries
    ? sbMinistries.filter((m) => m.status === 'active').map((m) => m.id)
    : (db?.ministries ?? []).map((m) => m.id);

  const manageableIds = getManageableMinistryIds(currentUser, permissions, allMinistryIds);

  const organizationName = isSupabaseAuth
    ? MAIN_ORGANIZATION_NAME
    : db?.organization.name ?? MAIN_ORGANIZATION_NAME;
  const timezone = isSupabaseAuth
    ? CHURCH_TIMEZONE
    : db?.organization.timezone ?? CHURCH_TIMEZONE;

  const sbUpcomingActiveShifts = isSupabaseServices
    ? sbShifts.filter(
        (s) =>
          s.event_status === 'scheduled' &&
          s.event_date >= todayLocal &&
          (s.assignment_status === 'pending' ||
            s.assignment_status === 'confirmed' ||
            s.assignment_status === 'replacement_requested')
      )
    : [];
  const sbNextShift = sbUpcomingActiveShifts[0] ?? null;
  const sbPendingShifts = sbUpcomingActiveShifts.filter(
    (s) => s.assignment_status === 'pending'
  );
  const sbConfirmedShifts = sbUpcomingActiveShifts.filter(
    (s) => s.assignment_status === 'confirmed'
  );
  const sbMyActiveReplacementsCount = isSupabaseServices
    ? sbReplacementsBundle.requests.filter(
        (r) =>
          (r.requested_by === currentUser.id || r.proposed_user_id === currentUser.id) &&
          (r.status === 'pending' || r.status === 'approved')
      ).length
    : 0;

  // En sesiones reales Supabase no se muestran turnos, eventos ni alertas ficticias
  const myPublishedUpcoming =
    !isSupabaseAuth && db
      ? db.assignments
          .filter((a) => {
            if (a.profile_id !== currentUser.id) return false;
            if (a.is_draft) return false;
            if (a.confirmation_status === 'cancelled' || a.confirmation_status === 'rejected') {
              return false;
            }
            const ev = db.events.find((e) => e.id === a.event_id);
            if (!ev || ev.status === 'cancelled') return false;
            return ev.date_local >= todayLocal;
          })
          .sort((a, b) => a.starts_at_utc.localeCompare(b.starts_at_utc))
      : [];

  const nextShift = myPublishedUpcoming[0] ?? null;
  const nextShiftEvent =
    !isSupabaseAuth && db && nextShift
      ? db.events.find((e) => e.id === nextShift.event_id)
      : undefined;
  const nextShiftMinistry =
    !isSupabaseAuth && db && nextShift
      ? db.ministries.find((m) => m.id === nextShift.ministry_id)
      : undefined;
  const nextShiftRole =
    !isSupabaseAuth && db && nextShift
      ? db.serviceRoles.find((r) => r.id === nextShift.service_role_id)
      : undefined;

  const pendingShifts = myPublishedUpcoming.filter((a) => a.confirmation_status === 'pending');

  const sbUpcomingEvents = isSupabaseEvents
    ? sbEvents
        .map((ev) => ({ raw: ev, local: formatSupabaseEventLocalTimes(ev) }))
        .filter(({ raw, local }) => raw.status === 'scheduled' && local.dateLocal >= todayLocal)
        .slice(0, 4)
    : [];

  const upcomingEvents =
    !isSupabaseAuth && !isSupabaseEvents && db
      ? db.events
          .filter((e) => e.status === 'scheduled' && e.date_local >= todayLocal)
          .sort((a, b) => a.starts_at_utc.localeCompare(b.starts_at_utc))
          .slice(0, 4)
      : [];

  const unreadNotifications =
    !isSupabaseAuth && db
      ? db.notifications
          .filter((n) => n.recipient_profile_id === currentUser.id && !n.read_at)
          .slice(0, 3)
      : [];

  const myMinistries = isSupabaseMinistries
    ? sbMinistries.filter(
        (m) =>
          m.status === 'active' &&
          sbMemberships.some(
            (mm) =>
              mm.ministry_id === m.id &&
              mm.user_id === currentUser.id &&
              mm.status === 'active'
          )
      )
    : !isSupabaseAuth && db
    ? db.ministries.filter((m) =>
        db.ministryMemberships.some(
          (mm) =>
            mm.ministry_id === m.id &&
            mm.profile_id === currentUser.id &&
            mm.status === 'active'
        )
      )
    : [];

  const handleConfirmShift = async (assignment: Assignment) => {
    if (isSupabaseAuth) return;
    await updateDatabase((prev) => {
      const { updatedAssignments } = confirmAssignmentsForUser({
        profileId: currentUser.id,
        assignmentIds: [assignment.id],
        expectedVersions: { [assignment.id]: assignment.version },
        assignments: prev.assignments,
      });
      return { ...prev, assignments: updatedAssignments };
    });
    showToast('Turno confirmado correctamente.', 'success');
  };

  const handleConfirmAllPending = async () => {
    if (isSupabaseAuth || pendingShifts.length === 0) return;
    const expectedVersions: Record<string, number> = {};
    for (const s of pendingShifts) expectedVersions[s.id] = s.version;

    await updateDatabase((prev) => {
      const { updatedAssignments, confirmedCount } = confirmAssignmentsForUser({
        profileId: currentUser.id,
        assignmentIds: pendingShifts.map((s) => s.id),
        expectedVersions,
        assignments: prev.assignments,
      });
      showToast(`Confirmaste ${confirmedCount} turno(s) pendiente(s).`, 'success');
      return { ...prev, assignments: updatedAssignments };
    });
  };

  const handleRejectConfirm = async () => {
    if (isSupabaseAuth || !rejectTarget) return;
    await updateDatabase((prev) => {
      const leaders = prev.permissionAssignments
        .filter(
          (p) =>
            (p.role === 'ministry_leader' && p.ministry_id === rejectTarget.ministry_id) ||
            p.role === 'general_admin' ||
            p.role === 'superadmin'
        )
        .map((p) => p.profile_id);
      const uniqueLeaders = Array.from(new Set(leaders));

      const result = rejectAssignmentWithNotification({
        organizationId: prev.organization.id,
        profileId: currentUser.id,
        assignmentId: rejectTarget.id,
        note: rejectNote.trim() || undefined,
        assignments: prev.assignments,
        events: prev.events,
        ministries: prev.ministries,
        serviceRoles: prev.serviceRoles,
        profiles: prev.profiles,
        leaderProfileIds: uniqueLeaders,
        notifications: prev.notifications,
      });

      return {
        ...prev,
        assignments: result.updatedAssignments,
        notifications: result.notifications,
      };
    });
    setRejectTarget(null);
    setRejectNote('');
    showToast('Turno rechazado. Se notificó al líder de tu ministerio.', 'info');
  };

  const handleSupabaseConfirmShift = async (row: SupabaseMyCalendarRow) => {
    try {
      await sbRespondSingle({
        assignmentId: row.assignment_id,
        version: row.assignment_version,
        accepted: true,
      });
      showToast('Turno confirmado correctamente.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo confirmar el turno.';
      showToast({
        variant: isStaleAssignmentVersionError(msg) ? 'warning' : 'error',
        title: isStaleAssignmentVersionError(msg)
          ? 'Turno actualizado recientemente'
          : 'No se pudo confirmar',
        description: msg,
      });
    }
  };

  const handleSupabaseRejectConfirm = async () => {
    if (!sbRejectTarget) return;
    try {
      await sbRespondSingle({
        assignmentId: sbRejectTarget.assignment_id,
        version: sbRejectTarget.assignment_version,
        accepted: false,
      });
      setSbRejectTarget(null);
      showToast('Turno rechazado. Se notificó al equipo de liderazgo.', 'info');
    } catch (err) {
      setSbRejectTarget(null);
      const msg = err instanceof Error ? err.message : 'No se pudo rechazar el turno.';
      showToast({
        variant: isStaleAssignmentVersionError(msg) ? 'warning' : 'error',
        title: isStaleAssignmentVersionError(msg)
          ? 'Turno actualizado recientemente'
          : 'No se pudo rechazar',
        description: msg,
      });
    }
  };

  const handleDownloadSupabaseShiftIcs = (row: SupabaseMyCalendarRow) => {
    const item = toSupabaseCalendarExportItem(row);
    const ics = buildSupabasePersonalShiftsIcs([item]);
    const local = formatPersonalCalendarLocalTimes(row);
    downloadTextFile(`turno-${local.dateLocal}.ics`, ics, 'text/calendar;charset=utf-8');
    showToast('Archivo .ics descargado para tu calendario.', 'success');
  };

  const handleDownloadShiftIcs = (assignment: Assignment) => {
    if (isSupabaseAuth || !db) return;
    const ev = db.events.find((e) => e.id === assignment.event_id);
    if (!ev) return;
    const ics = buildPersonalShiftsIcs({
      items: [
        {
          assignment,
          event: ev,
          ministry: db.ministries.find((m) => m.id === assignment.ministry_id),
          role: db.serviceRoles.find((r) => r.id === assignment.service_role_id),
        },
      ],
    });
    downloadTextFile(`turno-${ev.date_local}.ics`, ics, 'text/calendar;charset=utf-8');
    showToast('Archivo .ics descargado para tu calendario.', 'success');
  };

  return (
    <AppShell
      title={`Hola, ${currentUser.full_name.split(' ')[0]}`}
      subtitle={`${organizationName} · Horario de Chile (${timezone})`}
      headerActions={
        <div className="flex items-center gap-gutter-sm">
          {!isSupabaseAuth && pendingShifts.length > 1 && (
            <button
              type="button"
              onClick={handleConfirmAllPending}
              className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
            >
              <Check className="w-4 h-4" />
              <span>Confirmar {pendingShifts.length} pendientes</span>
            </button>
          )}
          <Link
            to="/disponibilidad"
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"
          >
            <CalendarOff className="w-4 h-4" />
            <span className="hidden sm:inline">Registrar ausencia</span>
          </Link>
        </div>
      }
      maxWidthClass="max-w-5xl"
    >
      <div className="flex flex-col gap-gutter-lg">
        {/* Accesos contextuales para Líderes o Administradores */}
        {(isAdmin || manageableIds.length > 0) && (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
            {isAdmin && (
              <Link
                to="/admin"
                className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex items-center justify-between hover:border-light-primary transition-colors"
              >
                <div className="flex items-center gap-gutter-sm">
                  <div className="w-9 h-9 rounded-lg bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center">
                    <Shield className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-title text-title-md">Panel de administración</p>
                    <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                      Ministerios, usuarios y permisos
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-light-on-surface-muted" />
              </Link>
            )}
            {manageableIds.length > 0 && (
              <Link
                to="/lider"
                className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex items-center justify-between hover:border-light-primary transition-colors"
              >
                <div className="flex items-center gap-gutter-sm">
                  <div className="w-9 h-9 rounded-lg bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-title text-title-md">Panel de líder</p>
                    <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                      {manageableIds.length} ministerio(s) bajo coordinación
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-light-on-surface-muted" />
              </Link>
            )}
            <Link
              to="/planificacion"
              className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex items-center justify-between hover:border-light-primary transition-colors"
            >
              <div className="flex items-center gap-gutter-sm">
                <div className="w-9 h-9 rounded-lg bg-light-surface-subtle dark:bg-dark-surface flex items-center justify-center">
                  <CalendarCheck className="w-4 h-4 text-light-primary" />
                </div>
                <div>
                  <p className="font-title text-title-md">Planificador de turnos</p>
                  <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    {isSupabasePlanning || !isSupabaseAuth
                      ? 'Asignar y publicar equipos'
                      : 'Módulo pendiente de conexión'}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-light-on-surface-muted" />
            </Link>
          </section>
        )}

        {/* Resumen rápido del servidor en Supabase */}
        {isSupabaseServices && (
          <section
            className={`grid gap-gutter-sm ${
              isSupabaseNotifications ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
            }`}
          >
            <Link
              to="/mi-calendario"
              className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md hover:border-light-primary transition-colors"
            >
              <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                Por confirmar
              </span>
              <span
                className={`font-headline text-headline-md tabular-nums ${
                  !sbShiftsError && sbPendingShifts.length > 0 ? 'text-light-warning' : ''
                }`}
              >
                {sbShiftsLoading || sbShiftsError ? '—' : sbPendingShifts.length}
              </span>
            </Link>
            <Link
              to="/mi-calendario"
              className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md hover:border-light-primary transition-colors"
            >
              <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                Turnos confirmados
              </span>
              <span className="font-headline text-headline-md text-light-success tabular-nums">
                {sbShiftsLoading || sbShiftsError ? '—' : sbConfirmedShifts.length}
              </span>
            </Link>
            <Link
              to="/reemplazos"
              className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md hover:border-light-primary transition-colors"
            >
              <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                Reemplazos activos
              </span>
              <span className="font-headline text-headline-md tabular-nums">
                {sbMyActiveReplacementsCount}
              </span>
            </Link>
            {isSupabaseNotifications && (
              <Link
                to="/notificaciones"
                className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md hover:border-light-primary transition-colors"
              >
                <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                  Notificaciones sin leer
                </span>
                <span
                  className={`font-headline text-headline-md tabular-nums ${
                    sbBell.unreadCount > 0 ? 'text-light-primary' : ''
                  }`}
                >
                  {sbBell.isLoading ? '—' : sbBell.unreadCount}
                </span>
              </Link>
            )}
          </section>
        )}

        {/* Resumen operativo para Líder / Admin en Supabase */}
        {isSupabaseServices && (isAdmin || manageableIds.length > 0) && sbLeaderOps && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex flex-wrap gap-gutter-md text-label-md">
              <span>
                Pendientes de confirmar:{' '}
                <strong className="tabular-nums">{sbLeaderOps.pendingConfirmationsCount}</strong>
              </span>
              <span>
                Rechazados:{' '}
                <strong className="tabular-nums text-light-error">
                  {sbLeaderOps.rejectedShiftsCount}
                </strong>
              </span>
              <span>
                Cupos vacantes:{' '}
                <strong className="tabular-nums text-light-warning">
                  {sbLeaderOps.vacanciesCount}
                </strong>
              </span>
              <span>
                Reemplazos por aprobar:{' '}
                <strong className="tabular-nums text-light-primary">
                  {sbLeaderOps.pendingReplacementRequestsCount}
                </strong>
              </span>
            </div>
            <Link
              to="/reemplazos"
              className="font-label text-label-sm text-light-primary hover:underline"
            >
              Revisar reemplazos
            </Link>
          </section>
        )}

        {/* Próximo turno destacado */}
        <section>
          <div className="flex items-center justify-between mb-gutter-sm">
            <h2 className="font-title text-title-lg">Tu próximo turno</h2>
            <Link
              to="/mi-calendario"
              className="font-label text-label-md text-light-on-primary-container dark:text-dark-on-primary-container hover:underline"
            >
              {isSupabaseServices
                ? `Ver todos mis turnos (${sbUpcomingActiveShifts.length})`
                : isSupabaseAuth
                ? 'Ir a mis turnos'
                : `Ver todos mis turnos (${myPublishedUpcoming.length})`}
            </Link>
          </div>

          {isSupabaseServices ? (
            sbShiftsLoading ? (
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg text-body-md text-light-on-surface-muted">
                Consultando tu próximo turno en Supabase...
              </div>
            ) : sbShiftsError ? (
              <div
                role="alert"
                className="rounded-xl border border-light-error bg-light-error-container/30 dark:bg-dark-error-container/20 p-gutter-lg text-body-md text-light-on-error-container dark:text-dark-on-error-container"
              >
                {sbShiftsError.message}
              </div>
            ) : sbNextShift ? (
              (() => {
                const local = formatPersonalCalendarLocalTimes(sbNextShift);
                const exportItem = toSupabaseCalendarExportItem(sbNextShift);
                return (
                  <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
                    <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
                      <div>
                        <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted block mb-1">
                          {sbNextShift.ministry_name} · {sbNextShift.event_name}
                        </span>
                        <h3 className="font-headline text-headline-md">
                          {formatDateLongEs(local.dateLocal)}
                        </h3>
                        <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted mt-0.5">
                          Función:{' '}
                          <strong className="text-light-on-surface dark:text-dark-on-surface">
                            {sbNextShift.role_name}
                          </strong>
                          {sbNextShift.team_name ? ` · ${sbNextShift.team_name}` : ''}
                        </p>
                      </div>
                      <ConfirmationBadge status={sbNextShift.assignment_status} />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-md border border-light-outline dark:border-dark-outline">
                      <div className="flex items-center gap-gutter-sm">
                        <Clock className="w-4 h-4 text-light-primary shrink-0" />
                        <div>
                          <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                            Hora de llegada
                          </span>
                          <span className="font-title text-title-md text-light-primary tabular-nums">
                            {local.arrivalTimeLocal}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-gutter-sm">
                        <Calendar className="w-4 h-4 text-light-primary shrink-0" />
                        <div>
                          <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                            Reunión
                          </span>
                          <span className="font-title text-title-md tabular-nums">
                            {local.startTimeLocal} – {local.endTimeLocal}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-gutter-sm">
                        <MapPin className="w-4 h-4 text-light-primary shrink-0" />
                        <div className="min-w-0">
                          <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                            Ubicación
                          </span>
                          <span className="font-title text-title-md truncate block">
                            {sbNextShift.location ?? 'Por confirmar'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {sbNextShift.assignment_version > 1 &&
                      sbNextShift.assignment_status === 'pending' && (
                        <div className="rounded-lg border border-light-warning bg-light-warning-container/40 dark:bg-dark-warning-container/30 px-gutter-md py-gutter-sm text-body-md text-light-on-warning-container dark:text-dark-on-warning-container">
                          Este turno tuvo una actualización reciente (versión{' '}
                          {sbNextShift.assignment_version}). Por favor vuelve a confirmar tu
                          asistencia.
                        </div>
                      )}

                    <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-light-outline dark:border-dark-outline">
                      <div className="flex flex-wrap items-center gap-gutter-sm">
                        {sbNextShift.assignment_status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={sbResponding}
                              onClick={() => void handleSupabaseConfirmShift(sbNextShift)}
                              className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50"
                            >
                              <Check className="w-4 h-4" />
                              <span>Confirmar turno</span>
                            </button>
                            <button
                              type="button"
                              disabled={sbResponding}
                              onClick={() => setSbRejectTarget(sbNextShift)}
                              className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-lg hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
                            >
                              <X className="w-4 h-4" />
                              <span>Rechazar</span>
                            </button>
                          </>
                        )}
                        {sbNextShift.assignment_status === 'confirmed' && (
                          <Link
                            to={`/reemplazos?assignmentId=${sbNextShift.assignment_id}`}
                            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                          >
                            <Repeat className="w-4 h-4" />
                            <span>Solicitar reemplazo</span>
                          </Link>
                        )}
                        <Link
                          to="/mi-calendario"
                          className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-sm rounded border border-light-outline dark:border-dark-outline font-label text-label-md hover:border-light-primary"
                        >
                          <span>Ver mis turnos</span>
                        </Link>
                      </div>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setShowCalMenu((v) => !v)}
                          className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                        >
                          <Download className="w-4 h-4" />
                          <span>Agregar a calendario</span>
                        </button>
                        {showCalMenu && (
                          <div className="absolute right-0 mt-1 w-60 rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xs shadow-lg z-20 flex flex-col">
                            <a
                              href={buildSupabaseGoogleCalendarEventUrl(exportItem)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => setShowCalMenu(false)}
                              className="flex items-center justify-between px-gutter-sm py-gutter-xs rounded text-body-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                            >
                              <span>Google Calendar</span>
                              <ExternalLink className="w-3.5 h-3.5 text-light-on-surface-muted" />
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                handleDownloadSupabaseShiftIcs(sbNextShift);
                                setShowCalMenu(false);
                              }}
                              className="flex items-center justify-between px-gutter-sm py-gutter-xs rounded text-body-md text-left hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                            >
                              <span>Descargar archivo .ICS</span>
                              <Download className="w-3.5 h-3.5 text-light-on-surface-muted" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })()
            ) : (
              <EmptyState
                title="No tienes turnos publicados próximos"
                description="Cuando el líder de tu ministerio publique la planificación, tus próximos turnos aparecerán aquí para confirmar."
                action={
                  <Link
                    to="/calendario"
                    className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
                  >
                    Ver calendario general
                  </Link>
                }
              />
            )
          ) : isSupabaseAuth ? (
            <ModuleNotEnabledNotice
              compact
              title="Turnos personales aún no habilitados en Supabase"
              description="Cuando conectemos eventos y turnos en la próxima etapa, tus próximos servicios confirmables aparecerán aquí."
            />
          ) : nextShift && nextShiftEvent ? (
            <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
                <div>
                  <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted block mb-1">
                    {nextShiftMinistry?.name ?? 'Ministerio'} · {nextShiftEvent.title}
                  </span>
                  <h3 className="font-headline text-headline-md">
                    {formatDateLongEs(nextShiftEvent.date_local)}
                  </h3>
                  <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted mt-0.5">
                    Función:{' '}
                    <strong className="text-light-on-surface dark:text-dark-on-surface">
                      {nextShiftRole?.name ?? 'Servicio'}
                    </strong>
                  </p>
                </div>
                <ConfirmationBadge status={nextShift.confirmation_status} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-md border border-light-outline dark:border-dark-outline">
                <div className="flex items-center gap-gutter-sm">
                  <Clock className="w-4 h-4 text-light-primary shrink-0" />
                  <div>
                    <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                      Hora de llegada
                    </span>
                    <span className="font-title text-title-md tabular-nums">
                      {nextShift.arrival_time_local}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-gutter-sm">
                  <Calendar className="w-4 h-4 text-light-primary shrink-0" />
                  <div>
                    <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                      Reunión
                    </span>
                    <span className="font-title text-title-md tabular-nums">
                      {nextShift.start_time_local} – {nextShift.end_time_local}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-gutter-sm">
                  <MapPin className="w-4 h-4 text-light-primary shrink-0" />
                  <div className="min-w-0">
                    <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                      Ubicación
                    </span>
                    <span className="font-title text-title-md truncate block">
                      {nextShiftEvent.location}
                    </span>
                  </div>
                </div>
              </div>

              {nextShift.version > 1 && nextShift.confirmation_status === 'pending' && (
                <div className="rounded-lg border border-light-warning bg-light-warning-container/40 dark:bg-dark-warning-container/30 px-gutter-md py-gutter-sm text-body-md text-light-on-warning-container dark:text-dark-on-warning-container">
                  Este turno tuvo una actualización reciente (versión {nextShift.version}). Por favor
                  vuelve a confirmar tu asistencia.
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-light-outline dark:border-dark-outline">
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  {nextShift.confirmation_status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleConfirmShift(nextShift)}
                        className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90"
                      >
                        <Check className="w-4 h-4" />
                        <span>Confirmar turno</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectTarget(nextShift)}
                        className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-lg hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                      >
                        <X className="w-4 h-4" />
                        <span>Rechazar</span>
                      </button>
                    </>
                  )}
                  <Link
                    to={`/reemplazos?assignmentId=${nextShift.id}`}
                    className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                  >
                    <Repeat className="w-4 h-4" />
                    <span>Solicitar reemplazo</span>
                  </Link>
                </div>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowCalMenu((v) => !v)}
                    className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                  >
                    <Download className="w-4 h-4" />
                    <span>Agregar a calendario</span>
                  </button>
                  {showCalMenu && (
                    <div className="absolute right-0 mt-1 w-60 rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xs shadow-lg z-20 flex flex-col">
                      <a
                        href={buildGoogleCalendarEventUrl({
                          assignment: nextShift,
                          event: nextShiftEvent,
                          ministry: nextShiftMinistry,
                          role: nextShiftRole,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setShowCalMenu(false)}
                        className="flex items-center justify-between px-gutter-sm py-gutter-xs rounded text-body-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                      >
                        <span>Google Calendar</span>
                        <ExternalLink className="w-3.5 h-3.5 text-light-on-surface-muted" />
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          handleDownloadShiftIcs(nextShift);
                          setShowCalMenu(false);
                        }}
                        className="flex items-center justify-between px-gutter-sm py-gutter-xs rounded text-body-md text-left hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                      >
                        <span>Descargar archivo .ICS</span>
                        <Download className="w-3.5 h-3.5 text-light-on-surface-muted" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </article>
          ) : (
            <EmptyState
              title="No tienes turnos publicados próximos"
              description="Cuando el líder de tu ministerio publique la planificación, tus próximos turnos aparecerán aquí para confirmar."
              action={
                <Link
                  to="/calendario"
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
                >
                  Ver calendario general
                </Link>
              }
            />
          )}
        </section>

        {/* Grid inferior: Próximos servicios + Alertas + Mis ministerios */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-start">
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-title-lg">Próximas reuniones de la iglesia</h2>
              <Link
                to="/calendario"
                className="font-label text-label-md text-light-primary hover:underline"
              >
                Calendario
              </Link>
            </div>
            {isSupabaseEvents ? (
              sbEventsLoading ? (
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Consultando próximas reuniones en Supabase...
                </p>
              ) : sbEventsError ? (
                <p className="text-body-md text-light-error">
                  {sbEventsError.message}
                </p>
              ) : sbUpcomingEvents.length === 0 ? (
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  No hay reuniones próximas programadas todavía.
                </p>
              ) : (
                <div className="divide-y divide-light-outline dark:divide-dark-outline">
                  {sbUpcomingEvents.map(({ raw, local }) => (
                    <Link
                      key={raw.id}
                      to={`/eventos/${raw.id}`}
                      className="py-gutter-sm flex items-center justify-between gap-gutter-sm hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50 px-gutter-xs rounded"
                    >
                      <div className="min-w-0">
                        <p className="font-title text-title-md truncate">{raw.name}</p>
                        <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums truncate">
                          {formatDateShortEs(local.dateLocal)} · {local.startTimeLocal} –{' '}
                          {local.endTimeLocal}
                          {raw.location ? ` · ${raw.location}` : ''}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-light-on-surface-muted shrink-0" />
                    </Link>
                  ))}
                </div>
              )
            ) : isSupabaseAuth ? (
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                El módulo de reuniones y calendario aún no está habilitado en Supabase. No se muestran
                reuniones de demostración en sesiones reales.
              </p>
            ) : upcomingEvents.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                No hay reuniones programadas próximamente.
              </p>
            ) : (
              <div className="divide-y divide-light-outline dark:divide-dark-outline">
                {upcomingEvents.map((ev) => (
                  <Link
                    key={ev.id}
                    to={`/eventos/${ev.id}`}
                    className="py-gutter-sm flex items-center justify-between gap-gutter-sm hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50 px-gutter-xs rounded"
                  >
                    <div>
                      <p className="font-title text-title-md">{ev.title}</p>
                      <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                        {formatDateShortEs(ev.date_local)} · {ev.start_time_local} –{' '}
                        {ev.end_time_local}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-light-on-surface-muted shrink-0" />
                  </Link>
                ))}
              </div>
            )}
          </section>

          <div className="flex flex-col gap-gutter-lg">
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="font-title text-title-lg">Alertas recientes</h2>
                  {isSupabaseNotifications && sbBell.unreadCount > 0 && (
                    <span className="px-gutter-xs py-0.5 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-sm tabular-nums">
                      {sbBell.unreadCount} sin leer
                    </span>
                  )}
                </div>
                <Link
                  to="/notificaciones"
                  className="font-label text-label-md text-light-primary hover:underline"
                >
                  Ver todas
                </Link>
              </div>
              {isSupabaseNotifications ? (
                sbBell.isLoading ? (
                  <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    Consultando tus notificaciones en Supabase...
                  </p>
                ) : sbBell.error ? (
                  <p className="text-body-md text-light-error">{sbBell.error.message}</p>
                ) : sbBell.recentNotifications.filter((n) => !n.is_read).length === 0 ? (
                  <div className="flex items-center gap-gutter-sm text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    <Bell className="w-4 h-4 shrink-0" />
                    <span>Estás al día. No tienes notificaciones sin leer.</span>
                  </div>
                ) : (
                  <div className="flex flex-col gap-gutter-sm">
                    {sbBell.recentNotifications
                      .filter((n) => !n.is_read)
                      .slice(0, 3)
                      .map((n) => {
                        const local = utcIsoToLocalSantiago(n.created_at);
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={async () => {
                              try {
                                await sbBell.markAsRead(n.id);
                              } catch {
                                // ignore mark read transient error before redirect
                              }
                              if (n.action_url) {
                                const dest = resolveSafeNotificationDestination({
                                  actionUrl: n.action_url,
                                  currentUser,
                                  permissions: currentPermissions,
                                  activeMinistryIds: allMinistryIds,
                                });
                                if (dest.allowed && dest.path) {
                                  navigate(dest.path);
                                  return;
                                }
                                showToast(
                                  dest.reason ?? 'No fue posible abrir el destino indicado.',
                                  'warning'
                                );
                              }
                              navigate('/notificaciones');
                            }}
                            className="w-full text-left rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm hover:border-light-primary transition-colors"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-title text-title-md truncate">{n.title}</p>
                              <span className="text-label-sm text-light-on-surface-muted tabular-nums shrink-0">
                                {formatDateShortEs(local.dateLocal)} · {local.timeLocal}
                              </span>
                            </div>
                            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted line-clamp-2">
                              {n.message}
                            </p>
                          </button>
                        );
                      })}
                  </div>
                )
              ) : unreadNotifications.length === 0 ? (
                <div className="flex items-center gap-gutter-sm text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  <Bell className="w-4 h-4 shrink-0" />
                  <span>
                    {isSupabaseAuth
                      ? 'Centro de notificaciones aún no habilitado en Supabase.'
                      : 'Estás al día. No tienes notificaciones sin leer.'}
                  </span>
                </div>
              ) : (
                <div className="flex flex-col gap-gutter-sm">
                  {unreadNotifications.map((n) => (
                    <Link
                      key={n.id}
                      to={n.link_path ?? '/notificaciones'}
                      className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm hover:border-light-primary transition-colors"
                    >
                      <p className="font-title text-title-md">{n.title}</p>
                      <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted line-clamp-2">
                        {n.body}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between">
                <h2 className="font-title text-title-lg">Mis ministerios</h2>
                <Link
                  to="/ministerios"
                  className="font-label text-label-md text-light-primary hover:underline"
                >
                  Explorar
                </Link>
              </div>
              {isSupabaseMinistries && sbMinistriesLoading ? (
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Consultando tus ministerios en Supabase...
                </p>
              ) : isSupabaseMinistries && sbMinistriesError ? (
                <p role="alert" className="text-body-md text-light-error dark:text-dark-error">
                  {sbMinistriesError.message}
                </p>
              ) : myMinistries.length === 0 ? (
                <div className="flex items-center gap-gutter-sm text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  <Users className="w-4 h-4" />
                  <span>
                    Aún no perteneces a un ministerio.{' '}
                    <Link to="/ministerios" className="text-light-primary underline">
                      Solicitar ingreso
                    </Link>
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap gap-gutter-sm">
                  {myMinistries.map((m) => (
                    <Link
                      key={m.id}
                      to={`/ministerios/${m.id}`}
                      className="px-gutter-sm py-gutter-xs rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle dark:bg-dark-surface font-label text-label-md hover:border-light-primary"
                    >
                      {m.name}
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* Modal confirmar rechazo con nota */}
      <ConfirmDialog
        open={Boolean(rejectTarget)}
        title="Rechazar turno asignado"
        description="Al rechazar este turno, tu cupo quedará vacante y se notificará automáticamente al líder del ministerio."
        confirmLabel="Sí, rechazar turno"
        destructive
        onCancel={() => {
          setRejectTarget(null);
          setRejectNote('');
        }}
        onConfirm={handleRejectConfirm}
      />

      {/* Modal confirmar rechazo en Supabase */}
      <ConfirmDialog
        open={Boolean(sbRejectTarget)}
        title="Rechazar turno asignado"
        description={
          sbRejectTarget
            ? `¿Seguro que deseas rechazar tu turno de ${sbRejectTarget.role_name} en ${sbRejectTarget.event_name}? Tu cupo quedará disponible para que el líder asigne a otro servidor.`
            : ''
        }
        confirmLabel="Sí, rechazar turno"
        destructive
        onCancel={() => setSbRejectTarget(null)}
        onConfirm={() => void handleSupabaseRejectConfirm()}
      />
    </AppShell>
  );
};
