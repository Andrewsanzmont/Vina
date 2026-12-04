import React, { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  Printer,
  Send,
  UserPlus,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmationBadge, PlanningStatusBadge } from '../../components/ui/StatusBadge';
import { EmptyState } from '../../components/ui/EmptyState';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { SupabasePlannerView } from './SupabasePlannerView';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { validateAssignmentCandidate } from '../../services/conflictEngine';
import { assessServerOverload } from '../../services/overloadEngine';
import {
  canAssignServer,
  canPublishPlanning,
  getManageableMinistryIds,
  isGeneralAdmin,
} from '../../services/permissions';
import {
  buildPublishPreflight,
  publishPlanningSelection,
  type PublishPreflightSummary,
} from '../../services/schedulingService';
import { addMinutesLocal, formatDateShortEs, getTodayLocalSantiago } from '../../utils/datetime';
import { createUuid } from '../../lib/uuid';
import type { Assignment, Event, ServiceRole } from '../../types/domain';

type PeriodScope = 'meeting' | 'day' | 'week' | 'month' | 'custom';

interface SlotTarget {
  event: Event;
  role: ServiceRole;
  slotIndex: number;
  existingAssignment?: Assignment;
}

export const PlannerPage: React.FC = () => {
  const { isSupabaseAuth, isSupabasePlanning, currentUser } = usePlatform();
  if (isSupabasePlanning) {
    if (!currentUser) return null;
    return <SupabasePlannerView />;
  }
  if (isSupabaseAuth) {
    if (!currentUser) return null;
    return (
      <AppShell
        title="Planificador de turnos"
        subtitle="Asignación manual asistida y publicación de equipos de servicio"
      >
        <ModuleNotEnabledNotice
          title="Planificador aún no conectado a Supabase"
          description="La planificación de turnos sobre los ministerios reales de Supabase se habilitará cuando se conecte el módulo de eventos y asignaciones. No se muestran turnos ni personas ficticias."
        />
      </AppShell>
    );
  }
  return <DemoPlannerPage />;
};

const DemoPlannerPage: React.FC = () => {
  const { eventId } = useParams<{ eventId: string }>();
  const [searchParams] = useSearchParams();
  const { db, currentUser, currentPermissions, updateDatabase, isSaving, lastSavedAt } = usePlatform();
  const { showToast } = useToast();

  const manageableMinistryIds = useMemo(() => {
    if (!db || !currentUser) return [];
    return getManageableMinistryIds(
      currentUser,
      currentPermissions,
      db.ministries.filter((m) => m.status === 'active').map((m) => m.id)
    );
  }, [db, currentUser, currentPermissions]);

  const initialMinistry = searchParams.get('ministryId');
  const [selectedMinistryId, setSelectedMinistryId] = useState<string>(
    initialMinistry && manageableMinistryIds.includes(initialMinistry)
      ? initialMinistry
      : manageableMinistryIds[0] ?? ''
  );

  const [periodScope, setPeriodScope] = useState<PeriodScope>(eventId ? 'meeting' : 'month');
  const [selectedMonth, setSelectedMonth] = useState('2026-12');
  const [customFrom, setCustomFrom] = useState('2026-12-01');
  const [customTo, setCustomTo] = useState('2026-12-31');
  const [filterTeamId, setFilterTeamId] = useState<string>('all');
  const [pickerTarget, setPickerTarget] = useState<SlotTarget | null>(null);
  const [preflight, setPreflight] = useState<PublishPreflightSummary | null>(null);
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copySourceEventId, setCopySourceEventId] = useState('');
  const [copyTargetEventId, setCopyTargetEventId] = useState('');

  if (!db || !currentUser) return null;

  const activeMinistryId = manageableMinistryIds.includes(selectedMinistryId)
    ? selectedMinistryId
    : manageableMinistryIds[0] ?? '';

  const currentMinistry = db.ministries.find((m) => m.id === activeMinistryId);
  const ministryTeams = db.teams.filter((t) => t.ministry_id === activeMinistryId);
  const ministryRoles = db.serviceRoles.filter((r) => {
    if (r.ministry_id !== activeMinistryId) return false;
    if (filterTeamId !== 'all' && r.team_id && r.team_id !== filterTeamId) return false;
    return true;
  });

  const canPublish =
    Boolean(activeMinistryId) &&
    canPublishPlanning(
      currentUser,
      currentPermissions,
      activeMinistryId,
      filterTeamId !== 'all' ? filterTeamId : undefined
    );

  const canAssign =
    Boolean(activeMinistryId) &&
    canAssignServer(
      currentUser,
      currentPermissions,
      activeMinistryId,
      filterTeamId !== 'all' ? filterTeamId : undefined
    );

  const todayLocal = getTodayLocalSantiago();
  const scheduledEvents = db.events
    .filter((e) => e.status === 'scheduled')
    .sort((a, b) => a.starts_at_utc.localeCompare(b.starts_at_utc));

  const visibleEvents = useMemo(() => {
    if (periodScope === 'meeting' && eventId) {
      return scheduledEvents.filter((e) => e.id === eventId);
    }
    if (periodScope === 'meeting') {
      const nextEv = scheduledEvents.find((e) => e.date_local >= todayLocal) ?? scheduledEvents[0];
      return nextEv ? [nextEv] : [];
    }
    if (periodScope === 'day') {
      const refDate =
        (eventId ? scheduledEvents.find((e) => e.id === eventId)?.date_local : undefined) ??
        scheduledEvents.find((e) => e.date_local >= todayLocal)?.date_local ??
        todayLocal;
      return scheduledEvents.filter((e) => e.date_local === refDate);
    }
    if (periodScope === 'week') {
      const start = scheduledEvents.find((e) => e.date_local >= todayLocal)?.date_local ?? todayLocal;
      return scheduledEvents.filter((e) => e.date_local >= start).slice(0, 4);
    }
    if (periodScope === 'month') {
      return scheduledEvents.filter((e) => e.date_local.startsWith(selectedMonth));
    }
    return scheduledEvents.filter(
      (e) => e.date_local >= customFrom && e.date_local <= customTo
    );
  }, [scheduledEvents, periodScope, eventId, todayLocal, selectedMonth, customFrom, customTo]);

  // Construir filas (función × cupo slot_index) basado en EventRequirements o asignaciones existentes
  const roleSlotRows = useMemo(() => {
    const rows: Array<{ role: ServiceRole; slotIndex: number }> = [];
    for (const role of ministryRoles) {
      let maxSlots = 1;
      for (const ev of visibleEvents) {
        const req = db.eventRequirements.find(
          (r) =>
            r.event_id === ev.id &&
            r.ministry_id === activeMinistryId &&
            r.service_role_id === role.id
        );
        if (req && req.required_count > maxSlots) maxSlots = req.required_count;

        const existingForRole = db.assignments.filter(
          (a) =>
            a.event_id === ev.id &&
            a.ministry_id === activeMinistryId &&
            a.service_role_id === role.id &&
            a.confirmation_status !== 'cancelled' &&
            a.confirmation_status !== 'rejected'
        );
        for (const a of existingForRole) {
          if (a.slot_index > maxSlots) maxSlots = a.slot_index;
        }
      }
      for (let slot = 1; slot <= maxSlots; slot += 1) {
        rows.push({ role, slotIndex: slot });
      }
    }
    return rows;
  }, [ministryRoles, visibleEvents, db.eventRequirements, db.assignments, activeMinistryId]);

  const getAssignmentForCell = (eventIdCell: string, roleId: string, slotIndex: number) =>
    db.assignments.find(
      (a) =>
        a.event_id === eventIdCell &&
        a.ministry_id === activeMinistryId &&
        a.service_role_id === roleId &&
        a.slot_index === slotIndex &&
        a.confirmation_status !== 'cancelled' &&
        a.confirmation_status !== 'rejected'
    );

  const computeArrivalForEvent = (ev: Event, role: ServiceRole) => {
    const em = db.eventMinistries.find(
      (x) => x.event_id === ev.id && x.ministry_id === activeMinistryId
    );
    if (em) {
      return {
        arrivalTimeLocal: em.arrival_time_local,
        arrivalAtUtc: em.arrival_at_utc,
      };
    }
    const calc = addMinutesLocal(
      ev.date_local,
      ev.start_time_local,
      -(role.default_arrival_minutes_before || 60)
    );
    return {
      arrivalTimeLocal: calc.timeLocal,
      arrivalAtUtc: calc.utcIso,
    };
  };

  // Candidatos para el selector manual de un cupo
  const pickerCandidates = useMemo(() => {
    if (!pickerTarget) return [];
    const { event, role, existingAssignment } = pickerTarget;
    const { arrivalAtUtc } = computeArrivalForEvent(event, role);

    const ministryMembers = db.ministryMemberships
      .filter((mm) => mm.ministry_id === activeMinistryId && mm.status === 'active')
      .map((mm) => db.profiles.find((p) => p.id === mm.profile_id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    return ministryMembers
      .map((prof) => {
        const validation = validateAssignmentCandidate({
          candidateProfileId: prof.id,
          event,
          ministryId: activeMinistryId,
          serviceRoleId: role.id,
          arrivalAtUtc,
          startsAtUtc: event.starts_at_utc,
          endsAtUtc: event.ends_at_utc,
          ignoreAssignmentId: existingAssignment?.id,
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

        const overload = assessServerOverload({
          profileId: prof.id,
          targetEvent: event,
          assignments: db.assignments,
          events: db.events,
          settings: db.organization.settings,
          ignoreAssignmentId: existingAssignment?.id,
        });

        return { profile: prof, validation, overload };
      })
      .sort((a, b) => Number(b.validation.valid) - Number(a.validation.valid));
  }, [pickerTarget, db, activeMinistryId]);

  const handleAssignCandidate = async (candidateProfileId: string | null) => {
    if (!pickerTarget || !canAssign) return;
    const { event, role, slotIndex, existingAssignment } = pickerTarget;
    const { arrivalTimeLocal, arrivalAtUtc } = computeArrivalForEvent(event, role);
    const nowIso = new Date().toISOString();

    await updateDatabase((prev) => {
      let nextAssignments = [...prev.assignments];

      if (existingAssignment) {
        if (candidateProfileId === null) {
          if (existingAssignment.is_draft) {
            nextAssignments = nextAssignments.filter((a) => a.id !== existingAssignment.id);
          } else {
            nextAssignments = nextAssignments.map((a) =>
              a.id === existingAssignment.id
                ? {
                    ...a,
                    profile_id: null,
                    has_unpublished_changes: true,
                    confirmation_status: 'pending',
                    updated_at: nowIso,
                  }
                : a
            );
          }
        } else {
          nextAssignments = nextAssignments.map((a) =>
            a.id === existingAssignment.id
              ? {
                  ...a,
                  profile_id: candidateProfileId,
                  confirmation_status: 'pending',
                  confirmed_at: null,
                  has_unpublished_changes: !a.is_draft,
                  updated_at: nowIso,
                }
              : a
          );
        }
      } else if (candidateProfileId) {
        nextAssignments.push({
          id: createUuid(),
          event_id: event.id,
          ministry_id: activeMinistryId,
          service_role_id: role.id,
          team_id: role.team_id ?? null,
          slot_index: slotIndex,
          profile_id: candidateProfileId,
          arrival_time_local: arrivalTimeLocal,
          start_time_local: event.start_time_local,
          end_time_local: event.end_time_local,
          arrival_at_utc: arrivalAtUtc,
          starts_at_utc: event.starts_at_utc,
          ends_at_utc: event.ends_at_utc,
          confirmation_status: 'pending',
          version: 1,
          is_draft: true,
          has_unpublished_changes: true,
          updated_at: nowIso,
        });
      }

      // Actualizar estado de PlanningRevision a draft o draft_with_pending_changes
      const existingRevIdx = prev.planningRevisions.findIndex(
        (r) => r.event_id === event.id && r.ministry_id === activeMinistryId
      );
      const nextRevisions = [...prev.planningRevisions];
      if (existingRevIdx >= 0) {
        const currentStatus = nextRevisions[existingRevIdx].status;
        nextRevisions[existingRevIdx] = {
          ...nextRevisions[existingRevIdx],
          status:
            currentStatus === 'published' ? 'draft_with_pending_changes' : 'draft',
          updated_at: nowIso,
        };
      } else {
        nextRevisions.push({
          id: createUuid(),
          event_id: event.id,
          ministry_id: activeMinistryId,
          status: 'draft',
          revision_number: 1,
          updated_at: nowIso,
        });
      }

      return { ...prev, assignments: nextAssignments, planningRevisions: nextRevisions };
    });

    setPickerTarget(null);
    showToast(
      candidateProfileId
        ? 'Asignación guardada en borrador.'
        : 'Cupo liberado en borrador.',
      'success'
    );
  };

  const handleOpenPublishPreflight = () => {
    if (!canPublish) {
      showToast(
        'No tienes permiso para publicar planificación. Tu borrador quedó guardado para revisión del líder.',
        'warning'
      );
      return;
    }
    const summary = buildPublishPreflight({
      eventIds: visibleEvents.map((e) => e.id),
      ministryIds: [activeMinistryId],
      events: db.events,
      eventMinistries: db.eventMinistries,
      eventRequirements: db.eventRequirements,
      assignments: db.assignments,
      profiles: db.profiles,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: db.availabilities,
      roleCompatibilities: db.roleCompatibilities,
      settings: db.organization.settings,
    });
    setPreflight(summary);
  };

  const handleConfirmPublish = async () => {
    if (!preflight) return;
    await updateDatabase((prev) => {
      const result = publishPlanningSelection({
        organizationId: prev.organization.id,
        publisherProfileId: currentUser.id,
        preflight,
        events: prev.events,
        assignments: prev.assignments,
        planningRevisions: prev.planningRevisions,
        publicationBatches: prev.publicationBatches,
        profiles: prev.profiles,
        notifications: prev.notifications,
        auditLogs: prev.auditLogs,
        scheduledReminders: prev.scheduledReminders,
        emailQueue: prev.emailQueue,
        reminderHoursBefore: prev.organization.settings.reminder_hours_before_arrival,
      });

      if (!result.success) {
        showToast(result.error ?? 'Error al publicar.', 'error');
        return prev;
      }

      showToast(
        `Planificación publicada (${preflight.recipientProfileIds.length} servidor(es) notificado(s)).`,
        'success'
      );

      return {
        ...prev,
        assignments: result.assignments,
        planningRevisions: result.planningRevisions,
        publicationBatches: result.publicationBatches,
        notifications: result.notifications,
        auditLogs: result.auditLogs,
        scheduledReminders: result.scheduledReminders,
        emailQueue: result.emailQueue,
      };
    });
    setPreflight(null);
  };

  // Vista previa de copia desde otra reunión
  const copyPreview = useMemo(() => {
    if (!copySourceEventId || !copyTargetEventId || copySourceEventId === copyTargetEventId) {
      return [];
    }
    const targetEv = db.events.find((e) => e.id === copyTargetEventId);
    if (!targetEv) return [];

    const sourceAssignments = db.assignments.filter(
      (a) =>
        a.event_id === copySourceEventId &&
        a.ministry_id === activeMinistryId &&
        a.profile_id !== null &&
        a.confirmation_status !== 'cancelled' &&
        a.confirmation_status !== 'rejected'
    );

    return sourceAssignments.map((src) => {
      const role = db.serviceRoles.find((r) => r.id === src.service_role_id);
      const prof = db.profiles.find((p) => p.id === src.profile_id);
      const arrival = role
        ? computeArrivalForEvent(targetEv, role)
        : { arrivalTimeLocal: src.arrival_time_local, arrivalAtUtc: targetEv.starts_at_utc };

      const validation = src.profile_id
        ? validateAssignmentCandidate({
            candidateProfileId: src.profile_id,
            event: targetEv,
            ministryId: activeMinistryId,
            serviceRoleId: src.service_role_id,
            arrivalAtUtc: arrival.arrivalAtUtc,
            startsAtUtc: targetEv.starts_at_utc,
            endsAtUtc: targetEv.ends_at_utc,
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
          })
        : { valid: false, reasons: ['Sin persona'] };

      return { src, prof, role, targetEv, arrival, validation };
    });
  }, [copySourceEventId, copyTargetEventId, db, activeMinistryId]);

  const handleApplyCopy = async () => {
    const validItems = copyPreview.filter((item) => item.validation.valid && item.src.profile_id);
    if (validItems.length === 0) {
      showToast('No hay asignaciones válidas para copiar.', 'warning');
      return;
    }
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => {
      const filtered = prev.assignments.filter(
        (a) => !(a.event_id === copyTargetEventId && a.ministry_id === activeMinistryId && a.is_draft)
      );
      const added: Assignment[] = validItems.map((item) => ({
        id: createUuid(),
        event_id: item.targetEv.id,
        ministry_id: activeMinistryId,
        service_role_id: item.src.service_role_id,
        team_id: item.src.team_id,
        slot_index: item.src.slot_index,
        profile_id: item.src.profile_id,
        arrival_time_local: item.arrival.arrivalTimeLocal,
        start_time_local: item.targetEv.start_time_local,
        end_time_local: item.targetEv.end_time_local,
        arrival_at_utc: item.arrival.arrivalAtUtc,
        starts_at_utc: item.targetEv.starts_at_utc,
        ends_at_utc: item.targetEv.ends_at_utc,
        confirmation_status: 'pending',
        version: 1,
        is_draft: true,
        has_unpublished_changes: true,
        updated_at: nowIso,
      }));
      return { ...prev, assignments: [...filtered, ...added] };
    });
    setCopyModalOpen(false);
    showToast(`Copiadas ${validItems.length} asignaciones válidas a borrador.`, 'success');
  };

  if (manageableMinistryIds.length === 0 && !isGeneralAdmin(currentUser, currentPermissions)) {
    return (
      <AppShell title="Planificador de turnos">
        <EmptyState
          title="Sin permisos de planificación"
          description="Solo líderes de ministerio, jefes de equipo o administradores generales pueden planificar turnos."
        />
      </AppShell>
    );
  }

  return (
    <AppShell
      title={`Planificador · ${currentMinistry?.name ?? 'Ministerios'}`}
      subtitle={
        isSaving
          ? 'Guardando borrador...'
          : lastSavedAt
          ? 'Borrador guardado automáticamente · Los servidores no ven cambios hasta publicar'
          : 'Asignación manual asistida · Validación de conflictos en tiempo real'
      }
      headerActions={
        <div className="no-print flex flex-wrap items-center gap-gutter-xs">
          <button
            type="button"
            onClick={() => {
              setCopySourceEventId(scheduledEvents[0]?.id ?? '');
              setCopyTargetEventId(visibleEvents[0]?.id ?? '');
              setCopyModalOpen(true);
            }}
            disabled={visibleEvents.length === 0 || scheduledEvents.length < 2}
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md disabled:opacity-40"
          >
            <Copy className="w-4 h-4" />
            <span className="hidden sm:inline">Copiar reunión</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!currentMinistry) return;
              void import('../../utils/exportUtils').then(({ exportPlannerToExcel }) => {
                exportPlannerToExcel({
                  ministryName: currentMinistry.name,
                  events: visibleEvents,
                  roles: ministryRoles,
                  assignments: db.assignments.filter((a) => a.ministry_id === activeMinistryId),
                  profiles: db.profiles,
                });
              });
            }}
            disabled={!currentMinistry || visibleEvents.length === 0}
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md disabled:opacity-40"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void import('../../utils/exportUtils').then(({ triggerPrintablePdfReport }) => {
                triggerPrintablePdfReport();
              });
            }}
            disabled={visibleEvents.length === 0}
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md disabled:opacity-40"
          >
            <Printer className="w-4 h-4" />
            <span className="hidden sm:inline">Imprimir / PDF</span>
          </button>

          {canPublish ? (
            <button
              type="button"
              onClick={handleOpenPublishPreflight}
              disabled={visibleEvents.length === 0}
              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
              <span>Publicar planificación</span>
            </button>
          ) : (
            <span className="px-gutter-sm py-gutter-xs rounded bg-light-warning-container text-light-on-warning-container font-label text-label-sm">
              Modo borrador (sin permiso de publicar)
            </span>
          )}
        </div>
      }
    >
      {!currentMinistry ? (
        <EmptyState
          title="No hay ministerios configurados"
          description="Crea primero un ministerio y sus funciones para comenzar a asignar turnos."
          action={
            <Link
              to="/ministerios/nuevo"
              className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
            >
              Crear ministerio
            </Link>
          }
        />
      ) : (
        <div className="flex flex-col gap-gutter-md">
          {/* Barra de filtros y período */}
          <section className="no-print rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <select
                aria-label="Seleccionar ministerio"
                value={activeMinistryId}
                onChange={(e) => {
                  setSelectedMinistryId(e.target.value);
                  setFilterTeamId('all');
                }}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md font-medium"
              >
                {manageableMinistryIds.map((mid) => {
                  const min = db.ministries.find((m) => m.id === mid);
                  return min ? (
                    <option key={mid} value={mid}>
                      {min.name}
                    </option>
                  ) : null;
                })}
              </select>

              {ministryTeams.length > 0 && (
                <select
                  aria-label="Filtrar por equipo"
                  value={filterTeamId}
                  onChange={(e) => setFilterTeamId(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                >
                  <option value="all">Todos los equipos</option>
                  {ministryTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-gutter-xs">
              {(
                [
                  { key: 'meeting', label: 'Reunión' },
                  { key: 'day', label: 'Día' },
                  { key: 'week', label: 'Semana' },
                  { key: 'month', label: 'Mes' },
                  { key: 'custom', label: 'Personalizado' },
                ] as const
              ).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setPeriodScope(p.key)}
                  className={`px-gutter-sm py-1 rounded border font-label text-label-sm ${
                    periodScope === p.key
                      ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container'
                      : 'border-light-outline dark:border-dark-outline text-light-on-surface-muted'
                  }`}
                >
                  {p.label}
                </button>
              ))}

              {periodScope === 'month' && (
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md tabular-nums"
                />
              )}

              {periodScope === 'custom' && (
                <div className="flex items-center gap-1">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-1 py-1 text-label-sm tabular-nums"
                  />
                  <span>–</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-1 py-1 text-label-sm tabular-nums"
                  />
                </div>
              )}
            </div>
          </section>

          {visibleEvents.length === 0 ? (
            <EmptyState
              title="No hay reuniones en este período"
              description="Cambia el filtro de período o crea nuevos eventos para comenzar a asignar."
            />
          ) : (
            <>
              {/* Matriz Desktop (hidden on small mobile) */}
              <section className="hidden md:block rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-light-surface-subtle dark:bg-dark-surface border-b border-light-outline dark:border-dark-outline">
                    <tr>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted min-w-44 sticky left-0 bg-light-surface-subtle dark:bg-dark-surface z-10">
                        Función
                      </th>
                      {visibleEvents.map((ev) => {
                        const rev = db.planningRevisions.find(
                          (r) => r.event_id === ev.id && r.ministry_id === activeMinistryId
                        );
                        return (
                          <th
                            key={ev.id}
                            className="px-gutter-md py-gutter-sm font-label text-label-md min-w-52 border-l border-light-outline dark:border-dark-outline"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-title text-title-md tabular-nums">
                                {formatDateShortEs(ev.date_local)} · {ev.start_time_local}
                              </span>
                              <PlanningStatusBadge status={rev?.status ?? 'unplanned'} />
                            </div>
                            <span className="block text-label-sm text-light-on-surface-muted font-normal truncate">
                              {ev.title}
                            </span>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                    {roleSlotRows.map(({ role, slotIndex }) => (
                      <tr key={`${role.id}-${slotIndex}`}>
                        <td className="px-gutter-md py-gutter-sm font-title text-title-md sticky left-0 bg-light-surface dark:bg-dark-surface-elevated">
                          {role.name}
                          {slotIndex > 1 && (
                            <span className="ml-1 text-label-sm text-light-on-surface-muted">
                              #{slotIndex}
                            </span>
                          )}
                        </td>
                        {visibleEvents.map((ev) => {
                          const existing = getAssignmentForCell(ev.id, role.id, slotIndex);
                          const prof = existing?.profile_id
                            ? db.profiles.find((p) => p.id === existing.profile_id)
                            : null;
                          const validation =
                            existing && existing.profile_id
                              ? validateAssignmentCandidate({
                                  candidateProfileId: existing.profile_id,
                                  event: ev,
                                  ministryId: activeMinistryId,
                                  serviceRoleId: role.id,
                                  arrivalAtUtc: existing.arrival_at_utc,
                                  startsAtUtc: existing.starts_at_utc,
                                  endsAtUtc: existing.ends_at_utc,
                                  ignoreAssignmentId: existing.id,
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
                                })
                              : null;

                          return (
                            <td
                              key={ev.id}
                              className="px-gutter-sm py-gutter-xs border-l border-light-outline dark:border-dark-outline align-top"
                            >
                              <button
                                type="button"
                                disabled={!canAssign}
                                onClick={() =>
                                  setPickerTarget({
                                    event: ev,
                                    role,
                                    slotIndex,
                                    existingAssignment: existing,
                                  })
                                }
                                className={`w-full text-left p-gutter-xs rounded-lg border transition-colors ${
                                  validation && !validation.valid
                                    ? 'border-light-error bg-light-error-container/30 dark:bg-dark-error-container/30'
                                    : prof
                                    ? 'border-light-outline dark:border-dark-outline hover:border-light-primary'
                                    : 'border-dashed border-light-outline-strong dark:border-dark-outline-strong hover:border-light-primary text-light-on-surface-muted'
                                }`}
                              >
                                {prof ? (
                                  <div className="flex flex-col gap-1">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="font-title text-title-md truncate">
                                        {prof.full_name}
                                      </span>
                                      {existing?.is_draft && (
                                        <span className="px-1.5 py-0.2 rounded bg-light-warning-container text-light-on-warning-container text-[11px] font-medium">
                                          Borrador
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center justify-between gap-1">
                                      {existing && !existing.is_draft && (
                                        <ConfirmationBadge status={existing.confirmation_status} />
                                      )}
                                      {validation && !validation.valid && (
                                        <span className="inline-flex items-center gap-0.5 text-label-sm text-light-error">
                                          <AlertTriangle className="w-3.5 h-3.5" />
                                          <span>Conflicto</span>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center gap-1 font-label text-label-sm py-1">
                                    <UserPlus className="w-3.5 h-3.5" />
                                    <span>Asignar servidor</span>
                                  </span>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              {/* Tarjetas por reunión en móvil */}
              <section className="md:hidden flex flex-col gap-gutter-md">
                {visibleEvents.map((ev) => {
                  const rev = db.planningRevisions.find(
                    (r) => r.event_id === ev.id && r.ministry_id === activeMinistryId
                  );
                  return (
                    <article
                      key={ev.id}
                      className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-sm"
                    >
                      <div className="flex items-center justify-between border-b border-light-outline dark:border-dark-outline pb-gutter-xs">
                        <div>
                          <h2 className="font-title text-title-md tabular-nums">
                            {formatDateShortEs(ev.date_local)} · {ev.start_time_local}
                          </h2>
                          <span className="text-label-sm text-light-on-surface-muted">{ev.title}</span>
                        </div>
                        <PlanningStatusBadge status={rev?.status ?? 'unplanned'} />
                      </div>
                      <div className="divide-y divide-light-outline dark:divide-dark-outline">
                        {roleSlotRows.map(({ role, slotIndex }) => {
                          const existing = getAssignmentForCell(ev.id, role.id, slotIndex);
                          const prof = existing?.profile_id
                            ? db.profiles.find((p) => p.id === existing.profile_id)
                            : null;
                          return (
                            <button
                              key={`${role.id}-${slotIndex}`}
                              type="button"
                              disabled={!canAssign}
                              onClick={() =>
                                setPickerTarget({
                                  event: ev,
                                  role,
                                  slotIndex,
                                  existingAssignment: existing,
                                })
                              }
                              className="w-full py-gutter-xs flex items-center justify-between text-left"
                            >
                              <div>
                                <span className="font-label text-label-sm text-light-on-surface-muted block">
                                  {role.name} {slotIndex > 1 ? `#${slotIndex}` : ''}
                                </span>
                                <span className="text-body-md font-medium">
                                  {prof ? prof.full_name : '+ Seleccionar servidor'}
                                </span>
                              </div>
                              {existing && !existing.is_draft ? (
                                <ConfirmationBadge status={existing.confirmation_status} />
                              ) : (
                                <span className="text-label-sm text-light-primary">Editar</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </article>
                  );
                })}
              </section>
            </>
          )}
        </div>
      )}

      {/* Drawer / Modal Selector de servidor con validación real */}
      {pickerTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-end sm:items-center justify-center sm:p-gutter-md"
        >
          <div className="w-full sm:max-w-lg rounded-t-xl sm:rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg max-h-[85vh] flex flex-col gap-gutter-md">
            <div className="flex items-start justify-between gap-gutter-sm">
              <div>
                <h2 className="font-headline text-headline-md">
                  {pickerTarget.role.name}
                  {pickerTarget.slotIndex > 1 ? ` #${pickerTarget.slotIndex}` : ''}
                </h2>
                <p className="text-label-md text-light-on-surface-muted tabular-nums">
                  {formatDateShortEs(pickerTarget.event.date_local)} ·{' '}
                  {pickerTarget.event.start_time_local}–{pickerTarget.event.end_time_local}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerTarget(null)}
                aria-label="Cerrar selector"
                className="p-1 rounded hover:bg-light-surface-subtle"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {pickerTarget.existingAssignment?.profile_id && (
              <button
                type="button"
                onClick={() => handleAssignCandidate(null)}
                className="w-full py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-md font-label text-light-error hover:bg-light-error-container/20"
              >
                Dejar cupo vacante
              </button>
            )}

            <div className="flex-1 overflow-y-auto flex flex-col gap-gutter-xs pr-1">
              {pickerCandidates.length === 0 ? (
                <p className="text-body-md text-light-on-surface-muted">
                  No hay servidores registrados en este ministerio todavía.
                </p>
              ) : (
                pickerCandidates.map(({ profile, validation, overload }) => {
                  const isCurrent =
                    pickerTarget.existingAssignment?.profile_id === profile.id;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      disabled={!validation.valid}
                      onClick={() => handleAssignCandidate(profile.id)}
                      className={`p-gutter-sm rounded-lg border text-left flex flex-col gap-1 transition-colors ${
                        isCurrent
                          ? 'border-light-primary bg-light-primary-container/30'
                          : validation.valid
                          ? 'border-light-outline dark:border-dark-outline hover:border-light-primary'
                          : 'border-light-outline dark:border-dark-outline bg-light-surface-subtle/70 dark:bg-dark-surface/60 opacity-75 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-title text-title-md">{profile.full_name}</span>
                        {validation.valid ? (
                          <span className="px-gutter-xs py-0.5 rounded-full bg-light-success-container text-light-on-success-container text-label-sm">
                            Disponible
                          </span>
                        ) : (
                          <span className="px-gutter-xs py-0.5 rounded-full bg-light-error-container text-light-on-error-container text-label-sm">
                            Bloqueado
                          </span>
                        )}
                      </div>

                      <div className="text-label-sm text-light-on-surface-muted flex flex-wrap gap-2 tabular-nums">
                        <span>Turnos este mes: {overload.monthlyShiftsCount}</span>
                        {overload.lastServiceLabel && (
                          <span>· Último servicio: {overload.lastServiceLabel}</span>
                        )}
                      </div>

                      {validation.compatibleSimultaneousWith && (
                        <p className="text-label-sm text-light-success">
                          Compatible simultáneamente con: {validation.compatibleSimultaneousWith.join(', ')}
                        </p>
                      )}

                      {!validation.valid && (
                        <p className="text-label-sm text-light-error">
                          {validation.reasons.join(' ')}
                        </p>
                      )}

                      {validation.valid && overload.hasWarning && (
                        <p className="text-label-sm text-light-warning flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{overload.warnings.join(' ')}</span>
                        </p>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Pre-publicación (Preflight) */}
      {preflight && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-center justify-center p-gutter-md"
        >
          <div className="w-full max-w-lg rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-headline text-headline-md">Resumen previo a publicar</h2>
            <div className="grid grid-cols-3 gap-gutter-sm text-center">
              <div className="p-gutter-sm rounded-lg bg-light-surface-subtle dark:bg-dark-surface">
                <span className="font-headline text-headline-md tabular-nums block">
                  {preflight.totalAssignmentsToPublish}
                </span>
                <span className="text-label-sm text-light-on-surface-muted">Asignaciones</span>
              </div>
              <div className="p-gutter-sm rounded-lg bg-light-surface-subtle dark:bg-dark-surface">
                <span className="font-headline text-headline-md tabular-nums block">
                  {preflight.vacanciesCount}
                </span>
                <span className="text-label-sm text-light-on-surface-muted">Vacantes</span>
              </div>
              <div className="p-gutter-sm rounded-lg bg-light-surface-subtle dark:bg-dark-surface">
                <span className="font-headline text-headline-md tabular-nums block">
                  {preflight.recipientProfileIds.length}
                </span>
                <span className="text-label-sm text-light-on-surface-muted">Notificados</span>
              </div>
            </div>

            {preflight.blockingConflicts.length > 0 && (
              <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-md flex flex-col gap-1">
                <p className="font-title text-title-md text-light-error">
                  Conflictos bloqueantes ({preflight.blockingConflicts.length}) — debes resolverlos antes de publicar:
                </p>
                {preflight.blockingConflicts.map((c) => (
                  <p key={c.assignmentId} className="text-label-md text-light-on-error-container">
                    • {c.profileName} ({c.roleName}): {c.reasons.join(' ')}
                  </p>
                ))}
              </div>
            )}

            {preflight.warnings.length > 0 && (
              <div className="rounded-lg border border-light-warning bg-light-warning-container/30 p-gutter-md flex flex-col gap-1">
                <p className="font-title text-title-md text-light-warning">Advertencias (no bloqueantes):</p>
                {preflight.warnings.map((w, i) => (
                  <p key={i} className="text-label-md text-light-on-warning-container">
                    • {w}
                  </p>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
              <button
                type="button"
                onClick={() => setPreflight(null)}
                className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={preflight.blockingConflicts.length > 0}
                onClick={handleConfirmPublish}
                className="inline-flex items-center gap-1 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-40"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Confirmar y publicar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal copiar planificación anterior */}
      {copyModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-center justify-center p-gutter-md"
        >
          <div className="w-full max-w-lg rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-headline text-headline-md">Copiar desde reunión anterior</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Reunión origen</span>
                <select
                  value={copySourceEventId}
                  onChange={(e) => setCopySourceEventId(e.target.value)}
                  className="rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                >
                  {scheduledEvents.map((e) => (
                    <option key={e.id} value={e.id}>
                      {formatDateShortEs(e.date_local)} {e.start_time_local} · {e.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Reunión destino</span>
                <select
                  value={copyTargetEventId}
                  onChange={(e) => setCopyTargetEventId(e.target.value)}
                  className="rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
                >
                  {visibleEvents.map((e) => (
                    <option key={e.id} value={e.id}>
                      {formatDateShortEs(e.date_local)} {e.start_time_local} · {e.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-light-outline dark:divide-dark-outline text-body-md">
              {copyPreview.length === 0 ? (
                <p className="text-light-on-surface-muted py-2">
                  Selecciona reuniones distintas con asignaciones existentes.
                </p>
              ) : (
                copyPreview.map((item) => (
                  <div key={item.src.id} className="py-1.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-medium">{item.prof?.full_name}</span>{' '}
                      <span className="text-label-sm text-light-on-surface-muted">
                        ({item.role?.name})
                      </span>
                    </div>
                    {item.validation.valid ? (
                      <span className="inline-flex items-center gap-1 text-label-sm text-light-success">
                        <Check className="w-3.5 h-3.5" /> Se copiará
                      </span>
                    ) : (
                      <span className="text-label-sm text-light-error">
                        Omitido: {item.validation.reasons[0]}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="flex justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={() => setCopyModalOpen(false)}
                className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={copyPreview.filter((i) => i.validation.valid).length === 0}
                onClick={handleApplyCopy}
                className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-40"
              >
                Copiar válidas a borrador
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
};
