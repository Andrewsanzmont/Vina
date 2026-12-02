import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import {
  generateRecurringEventsBatch,
  previewRecurringOccurrences,
} from '../../services/recurrenceService';
import { formatDateShortEs } from '../../utils/datetime';
import { createUuid } from '../../lib/uuid';
import type { EventRequirement, EventType, RecurrenceFrequency } from '../../types/domain';

const WEEKDAY_LABELS = [
  { value: 0, label: 'Dom' },
  { value: 1, label: 'Lun' },
  { value: 2, label: 'Mar' },
  { value: 3, label: 'Mié' },
  { value: 4, label: 'Jue' },
  { value: 5, label: 'Vie' },
  { value: 6, label: 'Sáb' },
];

export const RecurringEventsPage: React.FC = () => {
  const { db, currentUser, updateDatabase } = usePlatform();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const activeMinistries = (db?.ministries ?? []).filter((m) => m.status === 'active');

  const [title, setTitle] = useState('Reunión dominical');
  const [eventType, setEventType] = useState<EventType>('Reunión dominical');
  const [location, setLocation] = useState('Auditorio Central · Los Ángeles');
  const [startDateLocal, setStartDateLocal] = useState('2027-01-03');
  const [endDateLocal, setEndDateLocal] = useState('2027-12-26');
  const [frequency, setFrequency] = useState<RecurrenceFrequency>('weekly');
  const [intervalDays, setIntervalDays] = useState(7);
  const [weekdays, setWeekdays] = useState<number[]>([0]);
  const [startTimesLocal, setStartTimesLocal] = useState<string[]>(['09:30', '12:30']);
  const [newTimeInput, setNewTimeInput] = useState('19:00');
  const [durationMinutes, setDurationMinutes] = useState(105);
  const [arrivalMinutesBefore, setArrivalMinutesBefore] = useState(75);
  const [exceptionInput, setExceptionInput] = useState('');
  const [exceptionDatesLocal, setExceptionDatesLocal] = useState<string[]>([]);
  const [participatingMinistryIds, setParticipatingMinistryIds] = useState<string[]>(
    activeMinistries.map((m) => m.id)
  );

  const previews = useMemo(() => {
    if (!db || !currentUser) return [];
    return previewRecurringOccurrences(
      {
        organizationId: db.organization.id,
        createdBy: currentUser.id,
        title,
        eventType,
        location,
        startDateLocal,
        endDateLocal,
        frequency,
        intervalDays,
        weekdays,
        startTimesLocal,
        durationMinutes,
        exceptionDatesLocal,
        participatingMinistryIds,
        defaultArrivalMinutesBefore: arrivalMinutesBefore,
      },
      db.events
    );
  }, [
    db,
    currentUser,
    title,
    eventType,
    location,
    startDateLocal,
    endDateLocal,
    frequency,
    intervalDays,
    weekdays,
    startTimesLocal,
    durationMinutes,
    exceptionDatesLocal,
    participatingMinistryIds,
    arrivalMinutesBefore,
  ]);

  if (!db || !currentUser) return null;

  const uniqueDatesCount = new Set(previews.map((p) => p.dateLocal)).size;
  const newCount = previews.filter((p) => !p.alreadyExists).length;
  const dupCount = previews.filter((p) => p.alreadyExists).length;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      showToast('Ingresa el nombre base de la serie.', 'error');
      return;
    }
    if (startTimesLocal.length === 0) {
      showToast('Agrega al menos un horario de inicio.', 'error');
      return;
    }
    if (newCount === 0) {
      showToast('Todas las ocurrencias ya existen o no hay fechas válidas en el rango.', 'warning');
      return;
    }

    const result = generateRecurringEventsBatch(
      {
        organizationId: db.organization.id,
        createdBy: currentUser.id,
        title: title.trim(),
        eventType,
        location: location.trim() || 'Auditorio Central',
        startDateLocal,
        endDateLocal,
        frequency,
        intervalDays,
        weekdays,
        startTimesLocal,
        durationMinutes,
        exceptionDatesLocal,
        participatingMinistryIds,
        defaultArrivalMinutesBefore: arrivalMinutesBefore,
      },
      db.events
    );

    const newRequirements: EventRequirement[] = [];
    for (const ev of result.events) {
      for (const ministryId of participatingMinistryIds) {
        const roles = db.serviceRoles.filter((r) => r.ministry_id === ministryId);
        for (const role of roles) {
          newRequirements.push({
            id: createUuid(),
            event_id: ev.id,
            ministry_id: ministryId,
            service_role_id: role.id,
            required_count: 1,
          });
        }
      }
    }

    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      eventSeries: [result.series, ...prev.eventSeries],
      events: [...prev.events, ...result.events],
      eventMinistries: [...prev.eventMinistries, ...result.eventMinistries],
      eventRequirements: [...prev.eventRequirements, ...newRequirements],
      auditLogs: [
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          actor_profile_id: currentUser.id,
          action: 'CREATE_RECURRING_SERIES',
          entity_type: 'event_series',
          entity_id: result.series.id,
          summary: `Generó masivamente ${result.events.length} reuniones (${result.skippedDuplicatesCount} duplicados omitidos) para "${title.trim()}".`,
          created_at: nowIso,
        },
        ...prev.auditLogs,
      ],
    }));

    showToast(
      `Se crearon ${result.events.length} reuniones${
        result.skippedDuplicatesCount > 0
          ? ` (${result.skippedDuplicatesCount} duplicados omitidos)`
          : ''
      }.`,
      'success'
    );
    navigate('/eventos');
  };

  return (
    <AppShell
      title="Creación masiva de eventos recurrentes"
      subtitle="Programa semanas, meses o todo el año en una sola operación con prevención de duplicados"
      headerActions={
        <Link
          to="/eventos"
          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a eventos</span>
        </Link>
      }
      maxWidthClass="max-w-5xl"
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start">
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-2 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
            <label className="sm:col-span-2 flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Nombre base de las reuniones</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
              />
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Tipo</span>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value as EventType)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
              >
                <option value="Reunión dominical">Reunión dominical</option>
                <option value="Ensayo">Ensayo</option>
                <option value="Reunión especial">Reunión especial</option>
                <option value="Conferencia">Conferencia</option>
              </select>
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Ubicación</span>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
              />
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Desde</span>
              <input
                type="date"
                value={startDateLocal}
                onChange={(e) => setStartDateLocal(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
              />
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Hasta</span>
              <input
                type="date"
                value={endDateLocal}
                onChange={(e) => setEndDateLocal(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
              />
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Frecuencia</span>
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as RecurrenceFrequency)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
              >
                <option value="weekly">Semanal</option>
                <option value="biweekly">Quincenal (cada 2 semanas)</option>
                <option value="monthly">Mensual</option>
                <option value="custom">Personalizada (cada N días)</option>
              </select>
            </label>

            {frequency === 'custom' ? (
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Cada cuántos días</span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={intervalDays}
                  onChange={(e) => setIntervalDays(Number(e.target.value))}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
                />
              </label>
            ) : (
              <div className="grid grid-cols-2 gap-gutter-sm">
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Duración (min)</span>
                  <input
                    type="number"
                    min={15}
                    max={480}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Llegada (min antes)</span>
                  <input
                    type="number"
                    min={0}
                    max={240}
                    value={arrivalMinutesBefore}
                    onChange={(e) => setArrivalMinutesBefore(Number(e.target.value))}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
                  />
                </label>
              </div>
            )}
          </div>

          {(frequency === 'weekly' || frequency === 'biweekly') && (
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Días de la semana</span>
              <div className="flex flex-wrap gap-gutter-xs">
                {WEEKDAY_LABELS.map((d) => {
                  const selected = weekdays.includes(d.value);
                  return (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() =>
                        setWeekdays((prev) =>
                          selected ? prev.filter((v) => v !== d.value) : [...prev, d.value]
                        )
                      }
                      className={`px-gutter-sm py-gutter-xs rounded border font-label text-label-md ${
                        selected
                          ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container'
                          : 'border-light-outline dark:border-dark-outline'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Múltiples horarios por día */}
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Horarios por fecha (ej. 09:30 y 12:30)</span>
            <div className="flex flex-wrap items-center gap-gutter-xs">
              {startTimesLocal.map((time) => (
                <span
                  key={time}
                  className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container font-label text-label-md tabular-nums"
                >
                  <span>{time}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setStartTimesLocal((prev) => prev.filter((t) => t !== time))
                    }
                    aria-label={`Quitar horario ${time}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
              <div className="inline-flex items-center gap-1">
                <input
                  type="time"
                  value={newTimeInput}
                  onChange={(e) => setNewTimeInput(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (newTimeInput && !startTimesLocal.includes(newTimeInput)) {
                      setStartTimesLocal((prev) => [...prev, newTimeInput].sort());
                    }
                  }}
                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar hora</span>
                </button>
              </div>
            </div>
          </div>

          {/* Fechas de excepción */}
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Excepciones (feriados o fechas sin reunión)</span>
            <div className="flex flex-wrap items-center gap-gutter-xs">
              {exceptionDatesLocal.map((d) => (
                <span
                  key={d}
                  className="inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface border border-light-outline text-label-sm tabular-nums"
                >
                  <span>{d}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setExceptionDatesLocal((prev) => prev.filter((x) => x !== d))
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
              <input
                type="date"
                value={exceptionInput}
                onChange={(e) => setExceptionInput(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md tabular-nums"
              />
              <button
                type="button"
                onClick={() => {
                  if (exceptionInput && !exceptionDatesLocal.includes(exceptionInput)) {
                    setExceptionDatesLocal((prev) => [...prev, exceptionInput]);
                    setExceptionInput('');
                  }
                }}
                className="px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm"
              >
                Excluir fecha
              </button>
            </div>
          </div>

          {/* Ministerios participantes */}
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Ministerios convocados</span>
            <div className="flex flex-wrap gap-gutter-sm">
              {activeMinistries.map((m) => {
                const checked = participatingMinistryIds.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border cursor-pointer ${
                      checked
                        ? 'border-light-primary bg-light-primary-container/30 dark:bg-dark-primary-container/30'
                        : 'border-light-outline dark:border-dark-outline'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setParticipatingMinistryIds((prev) =>
                          checked ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                        )
                      }
                      className="rounded text-light-primary"
                    />
                    <span className="font-label text-label-md">{m.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-gutter-sm border-t border-light-outline dark:border-dark-outline">
            <button
              type="submit"
              disabled={newCount === 0}
              className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-40"
            >
              <CalendarCheck className="w-4 h-4" />
              <span>Generar {newCount} reuniones</span>
            </button>
          </div>
        </form>

        {/* Vista previa en vivo */}
        <aside className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-lg">Vista previa en vivo</h2>
          <div className="rounded-lg bg-light-primary-container/50 dark:bg-dark-primary-container/40 p-gutter-md">
            <p className="font-headline text-headline-md tabular-nums">
              {uniqueDatesCount} fechas × {startTimesLocal.length} horario(s) = {previews.length}{' '}
              reuniones
            </p>
            <p className="text-label-md text-light-on-primary-container dark:text-dark-on-primary-container mt-1">
              {newCount} nuevas a crear · {dupCount} duplicadas omitidas
            </p>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-light-outline dark:divide-dark-outline text-body-md">
            {previews.slice(0, 40).map((occ) => (
              <div
                key={`${occ.dateLocal}-${occ.startTimeLocal}`}
                className="py-gutter-xs flex items-center justify-between gap-2 tabular-nums"
              >
                <span>
                  {formatDateShortEs(occ.dateLocal)} · {occ.startTimeLocal}–{occ.endTimeLocal}
                </span>
                {occ.alreadyExists ? (
                  <span className="text-label-sm text-light-warning">Ya existe</span>
                ) : (
                  <span className="text-label-sm text-light-success">Nueva</span>
                )}
              </div>
            ))}
            {previews.length > 40 && (
              <p className="py-gutter-xs text-label-sm text-light-on-surface-muted">
                ... y {previews.length - 40} reuniones más en el rango seleccionado.
              </p>
            )}
          </div>
        </aside>
      </div>
    </AppShell>
  );
};
