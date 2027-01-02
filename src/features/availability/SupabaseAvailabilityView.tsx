import { interfaceMessage } from '../../lib/interfaceMessage';
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CalendarOff,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  RefreshCw,
  Repeat,
  Trash2,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseAvailability } from '../../hooks/useSupabaseAvailability';
import { useSupabasePersonalCalendar } from '../../hooks/useSupabasePersonalCalendar';
import {
  buildFullDayUtcBoundsSantiago,
  buildPartialDayUtcBoundsSantiago,
  doSupabaseAvailabilityAndShiftOverlap,
  formatAvailabilityRowRangeEs,
  groupSupabaseAvailabilities,
  isSupabaseAvailabilityPast,
  type SupabaseRecurringAvailabilityGroup,
} from '../../services/supabase/supabaseAvailabilityService';
import { formatPersonalCalendarLocalTimes } from '../../services/supabase/supabasePersonalCalendarService';
import type { SupabaseAvailabilityRow } from '../../types/domain';
import {
  addDaysLocal,
  formatDateShortEs,
  getTodayLocalSantiago,
  utcIsoToLocalSantiago,
} from '../../utils/datetime';

const WEEKDAYS = [
  { value: 0, label: 'Dom' },
  { value: 1, label: 'Lun' },
  { value: 2, label: 'Mar' },
  { value: 3, label: 'Mié' },
  { value: 4, label: 'Jue' },
  { value: 5, label: 'Vie' },
  { value: 6, label: 'Sáb' },
];

export const SupabaseAvailabilityView: React.FC = () => {
  const { currentUser } = usePlatform();
  const { showToast } = useToast();

  const todayLocal = getTodayLocalSantiago();

  const {
    availabilities,
    orgSettings,
    isLoading,
    error,
    refetch,
    saveSingle,
    cancelSingle,
    saveRecurring,
    cancelRecurring,
    isMutating,
  } = useSupabaseAvailability();

  const { shifts } = useSupabasePersonalCalendar({
    startDate: todayLocal,
    includeInactive: false,
  });

  const [modeTab, setModeTab] = useState<'single' | 'recurring'>('single');

  // Estado formulario puntual / rango
  const [editingAvailabilityId, setEditingAvailabilityId] = useState<string | null>(null);
  const [singleStartDate, setSingleStartDate] = useState<string>(todayLocal);
  const [singleEndDate, setSingleEndDate] = useState<string>(todayLocal);
  const [singleAllDay, setSingleAllDay] = useState<boolean>(true);
  const [singleStartTime, setSingleStartTime] = useState<string>('08:00');
  const [singleEndTime, setSingleEndTime] = useState<string>('14:00');

  // Estado formulario recurrente
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [recStartDate, setRecStartDate] = useState<string>(todayLocal);
  const [recUntilDate, setRecUntilDate] = useState<string>(addDaysLocal(todayLocal, 90));
  const [recWeekdays, setRecWeekdays] = useState<number[]>([0]);
  const [recInterval, setRecInterval] = useState<number>(1);
  const [recAllDay, setRecAllDay] = useState<boolean>(true);
  const [recStartTime, setRecStartTime] = useState<string>('08:00');
  const [recEndTime, setRecEndTime] = useState<string>('14:00');

  // Expansión de ocurrencias y diálogos de confirmación
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [cancelSingleTarget, setCancelSingleTarget] = useState<SupabaseAvailabilityRow | null>(
    null
  );
  const [cancelGroupTarget, setCancelGroupTarget] =
    useState<SupabaseRecurringAvailabilityGroup | null>(null);

  const deadlineDay = orgSettings.availability_deadline_day ?? 25;
  const currentDayOfMonth = Number(todayLocal.slice(8, 10));
  const isPastAdvisoryDeadline = currentDayOfMonth > deadlineDay;

  const grouped = useMemo(
    () => groupSupabaseAvailabilities(availabilities),
    [availabilities]
  );

  // Detección local informativa de solapamientos con turnos asignados (sin auto-cancelar jamás)
  const conflictingShifts = useMemo(() => {
    return shifts.filter((shift) => {
      if (
        shift.event_status !== 'scheduled' ||
        shift.assignment_status === 'cancelled' ||
        shift.assignment_status === 'rejected'
      ) {
        return false;
      }
      return availabilities.some((av) =>
        doSupabaseAvailabilityAndShiftOverlap(av, shift)
      );
    });
  }, [availabilities, shifts]);

  if (!currentUser) return null;

  const resetSingleForm = () => {
    setEditingAvailabilityId(null);
    setSingleStartDate(todayLocal);
    setSingleEndDate(todayLocal);
    setSingleAllDay(true);
    setSingleStartTime('08:00');
    setSingleEndTime('14:00');
  };

  const resetRecurringForm = () => {
    setEditingGroupId(null);
    setRecStartDate(todayLocal);
    setRecUntilDate(addDaysLocal(todayLocal, 90));
    setRecWeekdays([0]);
    setRecInterval(1);
    setRecAllDay(true);
    setRecStartTime('08:00');
    setRecEndTime('14:00');
  };

  const handleStartEditSingle = (row: SupabaseAvailabilityRow) => {
    const formatted = formatAvailabilityRowRangeEs(row);
    setModeTab('single');
    setEditingAvailabilityId(row.id);
    setSingleStartDate(formatted.startDateLocal);
    setSingleEndDate(formatted.endDateDisplayLocal);
    setSingleAllDay(row.all_day);
    setSingleStartTime(formatted.startTimeLocal);
    setSingleEndTime(formatted.endTimeLocal);
  };

  const handleStartEditGroup = (group: SupabaseRecurringAvailabilityGroup) => {
    const firstOcc = group.nextOccurrence ?? group.occurrences[0];
    const startLocal = firstOcc ? utcIsoToLocalSantiago(firstOcc.starts_at).dateLocal : todayLocal;
    const weekdaySet = Array.from(
      new Set(group.occurrences.map((o) => utcIsoToLocalSantiago(o.starts_at).weekday))
    ).sort((a, b) => a - b);

    setModeTab('recurring');
    setEditingGroupId(group.groupId);
    setRecStartDate(startLocal);
    setRecUntilDate(group.recurrenceUntil ?? addDaysLocal(startLocal, 90));
    setRecWeekdays(weekdaySet.length > 0 ? weekdaySet : [0]);
    setRecInterval(1);
    setRecAllDay(group.allDay);
    setRecStartTime(group.startTimeLocal);
    setRecEndTime(group.endTimeLocal);
  };

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const bounds = singleAllDay
        ? buildFullDayUtcBoundsSantiago(singleStartDate, singleEndDate)
        : buildPartialDayUtcBoundsSantiago(
            singleStartDate,
            singleEndDate,
            singleStartTime,
            singleEndTime
          );

      await saveSingle({
        startsAtUtc: bounds.startsAtUtc,
        endsAtUtc: bounds.endsAtUtc,
        allDay: singleAllDay,
        availabilityId: editingAvailabilityId,
      });

      const wasEdit = Boolean(editingAvailabilityId);
      resetSingleForm();
      showToast({
        variant: 'success',
        title: wasEdit ? 'Ausencia actualizada' : 'Ausencia registrada',
        description:
          'Los líderes verán tu bloqueo horario al planificar (sin mostrar motivos privados).',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'No se pudo guardar la ausencia',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleSaveRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const result = await saveRecurring({
        startDateLocal: recStartDate,
        untilDateLocal: recUntilDate,
        weekdays: recWeekdays,
        interval: recInterval,
        allDay: recAllDay,
        startTimeLocal: recStartTime,
        endTimeLocal: recEndTime,
        groupId: editingGroupId,
      });

      const wasEdit = Boolean(editingGroupId);
      resetRecurringForm();
      showToast({
        variant: 'success',
        title: wasEdit
          ? 'Ausencia recurrente actualizada'
          : 'Ausencia recurrente registrada',
        description: `Se generaron ${result?.occurrences_created ?? 0} bloqueos futuros${
          result?.pattern ? ` (${result.pattern})` : ''
        }.`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'No se pudo guardar la recurrencia',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleConfirmCancelSingle = async () => {
    if (!cancelSingleTarget) return;
    try {
      await cancelSingle(cancelSingleTarget.id);
      if (editingAvailabilityId === cancelSingleTarget.id) {
        resetSingleForm();
      }
      setCancelSingleTarget(null);
      showToast({
        variant: 'info',
        title: 'Ausencia cancelada',
        description: 'La fecha volvió a quedar disponible para futuros turnos.',
      });
    } catch (err) {
      setCancelSingleTarget(null);
      showToast({
        variant: 'error',
        title: 'No se pudo cancelar la ausencia',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleConfirmCancelGroup = async () => {
    if (!cancelGroupTarget) return;
    try {
      await cancelRecurring(cancelGroupTarget.groupId);
      if (editingGroupId === cancelGroupTarget.groupId) {
        resetRecurringForm();
      }
      setCancelGroupTarget(null);
      showToast({
        variant: 'info',
        title: 'Recurrencia futura cancelada',
        description:
          'Se cancelaron las fechas futuras de este grupo recurrente manteniendo tu historial pasado.',
      });
    } catch (err) {
      setCancelGroupTarget(null);
      showToast({
        variant: 'error',
        title: 'No se pudo cancelar la recurrencia',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  return (
    <AppShell
      title="Mi disponibilidad y ausencias"
      subtitle="Registra fechas u horarios en los que no podrás servir. Si no registras bloqueos, figuras disponible."
      headerActions={
        <span
          className={`px-gutter-sm py-gutter-xs rounded-full font-label text-label-sm ${
            isPastAdvisoryDeadline
              ? 'bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container'
              : 'bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container'
          }`}
        >
          Fecha límite orientativa: día {deadlineDay} de cada mes
        </span>
      }
      maxWidthClass="max-w-5xl"
    >
      <div className="flex flex-col gap-gutter-lg">
        {/* Aviso orientativo de fecha límite (nunca bloquea envío) */}
        <div
          className={`rounded-xl border p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm ${
            isPastAdvisoryDeadline
              ? 'border-light-warning bg-light-warning-container/25 dark:bg-dark-warning-container/25'
              : 'border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated'
          }`}
        >
          <p className="text-body-md text-light-on-surface dark:text-dark-on-surface">
            {isPastAdvisoryDeadline ? (
              <>
                La referencia mensual de la iglesia es el <strong>día {deadlineDay}</strong>.
                Aunque esa fecha orientativa ya pasó este mes, puedes seguir registrando tus
                ausencias con normalidad.
              </>
            ) : (
              <>
                Recuerda registrar tus ausencias antes del <strong>día {deadlineDay}</strong> de
                cada mes para facilitar la planificación mensual de tus ministerios.
              </>
            )}
          </p>
        </div>

        {/* Alerta de conflicto con turnos ya publicados */}
        {conflictingShifts.length > 0 && (
          <div className="rounded-xl border border-light-error bg-light-error-container/30 dark:bg-dark-error-container/30 p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex items-start gap-gutter-sm">
              <AlertTriangle className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
              <div>
                <h2 className="font-title text-title-md text-light-on-error-container dark:text-dark-on-error-container">
                  Tienes {conflictingShifts.length} turno(s) asignado(s) que coincide(n) con tus
                  ausencias
                </h2>
                <p className="text-body-md text-light-on-error-container dark:text-dark-on-error-container">
                  Para cuidar la cobertura de la iglesia, tus turnos no se cancelan
                  automáticamente. Si el turno ya está confirmado, solicita un reemplazo.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-gutter-sm">
              {conflictingShifts.map((shift) => {
                const local = formatPersonalCalendarLocalTimes(shift);
                const actionTo =
                  shift.assignment_status === 'confirmed'
                    ? `/reemplazos?assignmentId=${shift.assignment_id}`
                    : '/mi-calendario';
                const actionLabel =
                  shift.assignment_status === 'confirmed'
                    ? 'Solicitar reemplazo'
                    : 'Responder turno';
                return (
                  <Link
                    key={shift.assignment_id}
                    to={actionTo}
                    className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded bg-light-surface dark:bg-dark-surface border border-light-error text-label-md font-label"
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    <span>
                      {actionLabel}: {formatDateShortEs(local.dateLocal)} ({shift.role_name})
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-start">
          {/* Panel de creación / edición */}
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <div className="grid grid-cols-2 gap-gutter-xs">
              <button
                type="button"
                onClick={() => {
                  setModeTab('single');
                  setEditingGroupId(null);
                }}
                className={`px-gutter-sm py-gutter-xs rounded-lg border font-label text-label-md ${
                  modeTab === 'single'
                    ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                    : 'border-light-outline dark:border-dark-outline'
                }`}
              >
                Fecha puntual o rango
              </button>
              <button
                type="button"
                onClick={() => {
                  setModeTab('recurring');
                  setEditingAvailabilityId(null);
                }}
                className={`px-gutter-sm py-gutter-xs rounded-lg border font-label text-label-md ${
                  modeTab === 'recurring'
                    ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                    : 'border-light-outline dark:border-dark-outline'
                }`}
              >
                Ausencia recurrente
              </button>
            </div>

            {modeTab === 'single' ? (
              <form onSubmit={handleSaveSingle} className="flex flex-col gap-gutter-md">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-title text-title-lg">
                    {editingAvailabilityId
                      ? 'Editar ausencia registrada'
                      : 'Registrar ausencia puntual o por rango'}
                  </h2>
                  {editingAvailabilityId && (
                    <button
                      type="button"
                      onClick={resetSingleForm}
                      className="font-label text-label-sm text-light-primary hover:underline"
                    >
                      Cancelar edición
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Desde</span>
                    <input
                      type="date"
                      required
                      value={singleStartDate}
                      onChange={(e) => {
                        const next = e.target.value;
                        setSingleStartDate(next);
                        if (singleEndDate < next) setSingleEndDate(next);
                      }}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Hasta</span>
                    <input
                      type="date"
                      required
                      min={singleStartDate}
                      value={singleEndDate}
                      onChange={(e) => setSingleEndDate(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                    />
                  </label>
                </div>

                <label className="inline-flex items-center gap-gutter-xs font-label text-label-md">
                  <input
                    type="checkbox"
                    checked={singleAllDay}
                    onChange={(e) => setSingleAllDay(e.target.checked)}
                    className="rounded text-light-primary"
                  />
                  <span>Día completo (00:00 – 23:59 hora de Chile)</span>
                </label>

                {!singleAllDay && (
                  <div className="grid grid-cols-2 gap-gutter-sm">
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md">Hora inicio</span>
                      <input
                        type="time"
                        required
                        value={singleStartTime}
                        onChange={(e) => setSingleStartTime(e.target.value)}
                        className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                      />
                    </label>
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md">Hora término</span>
                      <input
                        type="time"
                        required
                        value={singleEndTime}
                        onChange={(e) => setSingleEndTime(e.target.value)}
                        className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                      />
                    </label>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isMutating}
                  className="inline-flex items-center justify-center gap-1 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {isMutating
                      ? 'Guardando...'
                      : editingAvailabilityId
                      ? 'Guardar cambios'
                      : 'Guardar ausencia'}
                  </span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleSaveRecurring} className="flex flex-col gap-gutter-md">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-title text-title-lg">
                    {editingGroupId
                      ? 'Editar ausencia recurrente'
                      : 'Registrar ausencia recurrente'}
                  </h2>
                  {editingGroupId && (
                    <button
                      type="button"
                      onClick={resetRecurringForm}
                      className="font-label text-label-sm text-light-primary hover:underline"
                    >
                      Cancelar edición
                    </button>
                  )}
                </div>

                {editingGroupId && (
                  <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm">
                    Al actualizar una serie recurrente, los registros pasados se conservan y las
                    fechas futuras se recalculan con la nueva regla.
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Desde</span>
                    <input
                      type="date"
                      required
                      value={recStartDate}
                      onChange={(e) => setRecStartDate(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Hasta (máx. 2 años)</span>
                    <input
                      type="date"
                      required
                      min={recStartDate}
                      value={recUntilDate}
                      onChange={(e) => setRecUntilDate(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                    />
                  </label>
                </div>

                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Días de la semana</span>
                  <div className="flex flex-wrap gap-1">
                    {WEEKDAYS.map((w) => {
                      const selected = recWeekdays.includes(w.value);
                      return (
                        <button
                          key={w.value}
                          type="button"
                          onClick={() =>
                            setRecWeekdays((prev) =>
                              selected
                                ? prev.filter((x) => x !== w.value)
                                : [...prev, w.value].sort((a, b) => a - b)
                            )
                          }
                          className={`px-gutter-sm py-1 rounded border font-label text-label-sm ${
                            selected
                              ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                              : 'border-light-outline dark:border-dark-outline'
                          }`}
                        >
                          {w.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Repetir cada (semanas)</span>
                  <input
                    type="number"
                    min={1}
                    max={52}
                    required
                    value={recInterval}
                    onChange={(e) => setRecInterval(Math.max(1, Math.min(52, Number(e.target.value) || 1)))}
                    className="w-32 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                  />
                </label>

                <label className="inline-flex items-center gap-gutter-xs font-label text-label-md">
                  <input
                    type="checkbox"
                    checked={recAllDay}
                    onChange={(e) => setRecAllDay(e.target.checked)}
                    className="rounded text-light-primary"
                  />
                  <span>Día completo (00:00 – 23:59)</span>
                </label>

                {!recAllDay && (
                  <div className="grid grid-cols-2 gap-gutter-sm">
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md">Hora inicio</span>
                      <input
                        type="time"
                        required
                        value={recStartTime}
                        onChange={(e) => setRecStartTime(e.target.value)}
                        className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                      />
                    </label>
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md">Hora término</span>
                      <input
                        type="time"
                        required
                        value={recEndTime}
                        onChange={(e) => setRecEndTime(e.target.value)}
                        className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                      />
                    </label>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isMutating}
                  className="inline-flex items-center justify-center gap-1 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50"
                >
                  <Repeat className="w-4 h-4" />
                  <span>
                    {isMutating
                      ? 'Guardando...'
                      : editingGroupId
                      ? 'Actualizar recurrencia'
                      : 'Guardar ausencia recurrente'}
                  </span>
                </button>
              </form>
            )}
          </div>

          {/* Listado real de ausencias */}
          <div className="flex flex-col gap-gutter-lg">
            {isLoading ? (
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center">
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Cargando tus ausencias...
                </p>
              </div>
            ) : error ? (
              <div className="rounded-xl border border-light-error bg-light-error-container/30 p-gutter-md flex flex-col gap-2">
                <div className="flex items-start gap-2 text-light-on-error-container dark:text-dark-on-error-container">
                  <AlertCircle className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
                  <span>{interfaceMessage(error.message)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className="self-start inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reintentar</span>
                </button>
              </div>
            ) : grouped.individualRows.length === 0 && grouped.recurringGroups.length === 0 ? (
              <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg">
                <EmptyState
                  icon={<CalendarOff className="w-5 h-5" />}
                  title="Sin ausencias registradas"
                  description="No tienes bloqueos activos. Tus líderes te verán disponible para servir según tus funciones."
                />
              </section>
            ) : (
              <>
                {grouped.recurringGroups.length > 0 && (
                  <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
                    <h2 className="font-title text-title-lg">
                      Ausencias recurrentes ({grouped.recurringGroups.length})
                    </h2>
                    <div className="flex flex-col gap-gutter-sm">
                      {grouped.recurringGroups.map((group) => {
                        const isExpanded = Boolean(expandedGroups[group.groupId]);
                        return (
                          <article
                            key={group.groupId}
                            className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-md flex flex-col gap-gutter-sm"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="font-title text-title-md">
                                  {group.pattern ?? 'Regla recurrente'}
                                </p>
                                <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                                  {group.allDay
                                    ? 'Todo el día'
                                    : `${group.startTimeLocal} – ${group.endTimeLocal}`}{' '}
                                  · {group.futureOccurrencesCount} fecha(s) futura(s)
                                  {group.recurrenceUntil
                                    ? ` · hasta ${formatDateShortEs(group.recurrenceUntil)}`
                                    : ''}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedGroups((prev) => ({
                                    ...prev,
                                    [group.groupId]: !isExpanded,
                                  }))
                                }
                                className="inline-flex items-center gap-1 px-gutter-xs py-1 rounded border border-light-outline dark:border-dark-outline font-label text-label-sm"
                              >
                                <span>{isExpanded ? 'Ocultar fechas' : `Ver fechas (${group.occurrences.length})`}</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>

                            {!group.isFullyPast ? (
                              <div className="flex flex-wrap items-center gap-gutter-xs">
                                <button
                                  type="button"
                                  disabled={isMutating}
                                  onClick={() => handleStartEditGroup(group)}
                                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm hover:border-light-primary disabled:opacity-50"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Editar recurrencia</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isMutating}
                                  onClick={() => setCancelGroupTarget(group)}
                                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-error text-light-error font-label text-label-sm hover:bg-light-error-container/20 disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Cancelar recurrencia futura</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-label-sm text-light-on-surface-muted">
                                Recurrencia finalizada (solo lectura)
                              </span>
                            )}

                            {isExpanded && (
                              <div className="pt-gutter-xs border-t border-light-outline dark:border-dark-outline flex flex-col gap-1 max-h-56 overflow-y-auto">
                                {group.occurrences.map((occ) => {
                                  const past = isSupabaseAvailabilityPast(occ);
                                  const formatted = formatAvailabilityRowRangeEs(occ);
                                  return (
                                    <div
                                      key={occ.id}
                                      className="flex items-center justify-between gap-2 py-1 text-label-md"
                                    >
                                      <span className="tabular-nums">
                                        {formatDateShortEs(formatted.startDateLocal)} ·{' '}
                                        {occ.all_day
                                          ? 'Todo el día'
                                          : `${formatted.startTimeLocal}–${formatted.endTimeLocal}`}
                                      </span>
                                      {past ? (
                                        <span className="text-label-sm text-light-on-surface-muted">
                                          Pasada
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          disabled={isMutating}
                                          onClick={() => setCancelSingleTarget(occ)}
                                          className="text-label-sm font-label text-light-error hover:underline"
                                        >
                                          Cancelar solo esta fecha
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </section>
                )}

                {grouped.individualRows.length > 0 && (
                  <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
                    <h2 className="font-title text-title-lg">
                      Ausencias puntuales y por rango ({grouped.individualRows.length})
                    </h2>
                    <div className="divide-y divide-light-outline dark:divide-dark-outline">
                      {grouped.individualRows.map((row) => {
                        const past = isSupabaseAvailabilityPast(row);
                        const formatted = formatAvailabilityRowRangeEs(row);
                        const sameDay = formatted.startDateLocal === formatted.endDateDisplayLocal;
                        return (
                          <div
                            key={row.id}
                            className="py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm"
                          >
                            <div>
                              <p className="font-title text-title-md">
                                {sameDay
                                  ? formatDateShortEs(formatted.startDateLocal)
                                  : `${formatDateShortEs(formatted.startDateLocal)} al ${formatDateShortEs(formatted.endDateDisplayLocal)}`}
                              </p>
                              <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                                {row.all_day
                                  ? 'Todo el día'
                                  : `De ${formatted.startTimeLocal} a ${formatted.endTimeLocal}`}
                              </p>
                            </div>
                            {past ? (
                              <span className="text-label-sm text-light-on-surface-muted">
                                Finalizada (solo lectura)
                              </span>
                            ) : (
                              <div className="flex items-center gap-gutter-xs">
                                <button
                                  type="button"
                                  disabled={isMutating}
                                  onClick={() => handleStartEditSingle(row)}
                                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm hover:border-light-primary disabled:opacity-50"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Editar</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isMutating}
                                  onClick={() => setCancelSingleTarget(row)}
                                  aria-label="Cancelar ausencia"
                                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-error text-light-error font-label text-label-sm hover:bg-light-error-container/20 disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Cancelar</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Confirmación cancelar ausencia puntual */}
      <ConfirmDialog
        open={Boolean(cancelSingleTarget)}
        title="Cancelar ausencia registrada"
        description="Esta fecha dejará de bloquear tu disponibilidad y podrás volver a ser considerado en la planificación."
        confirmLabel="Sí, cancelar ausencia"
        destructive
        onCancel={() => setCancelSingleTarget(null)}
        onConfirm={() => void handleConfirmCancelSingle()}
      />

      {/* Confirmación cancelar recurrencia futura */}
      <ConfirmDialog
        open={Boolean(cancelGroupTarget)}
        title="Cancelar recurrencia futura"
        description="Se cancelarán únicamente las fechas futuras de este grupo recurrente. Tus ausencias pasadas no se alterarán."
        confirmLabel="Sí, cancelar futuras"
        destructive
        onCancel={() => setCancelGroupTarget(null)}
        onConfirm={() => void handleConfirmCancelGroup()}
      />
    </AppShell>
  );
};
