import React, { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CalendarCheck,
  Clock,
  Edit3,
  Lock,
  MapPin,
  RefreshCw,
  Repeat,
  Trash2,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { ConfirmationBadge, PlanningStatusBadge } from '../../components/ui/StatusBadge';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseEventDetail, useSupabaseEvents } from '../../hooks/useSupabaseEvents';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { createUuid } from '../../lib/uuid';
import { canCreateEvent, getManageableMinistryIds } from '../../services/permissions';
import { applyEventUpdateWithScope, type SeriesEditScope } from '../../services/recurrenceService';
import {
  computeEventMinistryDiff,
  EVENT_TYPE_PRESETS,
  fetchAdminEventPlanningMinistryIds,
  formatSupabaseEventLocalTimes,
  getProtectedEventMinistryIds,
  MAX_RECURRING_SHIFT_MINUTES,
  MIN_RECURRING_SHIFT_MINUTES,
} from '../../services/supabase/supabaseEventsService';
import type { SupabaseRecurringScope } from '../../types/domain';
import {
  formatDateLongEs,
  getTodayLocalSantiago,
  localSantiagoToUtcIso,
  utcIsoToLocalSantiago,
} from '../../utils/datetime';

export const EventDetailPage: React.FC = () => {
  const { isSupabaseAuth, isSupabaseEvents, currentUser } = usePlatform();
  if (isSupabaseEvents) {
    if (!currentUser) return null;
    return <SupabaseEventDetailPage />;
  }
  if (isSupabaseAuth) {
    if (!currentUser) return null;
    return (
      <AppShell
        title="Detalle de reunión"
        headerActions={
          <Link
            to="/calendario"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Calendario</span>
          </Link>
        }
        maxWidthClass="max-w-5xl"
      >
        <ModuleNotEnabledNotice
          title="Detalle de evento aún no conectado a Supabase"
          description="El módulo de reuniones y planificación todavía no está conectado a Supabase en esta etapa."
        />
      </AppShell>
    );
  }
  return <DemoEventDetailPage />;
};

function hhMmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

const RECURRING_SCOPE_LABELS: Record<SupabaseRecurringScope, string> = {
  single: 'Solo esta reunión',
  next: 'Solo la próxima reunión futura de la serie',
  following: 'Esta reunión y las siguientes',
  future: 'Todas las reuniones futuras de la serie',
};

const SupabaseEventDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { currentUser, currentPermissions, isSupabasePlanning } = usePlatform();
  const { showToast } = useToast();

  const {
    event,
    series,
    eventMinistries,
    publishedRevisions,
    publishedAssignments,
    eventRequirements,
    ministriesById,
    serviceRolesById,
    teamsById,
    profilesById,
    isLoading,
    error,
    refetch,
  } = useSupabaseEventDetail(id);

  const {
    updateEvent,
    manageRecurringEvents,
    cancelEvent,
    setEventMinistries,
    isMutating,
  } = useSupabaseEvents();
  const { ministries: allSbMinistries } = useSupabaseMinistries();
  const draftReqSeqRef = useRef(0);

  const [editOpen, setEditOpen] = useState(false);
  const [editConfirmStep, setEditConfirmStep] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelSeriesOpen, setCancelSeriesOpen] = useState(false);
  const [cancelScope, setCancelScope] = useState<SupabaseRecurringScope>('single');
  const [cancelSameSlot, setCancelSameSlot] = useState(true);
  const [cancelModalError, setCancelModalError] = useState<string | null>(null);

  const [scope, setScope] = useState<SupabaseRecurringScope>('single');
  const [sameSlot, setSameSlot] = useState(true);
  const [editName, setEditName] = useState('');
  const [editTypePreset, setEditTypePreset] = useState('Reunión especial');
  const [editCustomType, setEditCustomType] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [editArrival, setEditArrival] = useState('');
  const [editRehearsalStart, setEditRehearsalStart] = useState('');
  const [editRehearsalEnd, setEditRehearsalEnd] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editInstructions, setEditInstructions] = useState('');
  const [initialMinistryIds, setInitialMinistryIds] = useState<string[]>([]);
  const [editMinistryIds, setEditMinistryIds] = useState<string[]>([]);
  const [draftProtectedMinistryIds, setDraftProtectedMinistryIds] = useState<string[]>([]);
  const [loadingDraftMinistries, setLoadingDraftMinistries] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const requirementById = useMemo(() => {
    const map = new Map<string, (typeof eventRequirements)[number]>();
    for (const r of eventRequirements) map.set(r.id, r);
    return map;
  }, [eventRequirements]);

  const protectedMinistryIds = useMemo(
    () =>
      getProtectedEventMinistryIds({
        publishedRevisions,
        publishedAssignments,
        eventRequirements,
        draftMinistryIds: draftProtectedMinistryIds,
      }),
    [publishedRevisions, publishedAssignments, eventRequirements, draftProtectedMinistryIds]
  );

  const ministryDiff = useMemo(
    () => computeEventMinistryDiff(initialMinistryIds, editMinistryIds),
    [initialMinistryIds, editMinistryIds]
  );

  const editableMinistryOptions = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; status: string }>();
    for (const m of allSbMinistries) {
      if (m.status === 'active') {
        byId.set(m.id, { id: m.id, name: m.name, status: m.status });
      }
    }
    for (const em of eventMinistries) {
      if (!byId.has(em.ministry_id)) {
        const meta =
          ministriesById[em.ministry_id] ??
          allSbMinistries.find((m) => m.id === em.ministry_id);
        byId.set(em.ministry_id, {
          id: em.ministry_id,
          name: meta?.name ?? 'Ministerio vinculado',
          status: meta?.status ?? 'inactive',
        });
      }
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [allSbMinistries, eventMinistries, ministriesById]);

  if (!currentUser) return null;

  const canManageEvents = canCreateEvent(currentUser, currentPermissions);
  const activeMinistryIds = allSbMinistries
    .filter((m) => m.status === 'active')
    .map((m) => m.id);
  const manageableIds = getManageableMinistryIds(
    currentUser,
    currentPermissions,
    activeMinistryIds
  );
  const canSeePlannerControl = canManageEvents || manageableIds.length > 0;

  if (isLoading) {
    return (
      <AppShell title="Detalle de reunión" maxWidthClass="max-w-5xl">
        <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center text-body-md text-light-on-surface-muted">
          Cargando ficha de la reunión desde Supabase...
        </div>
      </AppShell>
    );
  }

  if (error) {
    return (
      <AppShell title="Detalle de reunión" maxWidthClass="max-w-5xl">
        <div className="rounded-xl border border-light-error bg-light-error-container/30 p-gutter-lg flex flex-col gap-gutter-sm">
          <div className="flex items-start gap-2 text-body-md text-light-on-error-container dark:text-dark-on-error-container">
            <AlertCircle className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
            <span>{error.message}</span>
          </div>
          <div className="flex gap-gutter-sm">
            <button
              type="button"
              onClick={() => void refetch()}
              className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong bg-light-surface font-label text-label-sm"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reintentar</span>
            </button>
            <Link
              to="/eventos"
              className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong font-label text-label-sm"
            >
              Volver a eventos
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  if (!event) {
    return (
      <AppShell title="Evento no encontrado" maxWidthClass="max-w-5xl">
        <EmptyState
          title="Evento no encontrado"
          description="La reunión solicitada no existe o no pertenece a Iglesia Viña Los Ángeles."
          action={
            <Link
              to="/eventos"
              className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
            >
              Volver a eventos
            </Link>
          }
        />
      </AppShell>
    );
  }

  const local = formatSupabaseEventLocalTimes(event);
  const isPastEvent = Date.parse(event.starts_at) <= Date.now();
  const canModifyEvent = canManageEvents && event.status === 'scheduled' && !isPastEvent;

  const currentDurationMinutes = Math.max(
    1,
    Math.round((Date.parse(event.ends_at) - Date.parse(event.starts_at)) / 60_000)
  );

  const hasMinistryChanges =
    ministryDiff.toAdd.length > 0 || ministryDiff.toRemove.length > 0;

  const getMinistryName = (ministryId: string): string =>
    ministriesById[ministryId]?.name ??
    allSbMinistries.find((m) => m.id === ministryId)?.name ??
    'Ministerio';

  const openEditModal = () => {
    setScope('single');
    setSameSlot(true);
    setEditName(event.name);
    const currentType = (event.event_type ?? '').trim();
    if (EVENT_TYPE_PRESETS.includes(currentType as (typeof EVENT_TYPE_PRESETS)[number])) {
      setEditTypePreset(currentType);
      setEditCustomType('');
    } else if (currentType) {
      setEditTypePreset('__custom__');
      setEditCustomType(currentType);
    } else {
      setEditTypePreset('Reunión especial');
      setEditCustomType('');
    }
    setEditDate(local.dateLocal);
    setEditStart(local.startTimeLocal);
    setEditEnd(local.endTimeLocal);
    setEditArrival(local.arrivalTimeLocal ?? '');
    setEditRehearsalStart(local.rehearsalStartTimeLocal ?? '');
    setEditRehearsalEnd(local.rehearsalEndTimeLocal ?? '');
    setEditLocation(event.location ?? '');
    setEditDescription(event.description ?? '');
    setEditInstructions(event.instructions ?? '');

    const linkedIds = Array.from(new Set(eventMinistries.map((em) => em.ministry_id)));
    setInitialMinistryIds(linkedIds);
    setEditMinistryIds(linkedIds);
    setDraftProtectedMinistryIds([]);
    setLoadingDraftMinistries(true);
    const reqSeq = ++draftReqSeqRef.current;
    void fetchAdminEventPlanningMinistryIds(event.id)
      .then((ids) => {
        if (draftReqSeqRef.current === reqSeq) {
          setDraftProtectedMinistryIds(ids);
        }
      })
      .catch(() => {
        // Si no se pueden consultar borradores, el servidor igualmente protege planning_revisions/assignments.
      })
      .finally(() => {
        if (draftReqSeqRef.current === reqSeq) {
          setLoadingDraftMinistries(false);
        }
      });

    setEditConfirmStep(false);
    setModalError(null);
    setEditOpen(true);
  };

  const handleToggleEditMinistry = (ministryId: string) => {
    setModalError(null);
    const isCurrentlySelected = editMinistryIds.includes(ministryId);
    if (isCurrentlySelected && protectedMinistryIds.has(ministryId)) {
      setModalError(
        `No es posible retirar «${getMinistryName(ministryId)}» porque ya tiene planificación (borrador o publicada), requerimientos o asignaciones registradas.`
      );
      return;
    }
    setEditMinistryIds((prev) =>
      prev.includes(ministryId)
        ? prev.filter((item) => item !== ministryId)
        : [...prev, ministryId]
    );
  };

  const handlePrepareEditConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (!editName.trim()) {
      setModalError('El nombre de la reunión es obligatorio.');
      return;
    }
    if (!editStart || !editEnd || editStart >= editEnd) {
      setModalError('La hora de término debe ser posterior a la hora de inicio.');
      return;
    }
    if (scope === 'single') {
      if (!editDate) {
        setModalError('Selecciona la fecha de la reunión.');
        return;
      }
      if (
        editRehearsalStart &&
        editRehearsalEnd &&
        editRehearsalStart >= editRehearsalEnd
      ) {
        setModalError('La hora de término del ensayo debe ser posterior a su inicio.');
        return;
      }
      if (editTypePreset === '__custom__' && !editCustomType.trim()) {
        setModalError('Escribe el tipo de evento personalizado.');
        return;
      }
    }

    const removedProtected = ministryDiff.toRemove.filter((mid) =>
      protectedMinistryIds.has(mid)
    );
    if (removedProtected.length > 0) {
      setModalError(
        `No es posible retirar ministerios con planificación o asignaciones: ${removedProtected
          .map(getMinistryName)
          .join(', ')}.`
      );
      return;
    }

    if (event.series_id && scope !== 'single') {
      const origStartMin = hhMmToMinutes(local.startTimeLocal);
      const nextStartMin = hhMmToMinutes(editStart);
      const shiftMinutes = nextStartMin - origStartMin;
      if (
        shiftMinutes < MIN_RECURRING_SHIFT_MINUTES ||
        shiftMinutes > MAX_RECURRING_SHIFT_MINUTES
      ) {
        setModalError(
          `El desplazamiento horario debe estar entre ${MIN_RECURRING_SHIFT_MINUTES} y ${MAX_RECURRING_SHIFT_MINUTES} minutos (±7 días).`
        );
        return;
      }
      const nextDuration = hhMmToMinutes(editEnd) - nextStartMin;
      const newDurationMinutes =
        nextDuration !== currentDurationMinutes ? nextDuration : null;
      const hasSeriesFieldChanges =
        shiftMinutes !== 0 ||
        newDurationMinutes !== null ||
        editName.trim() !== event.name ||
        (editLocation.trim() || null) !== (event.location ?? null) ||
        (editInstructions.trim() || null) !== (event.instructions ?? null);

      if (!hasSeriesFieldChanges && !hasMinistryChanges) {
        setModalError('No se detectaron cambios en los datos ni en los ministerios de la serie.');
        return;
      }
    }

    setEditConfirmStep(true);
  };

  const handleConfirmSaveEdit = async () => {
    if (isMutating) return;
    setModalError(null);

    let fieldsUpdated = false;
    try {
      if (!event.series_id || scope === 'single') {
        const resolvedType =
          editTypePreset === '__custom__' ? editCustomType.trim() : editTypePreset;
        const hasSingleFieldChanges =
          editName.trim() !== event.name ||
          (resolvedType || null) !== (event.event_type ?? null) ||
          editDate !== local.dateLocal ||
          editStart !== local.startTimeLocal ||
          editEnd !== local.endTimeLocal ||
          (editArrival || null) !== (local.arrivalTimeLocal ?? null) ||
          (editRehearsalStart || null) !== (local.rehearsalStartTimeLocal ?? null) ||
          (editRehearsalEnd || null) !== (local.rehearsalEndTimeLocal ?? null) ||
          (editLocation.trim() || null) !== (event.location ?? null) ||
          (editDescription.trim() || null) !== (event.description ?? null) ||
          (editInstructions.trim() || null) !== (event.instructions ?? null);

        if (hasSingleFieldChanges || !hasMinistryChanges) {
          await updateEvent({
            eventId: event.id,
            name: editName.trim(),
            startsAtIso: localSantiagoToUtcIso(editDate, editStart),
            endsAtIso: localSantiagoToUtcIso(editDate, editEnd),
            eventType: resolvedType || null,
            description: editDescription.trim() || null,
            location: editLocation.trim() || null,
            instructions: editInstructions.trim() || null,
            arrivalAtIso: editArrival ? localSantiagoToUtcIso(editDate, editArrival) : null,
            rehearsalStartsAtIso: editRehearsalStart
              ? localSantiagoToUtcIso(editDate, editRehearsalStart)
              : null,
            rehearsalEndsAtIso: editRehearsalEnd
              ? localSantiagoToUtcIso(editDate, editRehearsalEnd)
              : null,
          });
          fieldsUpdated = true;
        }
      } else {
        const origStartMin = hhMmToMinutes(local.startTimeLocal);
        const nextStartMin = hhMmToMinutes(editStart);
        const shiftMinutes = nextStartMin - origStartMin;
        const nextDuration = hhMmToMinutes(editEnd) - nextStartMin;
        const newDurationMinutes =
          nextDuration !== currentDurationMinutes ? nextDuration : null;
        const newName = editName.trim() !== event.name ? editName.trim() : null;
        const newLocation =
          (editLocation.trim() || null) !== (event.location ?? null)
            ? editLocation.trim() || null
            : null;
        const newInstructions =
          (editInstructions.trim() || null) !== (event.instructions ?? null)
            ? editInstructions.trim() || null
            : null;
        const hasSeriesFieldChanges =
          shiftMinutes !== 0 ||
          newDurationMinutes !== null ||
          newName !== null ||
          newLocation !== null ||
          newInstructions !== null;

        if (hasSeriesFieldChanges) {
          await manageRecurringEvents({
            eventId: event.id,
            scope,
            action: 'edit',
            sameSlot: Boolean(sameSlot),
            shiftMinutes,
            newDurationMinutes,
            newName,
            newLocation,
            newInstructions,
          });
          fieldsUpdated = true;
        }
      }

      if (hasMinistryChanges) {
        try {
          await setEventMinistries({
            eventId: event.id,
            addMinistryIds: ministryDiff.toAdd,
            removeMinistryIds: ministryDiff.toRemove,
            scope: event.series_id ? scope : 'single',
            sameSlot: event.series_id && scope !== 'single' ? Boolean(sameSlot) : true,
          });
        } catch (minErr) {
          const detail =
            minErr instanceof Error
              ? minErr.message
              : 'No se pudieron actualizar los ministerios.';
          const msg = fieldsUpdated
            ? `Los datos generales de la reunión se actualizaron, pero los ministerios no pudieron modificarse: ${detail}`
            : detail;
          setModalError(msg);
          showToast(msg, 'error');
          if (fieldsUpdated) {
            await refetch();
          }
          return;
        }
      }

      setEditOpen(false);
      setEditConfirmStep(false);
      if (fieldsUpdated && hasMinistryChanges) {
        showToast('Reunión y ministerios actualizados correctamente en Supabase.', 'success');
      } else if (hasMinistryChanges) {
        showToast('Ministerios de la reunión actualizados correctamente en Supabase.', 'success');
      } else {
        showToast('Reunión actualizada correctamente en Supabase.', 'success');
      }
      await refetch();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo actualizar la reunión.';
      setModalError(msg);
      showToast(msg, 'error');
    }
  };

  const handleConfirmSingleCancel = async () => {
    if (isMutating) return;
    setCancelModalError(null);
    try {
      await cancelEvent(event.id);
      setCancelOpen(false);
      showToast('Reunión cancelada. Se cancelaron los turnos y recordatorios asociados.', 'info');
      await refetch();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo cancelar la reunión.';
      setCancelModalError(msg);
      showToast(msg, 'error');
    }
  };

  const handleConfirmSeriesCancel = async () => {
    if (isMutating) return;
    setCancelModalError(null);
    try {
      if (cancelScope === 'single') {
        await cancelEvent(event.id);
      } else {
        await manageRecurringEvents({
          eventId: event.id,
          scope: cancelScope,
          action: 'cancel',
          sameSlot: Boolean(cancelSameSlot),
          shiftMinutes: 0,
          newDurationMinutes: null,
          newName: null,
          newLocation: null,
          newInstructions: null,
        });
      }
      setCancelSeriesOpen(false);
      showToast(
        'Cancelación aplicada correctamente en Supabase. Turnos y recordatorios relacionados fueron cancelados.',
        'info'
      );
      navigate('/eventos');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo cancelar la serie de reuniones.';
      setCancelModalError(msg);
      showToast(msg, 'error');
    }
  };

  return (
    <AppShell
      title={event.name}
      subtitle={`${formatDateLongEs(local.dateLocal)} · ${local.startTimeLocal} – ${local.endTimeLocal}${
        event.location ? ` · ${event.location}` : ''
      }`}
      headerActions={
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <Link
            to="/calendario"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Calendario</span>
          </Link>
          {canModifyEvent && (
            <>
              <button
                type="button"
                onClick={openEditModal}
                className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
              >
                <Edit3 className="w-4 h-4" />
                <span>{event.series_id ? 'Editar serie / evento' : 'Editar'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCancelModalError(null);
                  if (event.series_id) {
                    setCancelScope('single');
                    setCancelSameSlot(true);
                    setCancelSeriesOpen(true);
                  } else {
                    setCancelOpen(true);
                  }
                }}
                className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-error text-light-error font-label text-label-md hover:bg-light-error-container/20"
              >
                <Trash2 className="w-4 h-4" />
                <span>{event.series_id ? 'Cancelar serie / evento' : 'Cancelar evento'}</span>
              </button>
            </>
          )}
          {canSeePlannerControl && event.status === 'scheduled' && (
            isSupabasePlanning ? (
              <Link
                to={`/planificacion/${event.id}`}
                className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
              >
                <CalendarCheck className="w-4 h-4" />
                <span>Planificar turnos</span>
              </Link>
            ) : (
              <button
                type="button"
                disabled
                title="La planificación interactiva de turnos en Supabase se habilitará en la próxima etapa"
                className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-surface-subtle dark:bg-dark-surface text-light-on-surface-muted border border-light-outline dark:border-dark-outline font-label text-label-md opacity-70 cursor-not-allowed"
              >
                <CalendarCheck className="w-4 h-4" />
                <span>Planificar turnos (próximamente)</span>
              </button>
            )
          )}
        </div>
      }
      maxWidthClass="max-w-5xl"
    >
      <div className="flex flex-col gap-gutter-md">
        {event.status === 'cancelled' && (
          <div className="rounded-xl border border-light-error bg-light-error-container/30 p-gutter-md text-body-md text-light-on-error-container dark:text-dark-on-error-container">
            Esta reunión fue cancelada. Su historial se conserva para consulta administrativa.
          </div>
        )}

        {isPastEvent && event.status === 'scheduled' && canManageEvents && (
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm text-body-md text-light-on-surface-muted">
            Esta reunión ya comenzó o pertenece al pasado, por lo que no puede editarse ni cancelarse.
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start">
          <div className="lg:col-span-2 flex flex-col gap-gutter-md">
            {/* Resumen horario y metadata */}
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-gutter-xs">
                  {event.event_type && (
                    <span className="px-gutter-sm py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface border border-light-outline dark:border-dark-outline font-label text-label-sm">
                      {event.event_type}
                    </span>
                  )}
                  {series && (
                    <span className="inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-sm">
                      <Repeat className="w-3.5 h-3.5" />
                      <span>Serie: {series.name}</span>
                    </span>
                  )}
                </div>
                <span
                  className={`px-gutter-sm py-0.5 rounded-full font-label text-label-sm ${
                    event.status === 'cancelled'
                      ? 'bg-light-error-container text-light-on-error-container'
                      : event.status === 'completed'
                      ? 'bg-light-surface-subtle text-light-on-surface-muted'
                      : 'bg-light-success-container text-light-on-success-container'
                  }`}
                >
                  {event.status === 'cancelled'
                    ? 'Cancelada'
                    : event.status === 'completed'
                    ? 'Finalizada'
                    : 'Programada'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm pt-gutter-xs">
                <div className="flex items-start gap-gutter-xs">
                  <Calendar className="w-4 h-4 text-light-primary mt-0.5 shrink-0" />
                  <div>
                    <span className="text-label-sm text-light-on-surface-muted block">Fecha y reunión</span>
                    <span className="font-title text-title-md tabular-nums">
                      {formatDateLongEs(local.dateLocal)} · {local.startTimeLocal}–{local.endTimeLocal}
                    </span>
                  </div>
                </div>
                <div className="flex items-start gap-gutter-xs">
                  <Clock className="w-4 h-4 text-light-primary mt-0.5 shrink-0" />
                  <div>
                    <span className="text-label-sm text-light-on-surface-muted block">
                      Llegada / Ensayo
                    </span>
                    <span className="font-title text-title-md tabular-nums">
                      {local.arrivalTimeLocal ? `Llegada ${local.arrivalTimeLocal}` : 'Sin llegada definida'}
                      {local.rehearsalStartTimeLocal
                        ? ` · Ensayo ${local.rehearsalStartTimeLocal}${
                            local.rehearsalEndTimeLocal ? `–${local.rehearsalEndTimeLocal}` : ''
                          }`
                        : ''}
                    </span>
                  </div>
                </div>
                <div className="flex items-start gap-gutter-xs">
                  <MapPin className="w-4 h-4 text-light-primary mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <span className="text-label-sm text-light-on-surface-muted block">Ubicación</span>
                    <span className="font-title text-title-md block truncate">
                      {event.location || 'Por definir'}
                    </span>
                  </div>
                </div>
              </div>

              {event.description && (
                <div className="pt-gutter-xs border-t border-light-outline dark:border-dark-outline">
                  <span className="font-label text-label-sm text-light-on-surface-muted block">
                    Descripción
                  </span>
                  <p className="text-body-md mt-0.5">{event.description}</p>
                </div>
              )}
            </section>

            {/* Equipos y servidores publicados (solo lectura y estrictamente publicados) */}
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-title text-title-lg">Equipos y servidores publicados</h2>
                <span className="text-label-sm text-light-on-surface-muted tabular-nums">
                  {publishedAssignments.length}
                </span>
              </div>

              {publishedAssignments.length === 0 ? (
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Aún no hay servidores asignados a esta reunión
                </p>
              ) : (
                <div className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                  {publishedAssignments.map((a) => {
                    const ministry = ministriesById[a.ministry_id];
                    const role = serviceRolesById[a.service_role_id];
                    const req = a.event_requirement_id
                      ? requirementById.get(a.event_requirement_id)
                      : undefined;
                    const team = req?.team_id ? teamsById[req.team_id] : undefined;
                    const prof = a.user_id ? profilesById[a.user_id] : undefined;
                    const aStart = utcIsoToLocalSantiago(a.starts_at).timeLocal;
                    const aEnd = utcIsoToLocalSantiago(a.ends_at).timeLocal;

                    return (
                      <div
                        key={a.id}
                        className="py-gutter-sm flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-title text-title-md">
                            {prof?.full_name ?? 'Cupo vacante'}
                          </p>
                          <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                            {ministry?.name ?? 'Ministerio'}
                            {team ? ` · ${team.name}` : ''} · {role?.name ?? 'Función'} · Cupo #
                            {a.slot_number} ({aStart}–{aEnd})
                          </p>
                        </div>
                        <ConfirmationBadge status={a.status} />
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <aside className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-title text-title-md">Ministerios convocados</h2>
            {eventMinistries.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted">
                Sin ministerios vinculados en esta reunión.
              </p>
            ) : (
              <div className="flex flex-col gap-gutter-sm">
                {eventMinistries.map((em) => {
                  const min = ministriesById[em.ministry_id];
                  const isPublished = publishedRevisions.some(
                    (r) => r.ministry_id === em.ministry_id && r.status === 'published'
                  );
                  const arrivalTime = em.arrival_at
                    ? utcIsoToLocalSantiago(em.arrival_at).timeLocal
                    : local.arrivalTimeLocal;
                  const rehearsalTime = em.rehearsal_starts_at
                    ? utcIsoToLocalSantiago(em.rehearsal_starts_at).timeLocal
                    : local.rehearsalStartTimeLocal;

                  return (
                    <div
                      key={em.id}
                      className="p-gutter-sm rounded-lg border border-light-outline dark:border-dark-outline flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-title text-title-md">{min?.name ?? 'Ministerio'}</p>
                        <PlanningStatusBadge status={isPublished ? 'published' : 'unplanned'} />
                      </div>
                      {(arrivalTime || rehearsalTime) && (
                        <p className="text-label-sm text-light-on-surface-muted tabular-nums">
                          {arrivalTime ? `Llegada ${arrivalTime}` : ''}
                          {arrivalTime && rehearsalTime ? ' · ' : ''}
                          {rehearsalTime ? `Ensayo ${rehearsalTime}` : ''}
                        </p>
                      )}
                      {em.instructions && (
                        <p className="text-label-sm text-light-on-surface-muted">{em.instructions}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {event.instructions && (
              <div className="pt-gutter-sm border-t border-light-outline dark:border-dark-outline">
                <span className="font-label text-label-md block mb-1">Instrucciones generales</span>
                <p className="text-body-md text-light-on-surface-muted whitespace-pre-line">
                  {event.instructions}
                </p>
              </div>
            )}
          </aside>
        </div>
      </div>

      {/* Modal edición individual o serie recurrente */}
      {editOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-center justify-center p-gutter-md overflow-y-auto"
        >
          <div className="w-full max-w-xl rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md my-auto">
            <h2 className="font-headline text-headline-md">
              {editConfirmStep ? 'Confirmar cambios en Supabase' : 'Editar reunión'}
            </h2>

            {modalError && (
              <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container">
                {modalError}
              </div>
            )}

            {editConfirmStep ? (
              <div className="flex flex-col gap-gutter-md">
                <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface border border-light-outline dark:border-dark-outline p-gutter-md flex flex-col gap-1 text-body-md">
                  <p>
                    <span className="text-light-on-surface-muted">Alcance:</span>{' '}
                    <strong>
                      {event.series_id ? RECURRING_SCOPE_LABELS[scope] : 'Reunión individual'}
                    </strong>
                  </p>
                  {event.series_id && scope !== 'single' && (
                    <p>
                      <span className="text-light-on-surface-muted">Bloque horario:</span>{' '}
                      <strong>
                        {sameSlot
                          ? `Solo reuniones de las ${local.startTimeLocal}`
                          : 'Todos los horarios de la serie'}
                      </strong>
                    </p>
                  )}
                  <p>
                    <span className="text-light-on-surface-muted">Nombre:</span>{' '}
                    <strong>{editName.trim()}</strong>
                  </p>
                  <p>
                    <span className="text-light-on-surface-muted">Horario:</span>{' '}
                    <strong className="tabular-nums">
                      {scope === 'single' ? `${editDate} · ` : ''}
                      {editStart} – {editEnd}
                    </strong>
                  </p>
                  <p>
                    <span className="text-light-on-surface-muted">Ubicación:</span>{' '}
                    <strong>{editLocation.trim() || 'Sin cambios / vacía'}</strong>
                  </p>
                  <div className="pt-1 border-t border-light-outline dark:border-dark-outline flex flex-col gap-0.5">
                    <span className="text-light-on-surface-muted">Ministerios participantes:</span>
                    {hasMinistryChanges ? (
                      <>
                        {ministryDiff.toAdd.length > 0 && (
                          <p className="text-light-success">
                            <strong>Se agregarán:</strong>{' '}
                            {ministryDiff.toAdd.map(getMinistryName).join(', ')}
                          </p>
                        )}
                        {ministryDiff.toRemove.length > 0 && (
                          <p className="text-light-error">
                            <strong>Se retirarán:</strong>{' '}
                            {ministryDiff.toRemove.map(getMinistryName).join(', ')}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-body-md">
                        Sin cambios en ministerios ({editMinistryIds.length} vinculados).
                      </p>
                    )}
                  </div>
                </div>

                <p className="text-body-md text-light-on-surface-muted">
                  Las reuniones pasadas y la planificación, funciones, horarios y asignaciones existentes se conservan intactas. ¿Confirmas aplicar estos cambios?
                </p>

                <div className="flex justify-end gap-gutter-sm">
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => setEditConfirmStep(false)}
                    className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
                  >
                    Volver a editar
                  </button>
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => void handleConfirmSaveEdit()}
                    className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50"
                  >
                    {isMutating ? 'Guardando...' : 'Confirmar y guardar'}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handlePrepareEditConfirm} className="flex flex-col gap-gutter-md">
                {event.series_id && (
                  <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Alcance de edición en la serie</span>
                    {(['single', 'next', 'following', 'future'] as const).map((sc) => (
                      <label key={sc} className="flex items-center gap-gutter-xs text-body-md">
                        <input
                          type="radio"
                          name="scope"
                          checked={scope === sc}
                          onChange={() => setScope(sc)}
                          className="text-light-primary"
                        />
                        <span>{RECURRING_SCOPE_LABELS[sc]}</span>
                      </label>
                    ))}

                    {scope !== 'single' && (
                      <label className="mt-1 pt-1 border-t border-light-outline dark:border-dark-outline flex items-center gap-gutter-xs text-label-md">
                        <input
                          type="checkbox"
                          checked={sameSlot}
                          onChange={(e) => setSameSlot(e.target.checked)}
                          className="rounded text-light-primary"
                        />
                        <span>Aplicar únicamente al mismo horario ({local.startTimeLocal})</span>
                      </label>
                    )}
                  </div>
                )}

                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Nombre *</span>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                  />
                </label>

                {scope === 'single' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md">Fecha (Chile) *</span>
                      <input
                        type="date"
                        required
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                      />
                    </label>
                    <div className="flex flex-col gap-gutter-xs">
                      <label className="flex flex-col gap-gutter-xs">
                        <span className="font-label text-label-md">Tipo de evento</span>
                        <select
                          value={editTypePreset}
                          onChange={(e) => setEditTypePreset(e.target.value)}
                          className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                        >
                          {EVENT_TYPE_PRESETS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                          <option value="__custom__">Otro (personalizado)</option>
                        </select>
                      </label>
                      {editTypePreset === '__custom__' && (
                        <input
                          type="text"
                          value={editCustomType}
                          onChange={(e) => setEditCustomType(e.target.value)}
                          placeholder="Tipo personalizado..."
                          className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                        />
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-gutter-sm">
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Inicio *</span>
                    <input
                      type="time"
                      required
                      value={editStart}
                      onChange={(e) => setEditStart(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Término *</span>
                    <input
                      type="time"
                      required
                      value={editEnd}
                      onChange={(e) => setEditEnd(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                    />
                  </label>
                </div>

                {scope === 'single' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md">Llegada (opc.)</span>
                      <input
                        type="time"
                        value={editArrival}
                        onChange={(e) => setEditArrival(e.target.value)}
                        className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                      />
                    </label>
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md">Inicio ensayo</span>
                      <input
                        type="time"
                        value={editRehearsalStart}
                        onChange={(e) => setEditRehearsalStart(e.target.value)}
                        className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                      />
                    </label>
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md">Fin ensayo</span>
                      <input
                        type="time"
                        value={editRehearsalEnd}
                        onChange={(e) => setEditRehearsalEnd(e.target.value)}
                        className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                      />
                    </label>
                  </div>
                )}

                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Ubicación</span>
                  <input
                    type="text"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                  />
                </label>

                {scope === 'single' && (
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Descripción</span>
                    <textarea
                      rows={2}
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                    />
                  </label>
                )}

                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Instrucciones</span>
                  <textarea
                    rows={2}
                    value={editInstructions}
                    onChange={(e) => setEditInstructions(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                  />
                </label>

                <fieldset className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-gutter-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <legend className="font-label text-label-md">
                      Ministerios participantes
                    </legend>
                    <span className="text-label-sm text-light-on-surface-muted tabular-nums">
                      {editMinistryIds.length} seleccionados
                    </span>
                  </div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Solo se aplican las adiciones y retiros marcados aquí al alcance elegido; otros ministerios ya vinculados en otras reuniones de la serie se conservan. Los ministerios con planificación en borrador o publicada, requerimientos o asignaciones están protegidos.
                  </p>
                  {loadingDraftMinistries && (
                    <p className="text-label-sm text-light-on-surface-muted">
                      Verificando planificaciones en borrador...
                    </p>
                  )}

                  {editableMinistryOptions.length === 0 ? (
                    <p className="text-body-md text-light-on-surface-muted py-gutter-xs">
                      No hay ministerios activos registrados todavía.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs max-h-56 overflow-y-auto pt-1">
                      {editableMinistryOptions.map((min) => {
                        const isSelected = editMinistryIds.includes(min.id);
                        const wasInitiallyLinked = initialMinistryIds.includes(min.id);
                        const isProtected = protectedMinistryIds.has(min.id);
                        const disableUncheck = isSelected && isProtected;
                        const statusLabel = !wasInitiallyLinked && isSelected
                          ? 'Se agregará'
                          : wasInitiallyLinked && !isSelected
                          ? 'Se retirará'
                          : isProtected && wasInitiallyLinked
                          ? 'Protegido'
                          : wasInitiallyLinked
                          ? 'Actual'
                          : null;

                        return (
                          <label
                            key={min.id}
                            className={`flex items-center justify-between gap-2 rounded border px-gutter-sm py-gutter-xs text-body-md transition-colors ${
                              isSelected
                                ? 'border-light-primary bg-light-primary-container/20 dark:bg-dark-primary-container/20'
                                : 'border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated'
                            } ${disableUncheck ? 'cursor-not-allowed opacity-90' : 'cursor-pointer'}`}
                          >
                            <span className="flex items-center gap-gutter-xs min-w-0">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                disabled={disableUncheck}
                                onChange={() => handleToggleEditMinistry(min.id)}
                                className="rounded text-light-primary shrink-0 disabled:opacity-60"
                              />
                              <span className="truncate">{min.name}</span>
                              {min.status !== 'active' && (
                                <span className="text-label-sm text-light-on-surface-muted shrink-0">
                                  (inactivo)
                                </span>
                              )}
                            </span>
                            {statusLabel && (
                              <span
                                className={`inline-flex items-center gap-0.5 text-label-sm shrink-0 ${
                                  statusLabel === 'Se agregará'
                                    ? 'text-light-success'
                                    : statusLabel === 'Se retirará'
                                    ? 'text-light-error'
                                    : 'text-light-on-surface-muted'
                                }`}
                              >
                                {isProtected && wasInitiallyLinked && (
                                  <Lock className="w-3 h-3" aria-hidden="true" />
                                )}
                                <span>{statusLabel}</span>
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </fieldset>

                <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
                  <button
                    type="button"
                    onClick={() => setEditOpen(false)}
                    className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
                  >
                    Revisar cambios
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Confirmación cancelación individual */}
      <ConfirmDialog
        open={cancelOpen}
        title="Cancelar evento"
        description="Esta acción marcará la reunión como cancelada en Supabase y cancelará automáticamente los turnos y recordatorios relacionados. Las reuniones no se eliminan físicamente."
        confirmLabel={isMutating ? 'Cancelando...' : 'Sí, cancelar evento'}
        destructive
        onCancel={() => setCancelOpen(false)}
        onConfirm={() => void handleConfirmSingleCancel()}
      />

      {/* Modal cancelación con alcance de serie */}
      {cancelSeriesOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-center justify-center p-gutter-md"
        >
          <div className="w-full max-w-lg rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-headline text-headline-md text-light-error">
              Cancelar reunión recurrente
            </h2>
            <p className="text-body-md text-light-on-surface-muted">
              Las reuniones seleccionadas <strong>no se eliminan físicamente</strong>: se marcan como <strong>canceladas</strong> para conservar el historial y se cancelan automáticamente los turnos y recordatorios relacionados (sin modificar reuniones pasadas).
            </p>

            {cancelModalError && (
              <div
                role="alert"
                className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm flex items-start gap-2 text-body-md text-light-on-error-container dark:text-dark-on-error-container"
              >
                <AlertCircle className="w-4 h-4 text-light-error shrink-0 mt-0.5" />
                <span>{cancelModalError}</span>
              </div>
            )}

            <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Alcance de la cancelación</span>
              {(['single', 'next', 'following', 'future'] as const).map((sc) => (
                <label key={sc} className="flex items-center gap-gutter-xs text-body-md">
                  <input
                    type="radio"
                    name="cancelScope"
                    checked={cancelScope === sc}
                    onChange={() => {
                      setCancelScope(sc);
                      setCancelModalError(null);
                    }}
                    className="text-light-primary"
                  />
                  <span>{RECURRING_SCOPE_LABELS[sc]}</span>
                </label>
              ))}

              {cancelScope !== 'single' && (
                <label className="mt-1 pt-1 border-t border-light-outline dark:border-dark-outline flex items-center gap-gutter-xs text-label-md">
                  <input
                    type="checkbox"
                    checked={cancelSameSlot}
                    onChange={(e) => {
                      setCancelSameSlot(e.target.checked);
                      setCancelModalError(null);
                    }}
                    className="rounded text-light-primary"
                  />
                  <span>Aplicar únicamente al mismo horario ({local.startTimeLocal})</span>
                </label>
              )}
            </div>

            <div className="flex justify-end gap-gutter-sm">
              <button
                type="button"
                disabled={isMutating}
                onClick={() => {
                  setCancelModalError(null);
                  setCancelSeriesOpen(false);
                }}
                className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={isMutating}
                onClick={() => void handleConfirmSeriesCancel()}
                className="px-gutter-md py-gutter-sm rounded bg-light-error text-light-on-error font-label text-label-md disabled:opacity-50"
              >
                {isMutating ? 'Cancelando...' : 'Confirmar cancelación'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
};

const DemoEventDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { db, currentUser, currentPermissions, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const event = db?.events.find((e) => e.id === id);
  const [editOpen, setEditOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [scope, setScope] = useState<SeriesEditScope>('single');
  const [editTitle, setEditTitle] = useState(event?.title ?? '');
  const [editDate, setEditDate] = useState(event?.date_local ?? '');
  const [editStart, setEditStart] = useState(event?.start_time_local ?? '');
  const [editEnd, setEditEnd] = useState(event?.end_time_local ?? '');
  const [editLocation, setEditLocation] = useState(event?.location ?? '');

  if (!db || !currentUser) return null;

  if (!event) {
    return (
      <AppShell title="Evento no encontrado">
        <EmptyState
          title="Evento no encontrado"
          description="El evento solicitado no existe."
          action={
            <Link to="/eventos" className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">
              Volver a eventos
            </Link>
          }
        />
      </AppShell>
    );
  }

  const canManageEvents = canCreateEvent(currentUser, currentPermissions);
  const manageableIds = getManageableMinistryIds(
    currentUser,
    currentPermissions,
    db.ministries.map((m) => m.id)
  );
  const canOpenPlanner = canManageEvents || manageableIds.length > 0;

  const eventMinistries = db.eventMinistries.filter((em) => em.event_id === event.id);
  const publishedAssignments = db.assignments.filter(
    (a) =>
      a.event_id === event.id &&
      !a.is_draft &&
      a.profile_id !== null &&
      a.confirmation_status !== 'cancelled' &&
      a.confirmation_status !== 'rejected'
  );

  const openEditModal = () => {
    setEditTitle(event.title);
    setEditDate(event.date_local);
    setEditStart(event.start_time_local);
    setEditEnd(event.end_time_local);
    setEditLocation(event.location);
    setScope('single');
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTitle.trim() || editStart >= editEnd) {
      showToast('Verifica título y rango horario válido.', 'error');
      return;
    }

    const todayLocal = getTodayLocalSantiago();
    const nowIso = new Date().toISOString();

    await updateDatabase((prev) => {
      const result = applyEventUpdateWithScope({
        targetEvent: event,
        scope,
        todayLocal,
        patch: {
          title: editTitle.trim(),
          date_local: editDate,
          start_time_local: editStart,
          end_time_local: editEnd,
          location: editLocation.trim(),
        },
        events: prev.events,
        assignments: prev.assignments,
      });

      const affectedProfiles = Array.from(
        new Set(
          result.updatedAssignments
            .filter((a) => result.affectedConfirmedAssignmentIds.includes(a.id) && a.profile_id)
            .map((a) => a.profile_id as string)
        )
      );

      const newNotifs = affectedProfiles.map((pid) => ({
        id: createUuid(),
        organization_id: prev.organization.id,
        recipient_profile_id: pid,
        type: 'shift_changed' as const,
        title: `Cambio de horario/lugar · ${editTitle.trim()}`,
        body: 'Se modificó una reunión en la que tenías turno confirmado. Por favor revisa y vuelve a confirmar.',
        link_path: '/mi-calendario',
        read_at: null,
        email_queued: true,
        created_at: nowIso,
      }));

      return {
        ...prev,
        events: result.updatedEvents,
        assignments: result.updatedAssignments,
        notifications: [...newNotifs, ...prev.notifications],
        auditLogs: [
          {
            id: createUuid(),
            organization_id: prev.organization.id,
            actor_profile_id: currentUser.id,
            action: 'EDIT_EVENT_SERIES',
            entity_type: 'event',
            entity_id: event.id,
            summary: `Actualizó "${editTitle.trim()}" (alcance: ${scope}). ${result.affectedConfirmedAssignmentIds.length} confirmaciones pasaron a reconfirmación.`,
            created_at: nowIso,
          },
          ...prev.auditLogs,
        ],
      };
    });

    setEditOpen(false);
    showToast('Evento actualizado correctamente.', 'success');
  };

  const handleCancelEvent = async () => {
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => {
      const impactedUsers = Array.from(
        new Set(
          prev.assignments
            .filter(
              (a) =>
                a.event_id === event.id &&
                !a.is_draft &&
                a.profile_id &&
                a.confirmation_status !== 'cancelled'
            )
            .map((a) => a.profile_id as string)
        )
      );
      return {
        ...prev,
        events: prev.events.map((ev) =>
          ev.id === event.id ? { ...ev, status: 'cancelled', updated_at: nowIso } : ev
        ),
        assignments: prev.assignments.map((a) =>
          a.event_id === event.id
            ? { ...a, confirmation_status: 'cancelled', updated_at: nowIso }
            : a
        ),
        notifications: [
          ...impactedUsers.map((pid) => ({
            id: createUuid(),
            organization_id: prev.organization.id,
            recipient_profile_id: pid,
            type: 'event_cancelled' as const,
            title: `Reunión cancelada · ${event.title}`,
            body: `La reunión del ${event.date_local} (${event.start_time_local}) fue cancelada.`,
            link_path: '/mi-calendario',
            read_at: null,
            email_queued: true,
            created_at: nowIso,
          })),
          ...prev.notifications,
        ],
      };
    });
    setCancelOpen(false);
    showToast('Evento cancelado y servidores notificados.', 'info');
    navigate('/eventos');
  };

  return (
    <AppShell
      title={event.title}
      subtitle={`${formatDateLongEs(event.date_local)} · ${event.start_time_local} – ${event.end_time_local} · ${event.location}`}
      headerActions={
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <Link
            to="/calendario"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Calendario</span>
          </Link>
          {canManageEvents && event.status === 'scheduled' && (
            <>
              <button
                type="button"
                onClick={openEditModal}
                className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
              >
                <Edit3 className="w-4 h-4" />
                <span>{event.series_id ? 'Editar serie / evento' : 'Editar'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCancelOpen(true)}
                className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-error text-light-error font-label text-label-md"
              >
                <Trash2 className="w-4 h-4" />
                <span>Cancelar evento</span>
              </button>
            </>
          )}
          {canOpenPlanner && event.status === 'scheduled' && (
            <Link
              to={`/planificacion/${event.id}`}
              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
            >
              <CalendarCheck className="w-4 h-4" />
              <span>Ir al planificador</span>
            </Link>
          )}
        </div>
      }
      maxWidthClass="max-w-5xl"
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start">
        <div className="lg:col-span-2 flex flex-col gap-gutter-md">
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
            <h2 className="font-title text-title-lg">Equipos y servidores publicados</h2>
            {publishedAssignments.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Aún no hay asignaciones publicadas para esta reunión.
              </p>
            ) : (
              <div className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                {publishedAssignments.map((a) => {
                  const ministry = db.ministries.find((m) => m.id === a.ministry_id);
                  const role = db.serviceRoles.find((r) => r.id === a.service_role_id);
                  const prof = db.profiles.find((p) => p.id === a.profile_id);
                  return (
                    <div key={a.id} className="py-gutter-sm flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
                          {ministry?.name} · {role?.name}
                        </span>
                        <strong className="block sm:inline sm:ml-2">{prof?.full_name}</strong>
                      </div>
                      <ConfirmationBadge status={a.confirmation_status} />
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <aside className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-md">Ministerios convocados</h2>
          {eventMinistries.length === 0 ? (
            <p className="text-body-md text-light-on-surface-muted">Sin ministerios vinculados.</p>
          ) : (
            <div className="flex flex-col gap-gutter-sm">
              {eventMinistries.map((em) => {
                const min = db.ministries.find((m) => m.id === em.ministry_id);
                const rev = db.planningRevisions.find(
                  (r) => r.event_id === event.id && r.ministry_id === em.ministry_id
                );
                return (
                  <div
                    key={em.id}
                    className="p-gutter-sm rounded-lg border border-light-outline dark:border-dark-outline flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-title text-title-md">{min?.name}</p>
                      <p className="text-label-sm text-light-on-surface-muted tabular-nums">
                        Llegada {em.arrival_time_local}
                        {em.rehearsal_time_local ? ` · Ensayo ${em.rehearsal_time_local}` : ''}
                      </p>
                    </div>
                    <PlanningStatusBadge status={rev?.status ?? 'unplanned'} />
                  </div>
                );
              })}
            </div>
          )}
          {event.instructions && (
            <div className="pt-gutter-sm border-t border-light-outline dark:border-dark-outline">
              <span className="font-label text-label-md block mb-1">Instrucciones</span>
              <p className="text-body-md text-light-on-surface-muted">{event.instructions}</p>
            </div>
          )}
        </aside>
      </div>

      {/* Modal edición con alcance de serie */}
      {editOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-center justify-center p-gutter-md"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
          >
            <h2 className="font-headline text-headline-md">Editar evento</h2>

            {event.series_id && (
              <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Alcance del cambio en la serie</span>
                <label className="flex items-center gap-gutter-xs text-body-md">
                  <input
                    type="radio"
                    name="scope"
                    checked={scope === 'single'}
                    onChange={() => setScope('single')}
                    className="text-light-primary"
                  />
                  <span>Solamente esta reunión</span>
                </label>
                <label className="flex items-center gap-gutter-xs text-body-md">
                  <input
                    type="radio"
                    name="scope"
                    checked={scope === 'this_and_following'}
                    onChange={() => setScope('this_and_following')}
                    className="text-light-primary"
                  />
                  <span>Esta reunión y las siguientes (sin tocar reuniones pasadas)</span>
                </label>
                <label className="flex items-center gap-gutter-xs text-body-md">
                  <input
                    type="radio"
                    name="scope"
                    checked={scope === 'future_series'}
                    onChange={() => setScope('future_series')}
                    className="text-light-primary"
                  />
                  <span>Toda la serie futura</span>
                </label>
              </div>
            )}

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Título</span>
              <input
                type="text"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              />
            </label>

            {scope === 'single' && (
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Fecha</span>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                />
              </label>
            )}

            <div className="grid grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Inicio</span>
                <input
                  type="time"
                  value={editStart}
                  onChange={(e) => setEditStart(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Término</span>
                <input
                  type="time"
                  value={editEnd}
                  onChange={(e) => setEditEnd(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                />
              </label>
            </div>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Ubicación</span>
              <input
                type="text"
                value={editLocation}
                onChange={(e) => setEditLocation(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              />
            </label>

            <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
              >
                Guardar cambios
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={cancelOpen}
        title="Cancelar evento"
        description="Esta acción cancelará la reunión y notificará a todos los servidores con turnos publicados en ella."
        confirmLabel="Sí, cancelar evento"
        destructive
        onCancel={() => setCancelOpen(false)}
        onConfirm={handleCancelEvent}
      />
    </AppShell>
  );
};
