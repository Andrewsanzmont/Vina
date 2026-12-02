import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Repeat, X } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { validateAssignmentCandidate } from '../../services/conflictEngine';
import {
  canApproveReplacement,
  getManageableMinistryIds,
} from '../../services/permissions';
import { approveReplacementRequest } from '../../services/schedulingService';
import { formatDateShortEs, getTodayLocalSantiago } from '../../utils/datetime';
import { createUuid } from '../../lib/uuid';
import { SupabaseReplacementsView } from './SupabaseReplacementsView';

export const ReplacementsPage: React.FC = () => {
  const { isSupabaseAuth, isSupabaseServices, currentUser } = usePlatform();
  if (isSupabaseServices) {
    if (!currentUser) return null;
    return <SupabaseReplacementsView />;
  }
  if (isSupabaseAuth) {
    if (!currentUser) return null;
    return (
      <AppShell
        title="Gestión de reemplazos"
        subtitle="Solicitudes y aprobación de reemplazos de servicio"
        maxWidthClass="max-w-5xl"
      >
        <ModuleNotEnabledNotice
          title="Reemplazos aún no conectados a Supabase"
          description="El módulo de solicitudes y aprobación de reemplazos todavía no está conectado a Supabase en esta etapa."
        />
      </AppShell>
    );
  }
  return <DemoReplacementsPage />;
};

const DemoReplacementsPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { db, currentUser, currentPermissions, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const preselectedAssignmentId = searchParams.get('assignmentId') ?? '';
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(preselectedAssignmentId);
  const [proposedProfileId, setProposedProfileId] = useState('');
  const [notes, setNotes] = useState('');
  const [leaderChosenReplacement, setLeaderChosenReplacement] = useState<Record<string, string>>({});

  const todayLocal = getTodayLocalSantiago();

  const myEligibleShifts = useMemo(() => {
    if (!db || !currentUser) return [];
    return db.assignments.filter((a) => {
      if (a.profile_id !== currentUser.id || a.is_draft) return false;
      if (
        a.confirmation_status !== 'pending' &&
        a.confirmation_status !== 'confirmed'
      ) {
        return false;
      }
      const ev = db.events.find((e) => e.id === a.event_id);
      return Boolean(ev && ev.status === 'scheduled' && ev.date_local >= todayLocal);
    });
  }, [db, currentUser, todayLocal]);

  const activeAssignmentId =
    selectedAssignmentId && myEligibleShifts.some((s) => s.id === selectedAssignmentId)
      ? selectedAssignmentId
      : myEligibleShifts[0]?.id ?? '';

  const activeAssignment = myEligibleShifts.find((s) => s.id === activeAssignmentId);

  // Candidatos válidos para proponer como reemplazo del turno seleccionado
  const validCandidatesForMyShift = useMemo(() => {
    if (!db || !activeAssignment) return [];
    const ev = db.events.find((e) => e.id === activeAssignment.event_id);
    if (!ev) return [];
    return db.profiles.filter((prof) => {
      if (prof.id === activeAssignment.profile_id) return false;
      const res = validateAssignmentCandidate({
        candidateProfileId: prof.id,
        event: ev,
        ministryId: activeAssignment.ministry_id,
        serviceRoleId: activeAssignment.service_role_id,
        arrivalAtUtc: activeAssignment.arrival_at_utc,
        startsAtUtc: activeAssignment.starts_at_utc,
        endsAtUtc: activeAssignment.ends_at_utc,
        ignoreAssignmentId: activeAssignment.id,
        profiles: db.profiles,
        ministries: db.ministries,
        serviceRoles: db.serviceRoles,
        ministryMemberships: db.ministryMemberships,
        userServiceRoles: db.userServiceRoles,
        availabilities: db.availabilities,
        assignments: db.assignments,
        events: db.events,
        eventMinistries: db.eventMinistries,
        roleCompatibilities: db.roleCompatibilities,
      });
      return res.valid;
    });
  }, [db, activeAssignment]);

  if (!db || !currentUser) return null;

  const manageableMinistryIds = getManageableMinistryIds(
    currentUser,
    currentPermissions,
    db.ministries.map((m) => m.id)
  );

  const visibleRequests = db.replacementRequests.filter(
    (r) =>
      r.original_profile_id === currentUser.id ||
      r.proposed_profile_id === currentUser.id ||
      manageableMinistryIds.includes(r.ministry_id)
  );

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAssignment) return;
    const nowIso = new Date().toISOString();
    const requestId = createUuid();
    const ev = db.events.find((x) => x.id === activeAssignment.event_id);
    const role = db.serviceRoles.find((x) => x.id === activeAssignment.service_role_id);

    await updateDatabase((prev) => {
      const leaders = Array.from(
        new Set(
          prev.permissionAssignments
            .filter(
              (p) =>
                (p.role === 'ministry_leader' && p.ministry_id === activeAssignment.ministry_id) ||
                p.role === 'general_admin'
            )
            .map((p) => p.profile_id)
        )
      );

      return {
        ...prev,
        assignments: prev.assignments.map((a) =>
          a.id === activeAssignment.id
            ? { ...a, confirmation_status: 'replacement_requested', updated_at: nowIso }
            : a
        ),
        replacementRequests: [
          {
            id: requestId,
            assignment_id: activeAssignment.id,
            event_id: activeAssignment.event_id,
            ministry_id: activeAssignment.ministry_id,
            service_role_id: activeAssignment.service_role_id,
            original_profile_id: currentUser.id,
            proposed_profile_id: proposedProfileId || null,
            status: proposedProfileId ? 'pending_leader' : 'open',
            notes: notes.trim() || undefined,
            created_at: nowIso,
            updated_at: nowIso,
          },
          ...prev.replacementRequests,
        ],
        notifications: [
          ...leaders.map((leaderId) => ({
            id: createUuid(),
            organization_id: prev.organization.id,
            recipient_profile_id: leaderId,
            type: 'replacement_requested' as const,
            title: `Solicitud de reemplazo · ${role?.name ?? ''}`,
            body: `${currentUser.full_name} solicitó reemplazo para el ${ev ? formatDateShortEs(ev.date_local) : ''} (${activeAssignment.start_time_local}).`,
            link_path: '/reemplazos',
            related_entity_id: requestId,
            read_at: null,
            email_queued: true,
            created_at: nowIso,
          })),
          ...prev.notifications,
        ],
      };
    });

    setProposedProfileId('');
    setNotes('');
    showToast('Solicitud de reemplazo enviada al líder de ministerio.', 'success');
  };

  const handleApprove = async (requestId: string) => {
    const req = db.replacementRequests.find((r) => r.id === requestId);
    if (!req) return;
    const chosen = leaderChosenReplacement[requestId] || req.proposed_profile_id || undefined;
    await updateDatabase((prev) => {
      const result = approveReplacementRequest({
        organizationId: prev.organization.id,
        leaderProfileId: currentUser.id,
        requestId,
        chosenReplacementProfileId: chosen,
        replacementRequests: prev.replacementRequests,
        assignments: prev.assignments,
        events: prev.events,
        ministries: prev.ministries,
        serviceRoles: prev.serviceRoles,
        profiles: prev.profiles,
        ministryMemberships: prev.ministryMemberships,
        userServiceRoles: prev.userServiceRoles,
        availabilities: prev.availabilities,
        eventMinistries: prev.eventMinistries,
        roleCompatibilities: prev.roleCompatibilities,
        notifications: prev.notifications,
        auditLogs: prev.auditLogs,
      });

      if (!result.success) {
        showToast(result.error ?? 'No se pudo aprobar el reemplazo.', 'error');
        return prev;
      }

      showToast('Reemplazo aprobado y nuevo servidor notificado.', 'success');
      return {
        ...prev,
        replacementRequests: result.replacementRequests,
        assignments: result.assignments,
        notifications: result.notifications,
        auditLogs: result.auditLogs,
      };
    });
  };

  const handleReject = async (requestId: string) => {
    const nowIso = new Date().toISOString();
    const req = db.replacementRequests.find((r) => r.id === requestId);
    if (!req) return;
    await updateDatabase((prev) => ({
      ...prev,
      replacementRequests: prev.replacementRequests.map((r) =>
        r.id === requestId
          ? {
              ...r,
              status: 'rejected',
              reviewed_by: currentUser.id,
              reviewed_at: nowIso,
              updated_at: nowIso,
            }
          : r
      ),
      assignments: prev.assignments.map((a) =>
        a.id === req.assignment_id
          ? { ...a, confirmation_status: 'pending', updated_at: nowIso }
          : a
      ),
    }));
    showToast('Solicitud de reemplazo rechazada.', 'info');
  };

  return (
    <AppShell
      title="Gestión de reemplazos"
      subtitle="Solicita cobertura para un turno o aprueba reemplazos validados manteniendo trazabilidad sin doble ocupación"
      maxWidthClass="max-w-5xl"
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start">
        {/* Formulario solicitar reemplazo */}
        <form
          onSubmit={handleCreateRequest}
          className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
        >
          <h2 className="font-title text-title-lg">Solicitar reemplazo</h2>
          {myEligibleShifts.length === 0 ? (
            <p className="text-body-md text-light-on-surface-muted">
              No tienes turnos publicados próximos disponibles para solicitar reemplazo.
            </p>
          ) : (
            <>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Turno a reemplazar</span>
                <select
                  value={activeAssignmentId}
                  onChange={(e) => {
                    setSelectedAssignmentId(e.target.value);
                    setProposedProfileId('');
                  }}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  {myEligibleShifts.map((s) => {
                    const ev = db.events.find((e) => e.id === s.event_id);
                    const role = db.serviceRoles.find((r) => r.id === s.service_role_id);
                    return (
                      <option key={s.id} value={s.id}>
                        {ev ? formatDateShortEs(ev.date_local) : ''} {s.start_time_local} ·{' '}
                        {role?.name}
                      </option>
                    );
                  })}
                </select>
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">
                  Proponer reemplazante habilitado (opcional)
                </span>
                <select
                  value={proposedProfileId}
                  onChange={(e) => setProposedProfileId(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  <option value="">Dejar abierto para que el líder asigne</option>
                  {validCandidatesForMyShift.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name} (disponible y habilitado)
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Nota para el líder (opcional)</span>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej. Ya coordiné disponibilidad con..."
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                />
              </label>

              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
              >
                <Repeat className="w-4 h-4" />
                <span>Enviar solicitud</span>
              </button>
            </>
          )}
        </form>

        {/* Listado de solicitudes */}
        <section className="lg:col-span-2 flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-lg">Solicitudes registradas ({visibleRequests.length})</h2>
          {visibleRequests.length === 0 ? (
            <EmptyState
              icon={<Repeat className="w-5 h-5" />}
              title="Sin solicitudes de reemplazo"
              description="Cuando tú o un miembro de tu equipo solicite un reemplazo, aparecerá aquí para seguimiento y aprobación."
            />
          ) : (
            visibleRequests.map((req) => {
              const ev = db.events.find((e) => e.id === req.event_id);
              const min = db.ministries.find((m) => m.id === req.ministry_id);
              const role = db.serviceRoles.find((r) => r.id === req.service_role_id);
              const orig = db.profiles.find((p) => p.id === req.original_profile_id);
              const prop = req.proposed_profile_id
                ? db.profiles.find((p) => p.id === req.proposed_profile_id)
                : null;
              const rep = req.replacement_profile_id
                ? db.profiles.find((p) => p.id === req.replacement_profile_id)
                : null;

              const isPending = req.status === 'open' || req.status === 'pending_leader';
              const leaderCanApprove =
                isPending &&
                canApproveReplacement(currentUser, currentPermissions, req.ministry_id);

              const origAssignment = db.assignments.find((a) => a.id === req.assignment_id);
              const leaderValidCandidates =
                leaderCanApprove && ev && origAssignment
                  ? db.profiles.filter((prof) => {
                      if (prof.id === req.original_profile_id) return false;
                      return validateAssignmentCandidate({
                        candidateProfileId: prof.id,
                        event: ev,
                        ministryId: req.ministry_id,
                        serviceRoleId: req.service_role_id,
                        arrivalAtUtc: origAssignment.arrival_at_utc,
                        startsAtUtc: origAssignment.starts_at_utc,
                        endsAtUtc: origAssignment.ends_at_utc,
                        ignoreAssignmentId: origAssignment.id,
                        profiles: db.profiles,
                        ministries: db.ministries,
                        serviceRoles: db.serviceRoles,
                        ministryMemberships: db.ministryMemberships,
                        userServiceRoles: db.userServiceRoles,
                        availabilities: db.availabilities,
                        assignments: db.assignments,
                        events: db.events,
                        eventMinistries: db.eventMinistries,
                        roleCompatibilities: db.roleCompatibilities,
                      }).valid;
                    })
                  : [];

              return (
                <article
                  key={req.id}
                  className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="text-label-sm text-light-on-surface-muted">
                        {min?.name} · {role?.name}
                      </span>
                      <h3 className="font-title text-title-md tabular-nums">
                        {ev ? `${formatDateShortEs(ev.date_local)} · ${ev.start_time_local}` : 'Evento'} —{' '}
                        {orig?.full_name}
                      </h3>
                      {prop && (
                        <p className="text-body-md text-light-on-surface-muted">
                          Propuesta: <strong>{prop.full_name}</strong>
                        </p>
                      )}
                      {rep && (
                        <p className="text-body-md text-light-success">
                          Reemplazo confirmado: <strong>{rep.full_name}</strong>
                        </p>
                      )}
                      {req.notes && (
                        <p className="text-label-md text-light-on-surface-muted mt-1">
                          Nota: {req.notes}
                        </p>
                      )}
                    </div>

                    <span
                      className={`px-gutter-sm py-0.5 rounded-full font-label text-label-sm ${
                        req.status === 'approved'
                          ? 'bg-light-success-container text-light-on-success-container'
                          : req.status === 'rejected'
                          ? 'bg-light-error-container text-light-on-error-container'
                          : 'bg-light-warning-container text-light-on-warning-container'
                      }`}
                    >
                      {req.status === 'approved'
                        ? 'Aprobado'
                        : req.status === 'rejected'
                        ? 'Rechazado'
                        : req.status === 'pending_leader'
                        ? 'Por aprobar'
                        : 'Abierto'}
                    </span>
                  </div>

                  {leaderCanApprove && (
                    <div className="pt-gutter-sm border-t border-light-outline dark:border-dark-outline flex flex-wrap items-center gap-gutter-sm">
                      <select
                        value={
                          leaderChosenReplacement[req.id] ?? req.proposed_profile_id ?? ''
                        }
                        onChange={(e) =>
                          setLeaderChosenReplacement((prev) => ({
                            ...prev,
                            [req.id]: e.target.value,
                          }))
                        }
                        className="flex-1 min-w-48 rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                      >
                        <option value="">Seleccionar reemplazante...</option>
                        {leaderValidCandidates.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.full_name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleApprove(req.id)}
                        className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary font-label text-label-sm"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Aprobar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReject(req.id)}
                        className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Rechazar</span>
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>
      </div>
    </AppShell>
  );
};
