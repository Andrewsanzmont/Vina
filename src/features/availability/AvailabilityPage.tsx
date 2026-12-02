import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarOff, Plus, Repeat, Trash2 } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { doesAvailabilityBlockInterval } from '../../services/conflictEngine';
import { formatDateShortEs, getTodayLocalSantiago } from '../../utils/datetime';
import { createUuid } from '../../lib/uuid';
import type { Availability, AvailabilityType } from '../../types/domain';
import { SupabaseAvailabilityView } from './SupabaseAvailabilityView';

const WEEKDAYS = [
  { value: 0, label: 'Dom' },
  { value: 1, label: 'Lun' },
  { value: 2, label: 'Mar' },
  { value: 3, label: 'Mié' },
  { value: 4, label: 'Jue' },
  { value: 5, label: 'Vie' },
  { value: 6, label: 'Sáb' },
];

export const AvailabilityPage: React.FC = () => {
  const { isSupabaseAuth, isSupabaseServices, currentUser } = usePlatform();
  if (isSupabaseServices) {
    if (!currentUser) return null;
    return <SupabaseAvailabilityView />;
  }
  if (isSupabaseAuth) {
    if (!currentUser) return null;
    return (
      <AppShell
        title="Mi disponibilidad"
        subtitle="Bloqueos de fechas y horarios en los que no puedes servir"
        maxWidthClass="max-w-5xl"
      >
        <ModuleNotEnabledNotice
          title="Disponibilidad aún no conectada a Supabase"
          description="El registro de bloqueos e indisponibilidades personales todavía no está conectado a Supabase en esta etapa. No se muestran registros ni alertas ficticias."
        />
      </AppShell>
    );
  }
  return <DemoAvailabilityPage />;
};

const DemoAvailabilityPage: React.FC = () => {
  const { db, currentUser, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const [type, setType] = useState<AvailabilityType>('single');
  const [singleDate, setSingleDate] = useState('2026-12-27');
  const [multipleDates, setMultipleDates] = useState<string[]>(['2026-12-20']);
  const [multiInput, setMultiInput] = useState('2026-12-27');
  const [startDate, setStartDate] = useState('2027-01-10');
  const [endDate, setEndDate] = useState('2027-01-24');
  const [weekdays, setWeekdays] = useState<number[]>([0]);
  const [isFullDay, setIsFullDay] = useState(true);
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('14:00');

  if (!db || !currentUser) return null;

  const deadlineDay = db.organization.settings.availability_deadline_day;
  const todayLocal = getTodayLocalSantiago();
  const currentDayOfMonth = Number(todayLocal.slice(8, 10));
  const isPastDeadline = currentDayOfMonth > deadlineDay;

  const myAvailabilities = db.availabilities.filter((a) => a.profile_id === currentUser.id);

  // Detectar si alguna indisponibilidad mía choca con turnos ya asignados (sin eliminar el turno)
  const conflictingShifts = db.assignments.filter((a) => {
    if (
      a.profile_id !== currentUser.id ||
      a.confirmation_status === 'cancelled' ||
      a.confirmation_status === 'rejected'
    ) {
      return false;
    }
    const ev = db.events.find((e) => e.id === a.event_id);
    if (!ev || ev.status === 'cancelled' || ev.date_local < todayLocal) return false;
    return myAvailabilities.some((av) =>
      doesAvailabilityBlockInterval(av, ev.date_local, a.arrival_at_utc, a.ends_at_utc)
    );
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFullDay && startTime >= endTime) {
      showToast('La hora de término debe ser posterior a la hora de inicio.', 'error');
      return;
    }

    const nowIso = new Date().toISOString();
    const newAvail: Availability = {
      id: createUuid(),
      profile_id: currentUser.id,
      type,
      dates_local:
        type === 'single'
          ? [singleDate]
          : type === 'multiple'
          ? multipleDates
          : [],
      start_date_local: type === 'range' || type === 'recurring' ? startDate : null,
      end_date_local: type === 'range' || type === 'recurring' ? endDate : null,
      weekdays: type === 'recurring' ? weekdays : null,
      is_full_day: isFullDay,
      start_time_local: isFullDay ? null : startTime,
      end_time_local: isFullDay ? null : endTime,
      submitted_after_deadline: isPastDeadline,
      created_at: nowIso,
      updated_at: nowIso,
    };

    // Verificar si la nueva indisponibilidad impacta un turno ya asignado para alertar al líder
    const impacted = db.assignments.filter((a) => {
      if (
        a.profile_id !== currentUser.id ||
        a.confirmation_status === 'cancelled' ||
        a.confirmation_status === 'rejected'
      ) {
        return false;
      }
      const ev = db.events.find((x) => x.id === a.event_id);
      if (!ev || ev.status === 'cancelled') return false;
      return doesAvailabilityBlockInterval(newAvail, ev.date_local, a.arrival_at_utc, a.ends_at_utc);
    });

    await updateDatabase((prev) => {
      const leaderNotifs = impacted.flatMap((a) => {
        const leaders = Array.from(
          new Set(
            prev.permissionAssignments
              .filter(
                (p) =>
                  (p.role === 'ministry_leader' && p.ministry_id === a.ministry_id) ||
                  p.role === 'general_admin'
              )
              .map((p) => p.profile_id)
          )
        );
        const ev = prev.events.find((e) => e.id === a.event_id);
        return leaders.map((leaderId) => ({
          id: createUuid(),
          organization_id: prev.organization.id,
          recipient_profile_id: leaderId,
          type: 'unavailability_conflict' as const,
          title: 'Conflicto por indisponibilidad posterior',
          body: `${currentUser.full_name} registró indisponibilidad para el ${ev ? formatDateShortEs(ev.date_local) : ''} afectando un turno asignado.`,
          link_path: `/planificacion/${a.event_id}`,
          read_at: null,
          email_queued: true,
          created_at: nowIso,
        }));
      });

      return {
        ...prev,
        availabilities: [newAvail, ...prev.availabilities],
        notifications: [...leaderNotifs, ...prev.notifications],
      };
    });

    if (impacted.length > 0) {
      showToast(
        'Indisponibilidad guardada. Se detectó conflicto con un turno existente y se notificó al líder (tu turno no se borra automáticamente).',
        'warning'
      );
    } else {
      showToast('Indisponibilidad registrada correctamente.', 'success');
    }
  };

  const handleDelete = async (id: string) => {
    await updateDatabase((prev) => ({
      ...prev,
      availabilities: prev.availabilities.filter((a) => a.id !== id),
    }));
    showToast('Indisponibilidad eliminada.', 'info');
  };

  const describeAvailability = (av: Availability): string => {
    if (av.type === 'single') {
      return `Día puntual: ${av.dates_local.map(formatDateShortEs).join(', ')}`;
    }
    if (av.type === 'multiple') {
      return `Múltiples fechas: ${av.dates_local.map(formatDateShortEs).join(', ')}`;
    }
    if (av.type === 'range') {
      return `Rango: ${av.start_date_local ?? ''} al ${av.end_date_local ?? ''}`;
    }
    const dayNames = (av.weekdays ?? [])
      .map((w) => WEEKDAYS.find((d) => d.value === w)?.label ?? '')
      .join(', ');
    return `Recurrente (${dayNames}) · ${av.start_date_local ?? ''} al ${av.end_date_local ?? 'indefinido'}`;
  };

  return (
    <AppShell
      title="Mi disponibilidad"
      subtitle="Registra fechas u horarios en los que NO puedes servir. Se aplica transversalmente a todos tus ministerios sin revelar motivos privados."
      headerActions={
        <span
          className={`px-gutter-sm py-gutter-xs rounded-full font-label text-label-sm ${
            isPastDeadline
              ? 'bg-light-warning-container text-light-on-warning-container'
              : 'bg-light-success-container text-light-on-success-container'
          }`}
        >
          Fecha límite mensual: día {deadlineDay}
        </span>
      }
      maxWidthClass="max-w-5xl"
    >
      <div className="flex flex-col gap-gutter-lg">
        {/* Alerta de conflicto con turno existente */}
        {conflictingShifts.length > 0 && (
          <div className="rounded-xl border border-light-error bg-light-error-container/30 dark:bg-dark-error-container/30 p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex items-start gap-gutter-sm">
              <AlertTriangle className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
              <div>
                <h2 className="font-title text-title-md text-light-on-error-container dark:text-dark-on-error-container">
                  Tienes {conflictingShifts.length} turno(s) ya asignado(s) que coincide(n) con tu indisponibilidad
                </h2>
                <p className="text-body-md text-light-on-error-container dark:text-dark-on-error-container">
                  Para resguardar la cobertura del servicio, el turno no se elimina automáticamente. Solicita un reemplazo para liberarlo.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-gutter-sm">
              {conflictingShifts.map((shift) => {
                const ev = db.events.find((e) => e.id === shift.event_id);
                const role = db.serviceRoles.find((r) => r.id === shift.service_role_id);
                return (
                  <Link
                    key={shift.id}
                    to={`/reemplazos?assignmentId=${shift.id}`}
                    className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded bg-light-surface dark:bg-dark-surface border border-light-error text-label-md font-label"
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    <span>
                      Solicitar reemplazo: {ev ? formatDateShortEs(ev.date_local) : ''} ({role?.name})
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-start">
          {/* Formulario de registro */}
          <form
            onSubmit={handleCreate}
            className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
          >
            <h2 className="font-title text-title-lg">Registrar nueva indisponibilidad</h2>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-xs">
              {(
                [
                  { key: 'single', label: 'Día puntual' },
                  { key: 'multiple', label: 'Varias fechas' },
                  { key: 'range', label: 'Rango' },
                  { key: 'recurring', label: 'Recurrente' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setType(opt.key)}
                  className={`px-gutter-sm py-gutter-xs rounded border font-label text-label-sm ${
                    type === opt.key
                      ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container'
                      : 'border-light-outline dark:border-dark-outline'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {type === 'single' && (
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Fecha</span>
                <input
                  type="date"
                  required
                  value={singleDate}
                  onChange={(e) => setSingleDate(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                />
              </label>
            )}

            {type === 'multiple' && (
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Fechas seleccionadas</span>
                <div className="flex flex-wrap gap-1">
                  {multipleDates.map((d) => (
                    <span key={d} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-light-primary-container text-light-on-primary-container text-label-sm tabular-nums">
                      {d}
                      <button
                        type="button"
                        onClick={() => setMultipleDates((prev) => prev.filter((x) => x !== d))}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-gutter-xs">
                  <input
                    type="date"
                    value={multiInput}
                    onChange={(e) => setMultiInput(e.target.value)}
                    className="flex-1 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (multiInput && !multipleDates.includes(multiInput)) {
                        setMultipleDates((prev) => [...prev, multiInput].sort());
                      }
                    }}
                    className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong font-label text-label-sm"
                  >
                    + Agregar
                  </button>
                </div>
              </div>
            )}

            {(type === 'range' || type === 'recurring') && (
              <div className="grid grid-cols-2 gap-gutter-sm">
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Desde</span>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Hasta</span>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                  />
                </label>
              </div>
            )}

            {type === 'recurring' && (
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Días recurrentes</span>
                <div className="flex flex-wrap gap-1">
                  {WEEKDAYS.map((w) => {
                    const selected = weekdays.includes(w.value);
                    return (
                      <button
                        key={w.value}
                        type="button"
                        onClick={() =>
                          setWeekdays((prev) =>
                            selected ? prev.filter((x) => x !== w.value) : [...prev, w.value]
                          )
                        }
                        className={`px-gutter-sm py-1 rounded border font-label text-label-sm ${
                          selected
                            ? 'border-light-primary bg-light-primary-container text-light-on-primary-container'
                            : 'border-light-outline dark:border-dark-outline'
                        }`}
                      >
                        {w.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="inline-flex items-center gap-gutter-xs font-label text-label-md">
              <input
                type="checkbox"
                checked={isFullDay}
                onChange={(e) => setIsFullDay(e.target.checked)}
                className="rounded text-light-primary"
              />
              <span>Día completo (00:00 – 23:59)</span>
            </label>

            {!isFullDay && (
              <div className="grid grid-cols-2 gap-gutter-sm">
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Desde hora</span>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Hasta hora</span>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                  />
                </label>
              </div>
            )}

            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90"
            >
              <Plus className="w-4 h-4" />
              <span>Guardar indisponibilidad</span>
            </button>
          </form>

          {/* Listado registrado */}
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-title text-title-lg">Mis bloqueos registrados ({myAvailabilities.length})</h2>
            {myAvailabilities.length === 0 ? (
              <EmptyState
                icon={<CalendarOff className="w-5 h-5" />}
                title="Sin indisponibilidades registradas"
                description="Si no tienes bloqueos activos, los líderes te verán disponible para asignar turnos."
              />
            ) : (
              <div className="divide-y divide-light-outline dark:divide-dark-outline">
                {myAvailabilities.map((av) => (
                  <div key={av.id} className="py-gutter-sm flex items-start justify-between gap-gutter-sm">
                    <div>
                      <p className="font-title text-title-md">{describeAvailability(av)}</p>
                      <p className="text-label-md text-light-on-surface-muted tabular-nums">
                        {av.is_full_day
                          ? 'Todo el día'
                          : `De ${av.start_time_local} a ${av.end_time_local}`}
                        {av.submitted_after_deadline && ' · Fuera de plazo'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(av.id)}
                      aria-label="Eliminar indisponibilidad"
                      className="p-gutter-xs text-light-on-surface-muted hover:text-light-error"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
};
