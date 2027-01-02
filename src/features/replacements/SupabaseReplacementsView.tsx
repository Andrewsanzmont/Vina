import { interfaceMessage } from '../../lib/interfaceMessage';
import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  RefreshCw,
  Repeat,
  UserCheck,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { useSupabasePersonalCalendar } from '../../hooks/useSupabasePersonalCalendar';
import { useSupabaseReplacements } from '../../hooks/useSupabaseReplacements';
import { formatSupabaseEventLocalTimes } from '../../services/supabase/supabaseEventsService';
import { formatPersonalCalendarLocalTimes } from '../../services/supabase/supabasePersonalCalendarService';
import { formatAssignmentStatusLabel } from '../../services/supabase/supabasePlanningService';
import {
  formatSupabaseReplacementStatusLabel,
  getEligibleReplacementCandidates,
} from '../../services/supabase/supabaseReplacementsService';
import type {
  SupabasePublicAssignmentRow,
  SupabaseReplacementRequestRow,
  SupabaseReplacementStatus,
} from '../../types/domain';
import {
  formatDateShortEs,
  getTodayLocalSantiago,
  utcIsoToLocalSantiago,
} from '../../utils/datetime';

function getReplacementStatusBadgeClass(status: SupabaseReplacementStatus): string {
  switch (status) {
    case 'completed':
      return 'bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container';
    case 'approved':
      return 'bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container';
    case 'rejected':
    case 'cancelled':
      return 'bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container';
    case 'pending':
      return 'bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container';
  }
}

export const SupabaseReplacementsView: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { currentUser } = usePlatform();
  const { showToast } = useToast();

  const todayLocal = getTodayLocalSantiago();

  const {
    ministries,
    teams,
    serviceRoles,
    ministryMemberships,
    teamMemberships,
    userServiceRoles,
    profilesById: ministryProfilesById,
  } = useSupabaseMinistries();

  const { shifts: myShifts } = useSupabasePersonalCalendar({
    startDate: todayLocal,
    includeInactive: false,
  });

  const {
    isAdmin,
    manageableMinistryIds,
    bundle,
    isLoading,
    error,
    refetch,
    requestReplacement,
    resolveReplacement,
    replaceDirect,
    isMutating,
  } = useSupabaseReplacements();

  const canLead = isAdmin || manageableMinistryIds.length > 0;
  const manageableSet = useMemo(
    () => new Set(manageableMinistryIds),
    [manageableMinistryIds]
  );

  // Solo turnos confirmados y vigentes del servidor pueden solicitar reemplazo
  const myConfirmedUpcomingShifts = useMemo(
    () =>
      myShifts.filter(
        (s) =>
          s.event_date >= todayLocal &&
          s.event_status === 'scheduled' &&
          s.assignment_status === 'confirmed'
      ),
    [myShifts, todayLocal]
  );

  const preselectedAssignmentId = searchParams.get('assignmentId') ?? '';
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(
    preselectedAssignmentId
  );
  const [proposedUserId, setProposedUserId] = useState('');
  const [reason, setReason] = useState('');

  // Filtros panel líder
  const [leaderMinistryFilter, setLeaderMinistryFilter] = useState('all');
  const [leaderStatusFilter, setLeaderStatusFilter] = useState<'all' | SupabaseReplacementStatus>(
    'pending'
  );
  const [leaderChosenReplacement, setLeaderChosenReplacement] = useState<
    Record<string, string>
  >({});
  const [directReplacementChoice, setDirectReplacementChoice] = useState<
    Record<string, string>
  >({});

  const [rejectConfirmReq, setRejectConfirmReq] =
    useState<SupabaseReplacementRequestRow | null>(null);
  const [directReplaceConfirm, setDirectReplaceConfirm] = useState<{
    assignment: SupabasePublicAssignmentRow;
    replacementUserId: string;
    replacementName: string;
  } | null>(null);

  const mergedProfilesById = useMemo(
    () => ({
      ...ministryProfilesById,
      ...bundle.profilesById,
    }),
    [bundle.profilesById, ministryProfilesById]
  );

  const activeAssignmentId =
    selectedAssignmentId &&
    myConfirmedUpcomingShifts.some((s) => s.assignment_id === selectedAssignmentId)
      ? selectedAssignmentId
      : myConfirmedUpcomingShifts[0]?.assignment_id ?? '';

  const activeShift = myConfirmedUpcomingShifts.find(
    (s) => s.assignment_id === activeAssignmentId
  );

  const candidatesForMyShift = useMemo(() => {
    if (!activeShift || !currentUser) return [];
    return getEligibleReplacementCandidates({
      ministryId: activeShift.ministry_id,
      serviceRoleId: activeShift.role_id,
      teamId: activeShift.team_id,
      excludeUserId: currentUser.id,
      ministryMemberships,
      userServiceRoles,
      teamMemberships,
      profilesById: mergedProfilesById,
    });
  }, [
    activeShift,
    currentUser,
    mergedProfilesById,
    ministryMemberships,
    teamMemberships,
    userServiceRoles,
  ]);

  const ministriesById = useMemo(
    () => Object.fromEntries(ministries.map((m) => [m.id, m])),
    [ministries]
  );
  const rolesById = useMemo(
    () => Object.fromEntries(serviceRoles.map((r) => [r.id, r])),
    [serviceRoles]
  );
  const teamsById = useMemo(
    () => Object.fromEntries(teams.map((t) => [t.id, t])),
    [teams]
  );

  // Solicitudes donde el servidor actual es solicitante o propuesto
  const myServerRequests = useMemo(() => {
    if (!currentUser) return [];
    return bundle.requests.filter(
      (r) => r.requested_by === currentUser.id || r.proposed_user_id === currentUser.id
    );
  }, [bundle.requests, currentUser]);

  // Solicitudes visibles para líderes/admin de sus ministerios
  const leaderRequests = useMemo(() => {
    if (!canLead) return [];
    return bundle.requests.filter((r) => {
      const a = bundle.assignmentsById[r.assignment_id];
      if (!a) return isAdmin;
      const inScope = isAdmin || manageableSet.has(a.ministry_id);
      if (!inScope) return false;
      if (leaderMinistryFilter !== 'all' && a.ministry_id !== leaderMinistryFilter) {
        return false;
      }
      if (leaderStatusFilter !== 'all' && r.status !== leaderStatusFilter) {
        return false;
      }
      return true;
    });
  }, [
    bundle.assignmentsById,
    bundle.requests,
    canLead,
    isAdmin,
    leaderMinistryFilter,
    leaderStatusFilter,
    manageableSet,
  ]);

  // Asignaciones publicadas que un líder puede reemplazar directamente con vc_replace_assignment
  const directReplaceAssignments = useMemo(() => {
    if (!canLead) return [];
    return bundle.leaderManageablePublishedAssignments
      .filter((a) => {
        if (leaderMinistryFilter !== 'all' && a.ministry_id !== leaderMinistryFilter) {
          return false;
        }
        const ev = bundle.eventsById[a.event_id];
        if (ev && ev.status === 'cancelled') return false;
        const localDate = ev
          ? formatSupabaseEventLocalTimes(ev).dateLocal
          : utcIsoToLocalSantiago(a.starts_at).dateLocal;
        return localDate >= todayLocal;
      })
      .sort((a, b) => {
        // Priorizar turnos rechazados primero
        if (a.status === 'rejected' && b.status !== 'rejected') return -1;
        if (b.status === 'rejected' && a.status !== 'rejected') return 1;
        return a.starts_at.localeCompare(b.starts_at);
      });
  }, [
    bundle.eventsById,
    bundle.leaderManageablePublishedAssignments,
    canLead,
    leaderMinistryFilter,
    todayLocal,
  ]);

  if (!currentUser) return null;

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift) return;
    try {
      await requestReplacement({
        assignmentId: activeShift.assignment_id,
        proposedUserId: proposedUserId || null,
        reason: reason.trim() || null,
      });
      setProposedUserId('');
      setReason('');
      showToast({
        variant: 'success',
        title: 'Solicitud de reemplazo enviada',
        description:
          'Tu turno sigue asignado a ti hasta que el líder apruebe el reemplazo y el nuevo servidor lo confirme.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'No se pudo enviar la solicitud',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleApproveRequest = async (req: SupabaseReplacementRequestRow) => {
    const chosenId = leaderChosenReplacement[req.id] ?? req.proposed_user_id ?? '';
    if (!chosenId) {
      showToast({
        variant: 'warning',
        title: 'Selecciona un reemplazante',
        description:
          'Elige una persona habilitada para asignar el reemplazo y esperar su confirmación.',
      });
      return;
    }
    try {
      await resolveReplacement({
        requestId: req.id,
        approved: true,
        replacementUserId: chosenId,
      });
      showToast({
        variant: 'success',
        title: 'Reemplazo aprobado',
        description:
          'Se asignó al reemplazante en estado pendiente y se espera su confirmación.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'No se pudo aprobar el reemplazo',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleRejectRequestConfirm = async () => {
    if (!rejectConfirmReq) return;
    try {
      await resolveReplacement({
        requestId: rejectConfirmReq.id,
        approved: false,
        replacementUserId: null,
      });
      setRejectConfirmReq(null);
      showToast({
        variant: 'info',
        title: 'Solicitud rechazada',
        description: 'El servidor original mantiene su turno confirmado.',
      });
    } catch (err) {
      setRejectConfirmReq(null);
      showToast({
        variant: 'error',
        title: 'No se pudo rechazar la solicitud',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleConfirmDirectReplace = async () => {
    if (!directReplaceConfirm) return;
    try {
      await replaceDirect({
        assignmentId: directReplaceConfirm.assignment.id,
        replacementUserId: directReplaceConfirm.replacementUserId,
      });
      setDirectReplaceConfirm(null);
      showToast({
        variant: 'success',
        title: 'Reemplazo directo registrado',
        description:
          'Se asignó al nuevo servidor en estado pendiente para que confirme su turno.',
      });
    } catch (err) {
      setDirectReplaceConfirm(null);
      showToast({
        variant: 'error',
        title: 'No se pudo realizar el reemplazo directo',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  return (
    <AppShell
      title="Gestión de reemplazos"
      subtitle="Solicita un reemplazo para un turno confirmado o gestiona reemplazos aprobados por liderazgo"
      headerActions={
        <button
          type="button"
          onClick={() => void refetch()}
          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Actualizar</span>
        </button>
      }
      maxWidthClass="max-w-6xl"
    >
      <div className="flex flex-col gap-gutter-lg">
        {error && (
          <div className="rounded-xl border border-light-error bg-light-error-container/30 p-gutter-md flex items-start gap-2 text-light-on-error-container dark:text-dark-on-error-container">
            <AlertCircle className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
            <span>{interfaceMessage(error.message)}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start">
          {/* Formulario servidor: Solicitar reemplazo */}
          <form
            onSubmit={handleSubmitRequest}
            className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
          >
            <h2 className="font-title text-title-lg">Solicitar reemplazo</h2>

            {myConfirmedUpcomingShifts.length === 0 ? (
              <div className="flex flex-col gap-gutter-sm text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                <p>
                  Solo puedes solicitar reemplazo sobre turnos próximos que ya hayas{' '}
                  <strong>confirmado</strong>.
                </p>
                <Link
                  to="/mi-calendario"
                  className="font-label text-label-md text-light-primary hover:underline"
                >
                  Ir a Mis turnos
                </Link>
              </div>
            ) : (
              <>
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Turno confirmado</span>
                  <select
                    value={activeAssignmentId}
                    onChange={(e) => {
                      setSelectedAssignmentId(e.target.value);
                      setProposedUserId('');
                    }}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                  >
                    {myConfirmedUpcomingShifts.map((s) => {
                      const local = formatPersonalCalendarLocalTimes(s);
                      return (
                        <option key={s.assignment_id} value={s.assignment_id}>
                          {formatDateShortEs(local.dateLocal)} · {local.startTimeLocal} ·{' '}
                          {s.ministry_name} ({s.role_name})
                        </option>
                      );
                    })}
                  </select>
                </label>

                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">
                    Proponer persona habilitada (opcional)
                  </span>
                  <select
                    value={proposedUserId}
                    onChange={(e) => setProposedUserId(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                  >
                    <option value="">Sin propuesta (el líder elegirá)</option>
                    {candidatesForMyShift.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.full_name}
                      </option>
                    ))}
                  </select>
                  <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    Mostrando miembros activos habilitados en la función
                    {activeShift?.team_name ? ` (${activeShift.team_name})` : ''}. Al enviar se revisarán la disponibilidad y los conflictos.
                  </span>
                </label>

                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">
                    Motivo privado para tu líder (opcional)
                  </span>
                  <textarea
                    rows={2}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Solo visible para ti y los líderes autorizados de tu ministerio..."
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                  />
                </label>

                <button
                  type="submit"
                  disabled={isMutating}
                  className="inline-flex items-center justify-center gap-1 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
                >
                  <Repeat className="w-4 h-4" />
                  <span>{isMutating ? 'Enviando...' : 'Enviar solicitud'}</span>
                </button>
              </>
            )}
          </form>

          {/* Mis solicitudes personales */}
          <section className="lg:col-span-2 flex flex-col gap-gutter-md">
            <h2 className="font-title text-title-lg">
              Mis solicitudes de reemplazo ({myServerRequests.length})
            </h2>

            {isLoading ? (
              <p className="text-body-md text-light-on-surface-muted">
                Cargando solicitudes...
              </p>
            ) : myServerRequests.length === 0 ? (
              <EmptyState
                icon={<Repeat className="w-5 h-5" />}
                title="No tienes solicitudes de reemplazo"
                description="Cuando solicites reemplazo para un turno confirmado o te propongan como reemplazante, podrás seguir su estado aquí."
              />
            ) : (
              <div className="flex flex-col gap-gutter-sm">
                {myServerRequests.map((req) => {
                  const origAssign = bundle.assignmentsById[req.assignment_id];
                  const replAssign = req.replacement_assignment_id
                    ? bundle.assignmentsById[req.replacement_assignment_id]
                    : undefined;
                  const ev = origAssign ? bundle.eventsById[origAssign.event_id] : undefined;
                  const min = origAssign ? ministriesById[origAssign.ministry_id] : undefined;
                  const role = origAssign ? rolesById[origAssign.service_role_id] : undefined;

                  const requesterName =
                    mergedProfilesById[req.requested_by]?.full_name ?? 'Servidor';
                  const proposedName = req.proposed_user_id
                    ? mergedProfilesById[req.proposed_user_id]?.full_name ?? 'Servidor propuesto'
                    : null;
                  const assignedReplName = replAssign?.user_id
                    ? mergedProfilesById[replAssign.user_id]?.full_name ?? 'Reemplazante'
                    : null;

                  const canSeeReason =
                    req.requested_by === currentUser.id ||
                    (origAssign &&
                      (isAdmin || manageableSet.has(origAssign.ministry_id)));

                  const localStart = origAssign
                    ? utcIsoToLocalSantiago(origAssign.starts_at)
                    : null;
                  const evLocal = ev ? formatSupabaseEventLocalTimes(ev) : null;

                  return (
                    <article
                      key={req.id}
                      className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <span className="text-label-sm text-light-on-surface-muted">
                            {min?.name ?? 'Ministerio'} · {role?.name ?? 'Función'}
                          </span>
                          <h3 className="font-title text-title-md tabular-nums">
                            {ev?.name ?? 'Reunión'} ·{' '}
                            {evLocal
                              ? `${formatDateShortEs(evLocal.dateLocal)} ${evLocal.startTimeLocal}`
                              : localStart
                              ? `${formatDateShortEs(localStart.dateLocal)} ${localStart.timeLocal}`
                              : ''}
                          </h3>
                          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            Solicitante: <strong>{requesterName}</strong>
                            {proposedName ? ` · Propuesto: ${proposedName}` : ''}
                            {assignedReplName ? ` · Asignado: ${assignedReplName}` : ''}
                          </p>
                        </div>
                        <span
                          className={`px-gutter-sm py-0.5 rounded-full font-label text-label-sm ${getReplacementStatusBadgeClass(
                            req.status
                          )}`}
                        >
                          {formatSupabaseReplacementStatusLabel(req.status)}
                        </span>
                      </div>

                      {req.status === 'pending' && req.requested_by === currentUser.id && (
                        <p className="text-label-md text-light-on-warning-container dark:text-dark-on-warning-container bg-light-warning-container/30 dark:bg-dark-warning-container/30 rounded px-gutter-sm py-gutter-xs">
                          Mientras la solicitud esté pendiente, sigues siendo el responsable
                          asignado de este turno.
                        </p>
                      )}

                      {req.status === 'approved' &&
                        replAssign?.user_id === currentUser.id && (
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-light-primary-container/30 dark:bg-dark-primary-container/30 rounded px-gutter-sm py-gutter-xs">
                            <span className="text-label-md">
                              Fuiste asignado como reemplazante. Confirma tu turno para cerrar el
                              reemplazo.
                            </span>
                            <Link
                              to="/mi-calendario"
                              className="px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary font-label text-label-sm"
                            >
                              Ir a Mis turnos
                            </Link>
                          </div>
                        )}

                      {canSeeReason && req.reason && (
                        <p className="text-label-md text-light-on-surface-muted">
                          Motivo privado: {req.reason}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Panel exclusivo de líderes / administradores */}
        {canLead && (
          <div className="flex flex-col gap-gutter-lg pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div>
                <h2 className="font-headline text-headline-md">
                  Gestión de líderes y administradores
                </h2>
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Aprueba o rechaza solicitudes de reemplazo o reasigna directamente turnos
                  publicados o rechazados.
                </p>
              </div>
              <div className="flex flex-wrap gap-gutter-sm">
                <select
                  aria-label="Filtrar por ministerio"
                  value={leaderMinistryFilter}
                  onChange={(e) => setLeaderMinistryFilter(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  <option value="all">Todos mis ministerios</option>
                  {ministries
                    .filter((m) => isAdmin || manageableSet.has(m.id))
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
                <select
                  aria-label="Filtrar por estado"
                  value={leaderStatusFilter}
                  onChange={(e) =>
                    setLeaderStatusFilter(
                      e.target.value as 'all' | SupabaseReplacementStatus
                    )
                  }
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  <option value="pending">Pendientes de revisión</option>
                  <option value="approved">Esperando confirmación</option>
                  <option value="completed">Reemplazo confirmado</option>
                  <option value="rejected">Rechazadas</option>
                  <option value="all">Todos los estados</option>
                </select>
              </div>
            </div>

            {/* Solicitudes para aprobar/rechazar */}
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <h3 className="font-title text-title-lg">
                Solicitudes del ministerio ({leaderRequests.length})
              </h3>
              {leaderRequests.length === 0 ? (
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  No hay solicitudes de reemplazo que coincidan con los filtros seleccionados.
                </p>
              ) : (
                <div className="flex flex-col gap-gutter-md">
                  {leaderRequests.map((req) => {
                    const origAssign = bundle.assignmentsById[req.assignment_id];
                    const ev = origAssign ? bundle.eventsById[origAssign.event_id] : undefined;
                    const min = origAssign ? ministriesById[origAssign.ministry_id] : undefined;
                    const role = origAssign ? rolesById[origAssign.service_role_id] : undefined;
                    const reqTeamId = origAssign?.event_requirement_id
                      ? bundle.requirementsById[origAssign.event_requirement_id]?.team_id ?? null
                      : null;
                    const team = reqTeamId ? teamsById[reqTeamId] : undefined;

                    const origName =
                      mergedProfilesById[req.requested_by]?.full_name ?? 'Servidor';
                    const proposedName = req.proposed_user_id
                      ? mergedProfilesById[req.proposed_user_id]?.full_name ?? 'Propuesto'
                      : null;

                    const candidates = origAssign
                      ? getEligibleReplacementCandidates({
                          ministryId: origAssign.ministry_id,
                          serviceRoleId: origAssign.service_role_id,
                          teamId: reqTeamId,
                          excludeUserId: req.requested_by,
                          ministryMemberships,
                          userServiceRoles,
                          teamMemberships,
                          profilesById: mergedProfilesById,
                        })
                      : [];

                    const evLocal = ev ? formatSupabaseEventLocalTimes(ev) : null;
                    const chosenValue =
                      leaderChosenReplacement[req.id] ?? req.proposed_user_id ?? '';

                    return (
                      <article
                        key={req.id}
                        className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-md flex flex-col gap-gutter-sm"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <span className="text-label-sm text-light-on-surface-muted">
                              {min?.name ?? 'Ministerio'}
                              {team ? ` · ${team.name}` : ''} · {role?.name ?? 'Función'}
                            </span>
                            <h4 className="font-title text-title-md tabular-nums">
                              {ev?.name ?? 'Reunión'}{' '}
                              {evLocal
                                ? `(${formatDateShortEs(evLocal.dateLocal)} · ${evLocal.startTimeLocal})`
                                : ''}{' '}
                              — {origName}
                            </h4>
                            <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                              Solicitada el{' '}
                              {formatDateShortEs(utcIsoToLocalSantiago(req.created_at).dateLocal)}
                              {proposedName ? ` · Propuesta inicial: ${proposedName}` : ' · Sin propuesta'}
                            </p>
                            {req.reason && (
                              <p className="text-label-md text-light-on-surface dark:text-dark-on-surface mt-1 rounded bg-light-surface-subtle dark:bg-dark-surface px-gutter-sm py-1">
                                Motivo: {req.reason}
                              </p>
                            )}
                          </div>
                          <span
                            className={`px-gutter-sm py-0.5 rounded-full font-label text-label-sm ${getReplacementStatusBadgeClass(
                              req.status
                            )}`}
                          >
                            {formatSupabaseReplacementStatusLabel(req.status)}
                          </span>
                        </div>

                        {req.status === 'pending' && (
                          <div className="pt-gutter-sm border-t border-light-outline dark:border-dark-outline flex flex-wrap items-center gap-gutter-sm">
                            <select
                              aria-label={`Seleccionar reemplazante para ${origName}`}
                              value={chosenValue}
                              onChange={(e) =>
                                setLeaderChosenReplacement((prev) => ({
                                  ...prev,
                                  [req.id]: e.target.value,
                                }))
                              }
                              className="flex-1 min-w-52 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                            >
                              <option value="">Seleccionar servidor habilitado...</option>
                              {candidates.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.full_name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() => void handleApproveRequest(req)}
                              className="inline-flex items-center gap-1 px-gutter-sm py-1.5 rounded bg-light-primary text-light-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Aprobar</span>
                            </button>
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() => setRejectConfirmReq(req)}
                              className="inline-flex items-center gap-1 px-gutter-sm py-1.5 rounded border border-light-outline-strong font-label text-label-sm disabled:opacity-50"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Rechazar</span>
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Reemplazo directo sobre turnos publicados o rechazados */}
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <div>
                <h3 className="font-title text-title-lg">
                  Reemplazo directo en turnos publicados ({directReplaceAssignments.length})
                </h3>
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Reasigna directamente turnos rechazados o turnos publicados vigentes sin
                  descartar la planificación publicada.
                </p>
              </div>

              {directReplaceAssignments.length === 0 ? (
                <p className="text-body-md text-light-on-surface-muted">
                  No hay turnos publicados próximos en tus ministerios.
                </p>
              ) : (
                <div className="flex flex-col gap-gutter-sm">
                  {directReplaceAssignments.slice(0, 20).map((a) => {
                    const ev = bundle.eventsById[a.event_id];
                    const min = ministriesById[a.ministry_id];
                    const role = rolesById[a.service_role_id];
                    const reqTeamId = a.event_requirement_id
                      ? bundle.requirementsById[a.event_requirement_id]?.team_id ?? null
                      : null;
                    const currentAssignedName = a.user_id
                      ? mergedProfilesById[a.user_id]?.full_name ?? 'Servidor'
                      : 'Vacante';

                    const candidates = getEligibleReplacementCandidates({
                      ministryId: a.ministry_id,
                      serviceRoleId: a.service_role_id,
                      teamId: reqTeamId,
                      excludeUserId: a.user_id,
                      ministryMemberships,
                      userServiceRoles,
                      teamMemberships,
                      profilesById: mergedProfilesById,
                    });

                    const chosenReplId = directReplacementChoice[a.id] ?? '';
                    const chosenReplProfile = chosenReplId
                      ? mergedProfilesById[chosenReplId]
                      : undefined;
                    const localStart = utcIsoToLocalSantiago(a.starts_at);

                    return (
                      <div
                        key={a.id}
                        className={`rounded-lg border p-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm ${
                          a.status === 'rejected'
                            ? 'border-light-error bg-light-error-container/15 dark:bg-dark-error-container/15'
                            : 'border-light-outline dark:border-dark-outline'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-title text-title-md">
                              {ev?.name ?? 'Reunión'} · {formatDateShortEs(localStart.dateLocal)}{' '}
                              {localStart.timeLocal}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-light-surface-subtle dark:bg-dark-surface text-label-sm font-label">
                              {formatAssignmentStatusLabel(a.status)}
                            </span>
                          </div>
                          <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            {min?.name} · {role?.name} · Actual:{' '}
                            <strong className="text-light-on-surface dark:text-dark-on-surface">
                              {currentAssignedName}
                            </strong>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-gutter-xs">
                          <select
                            aria-label={`Nuevo servidor para ${role?.name ?? 'turno'}`}
                            value={chosenReplId}
                            onChange={(e) =>
                              setDirectReplacementChoice((prev) => ({
                                ...prev,
                                [a.id]: e.target.value,
                              }))
                            }
                            className="min-w-48 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                          >
                            <option value="">Elegir reemplazo...</option>
                            {candidates.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.full_name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={isMutating || !chosenReplId}
                            onClick={() => {
                              if (!chosenReplId) return;
                              setDirectReplaceConfirm({
                                assignment: a,
                                replacementUserId: chosenReplId,
                                replacementName: chosenReplProfile?.full_name ?? 'Nuevo servidor',
                              });
                            }}
                            className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Reemplazar</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Confirmar rechazo de solicitud de reemplazo */}
      <ConfirmDialog
        open={Boolean(rejectConfirmReq)}
        title="Rechazar solicitud de reemplazo"
        description="Si rechazas esta solicitud, el servidor original conservará su turno confirmado."
        confirmLabel="Sí, rechazar solicitud"
        destructive
        onCancel={() => setRejectConfirmReq(null)}
        onConfirm={() => void handleRejectRequestConfirm()}
      />

      {/* Confirmar reemplazo directo de turno publicado */}
      <ConfirmDialog
        open={Boolean(directReplaceConfirm)}
        title="Confirmar reemplazo directo"
        description={
          directReplaceConfirm
            ? `¿Asignar a ${directReplaceConfirm.replacementName} como reemplazo en este turno publicado? El nuevo servidor recibirá el turno en estado pendiente para su confirmación.`
            : ''
        }
        confirmLabel="Sí, reemplazar servidor"
        onCancel={() => setDirectReplaceConfirm(null)}
        onConfirm={() => void handleConfirmDirectReplace()}
      />
    </AppShell>
  );
};
