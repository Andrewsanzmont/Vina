import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Repeat } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseEvents } from '../../hooks/useSupabaseEvents';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { createUuid } from '../../lib/uuid';
import { EVENT_TYPE_PRESETS } from '../../services/supabase/supabaseEventsService';
import { getTodayLocalSantiago, localSantiagoToUtcIso } from '../../utils/datetime';
import type { EventMinistry, EventRequirement, EventType } from '../../types/domain';

export const CreateEventPage: React.FC = () => {
  const { isSupabaseAuth, isSupabaseEvents, currentUser } = usePlatform();
  if (isSupabaseEvents) {
    if (!currentUser) return null;
    return <SupabaseCreateEventPage />;
  }
  if (isSupabaseAuth) {
    if (!currentUser) return null;
    return (
      <AppShell
        title="Crear evento"
        subtitle="Programación de reuniones y requerimientos de servicio"
        headerActions={
          <Link
            to="/eventos"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Eventos</span>
          </Link>
        }
        maxWidthClass="max-w-3xl"
      >
        <ModuleNotEnabledNotice
          title="Creación de eventos aún no conectada a Supabase"
          description="El módulo de eventos aún no está conectado a Supabase en esta etapa. No se permiten creaciones locales sobre datos ficticios en sesiones reales."
        />
      </AppShell>
    );
  }
  return <DemoCreateEventPage />;
};

const SupabaseCreateEventPage: React.FC = () => {
  const { currentUser } = usePlatform();
  const { createEvent, isMutating } = useSupabaseEvents();
  const { ministries, isLoading: ministriesLoading } = useSupabaseMinistries();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const activeMinistries = useMemo(
    () =>
      ministries
        .filter((m) => m.status === 'active')
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [ministries]
  );

  const [name, setName] = useState('');
  const [eventTypePreset, setEventTypePreset] = useState<string>('Reunión especial');
  const [customEventType, setCustomEventType] = useState('');
  const [location, setLocation] = useState('Auditorio Central · Los Ángeles');
  const [dateLocal, setDateLocal] = useState(() => getTodayLocalSantiago());
  const [startTimeLocal, setStartTimeLocal] = useState('19:30');
  const [endTimeLocal, setEndTimeLocal] = useState('21:30');
  const [arrivalTimeLocal, setArrivalTimeLocal] = useState('18:15');
  const [rehearsalStartTimeLocal, setRehearsalStartTimeLocal] = useState('');
  const [rehearsalEndTimeLocal, setRehearsalEndTimeLocal] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [selectedMinistryIds, setSelectedMinistryIds] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!currentUser) return null;

  const toggleMinistry = (ministryId: string) => {
    setSelectedMinistryIds((prev) =>
      prev.includes(ministryId)
        ? prev.filter((id) => id !== ministryId)
        : [...prev, ministryId]
    );
  };

  const resolvedEventType =
    eventTypePreset === '__custom__' ? customEventType.trim() : eventTypePreset;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || isMutating) return;
    setErrorMsg(null);

    if (!name.trim()) {
      setErrorMsg('Ingresa el nombre del evento.');
      return;
    }
    if (!dateLocal || !startTimeLocal || !endTimeLocal) {
      setErrorMsg('Completa fecha, hora de inicio y hora de término.');
      return;
    }
    if (startTimeLocal >= endTimeLocal) {
      setErrorMsg('La hora de término debe ser posterior a la hora de inicio.');
      return;
    }
    if (
      rehearsalStartTimeLocal &&
      rehearsalEndTimeLocal &&
      rehearsalStartTimeLocal >= rehearsalEndTimeLocal
    ) {
      setErrorMsg('La hora de término del ensayo debe ser posterior a su inicio.');
      return;
    }
    if (eventTypePreset === '__custom__' && !customEventType.trim()) {
      setErrorMsg('Escribe el tipo de evento personalizado o selecciona una opción.');
      return;
    }

    const startsAtIso = localSantiagoToUtcIso(dateLocal, startTimeLocal);
    const endsAtIso = localSantiagoToUtcIso(dateLocal, endTimeLocal);
    const arrivalAtIso = arrivalTimeLocal
      ? localSantiagoToUtcIso(dateLocal, arrivalTimeLocal)
      : null;
    const rehearsalStartsAtIso = rehearsalStartTimeLocal
      ? localSantiagoToUtcIso(dateLocal, rehearsalStartTimeLocal)
      : null;
    const rehearsalEndsAtIso = rehearsalEndTimeLocal
      ? localSantiagoToUtcIso(dateLocal, rehearsalEndTimeLocal)
      : null;

    setSubmitting(true);
    try {
      const createdId = await createEvent({
        organizationId: MAIN_ORGANIZATION_ID,
        name: name.trim(),
        startsAtIso,
        endsAtIso,
        eventType: resolvedEventType || null,
        description: description.trim() || null,
        location: location.trim() || null,
        instructions: instructions.trim() || null,
        arrivalAtIso,
        rehearsalStartsAtIso,
        rehearsalEndsAtIso,
        ministryIds: selectedMinistryIds,
      });

      showToast('Evento creado correctamente en Supabase.', 'success');
      if (createdId) {
        navigate(`/eventos/${createdId}`);
      } else {
        navigate('/eventos');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo crear el evento.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title="Crear evento"
      subtitle="Programación de reunión puntual en Iglesia Viña Los Ángeles (horario de Chile)"
      headerActions={
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <Link
            to="/eventos"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Eventos</span>
          </Link>
          <Link
            to="/eventos/recurrentes"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"
          >
            <Repeat className="w-4 h-4" />
            <span>Crear reuniones recurrentes</span>
          </Link>
        </div>
      }
      maxWidthClass="max-w-3xl"
    >
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
      >
        {errorMsg && (
          <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm flex items-start gap-2 text-body-md text-light-on-error-container dark:text-dark-on-error-container">
            <AlertCircle className="w-4 h-4 text-light-error shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
          <label className="sm:col-span-2 flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Nombre del evento *</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Noche de Adoración y Oración"
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
            />
          </label>

          <div className="flex flex-col gap-gutter-xs">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Tipo de evento</span>
              <select
                value={eventTypePreset}
                onChange={(e) => setEventTypePreset(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
              >
                {EVENT_TYPE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}
                  </option>
                ))}
                <option value="__custom__">Otro (escribir personalizado)</option>
              </select>
            </label>
            {eventTypePreset === '__custom__' && (
              <input
                type="text"
                value={customEventType}
                onChange={(e) => setCustomEventType(e.target.value)}
                placeholder="Ej. Retiro de líderes"
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              />
            )}
          </div>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Ubicación</span>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Ej. Auditorio Central · Los Ángeles"
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
            />
          </label>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Fecha (Chile) *</span>
            <input
              type="date"
              required
              value={dateLocal}
              onChange={(e) => setDateLocal(e.target.value)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
            />
          </label>

          <div className="grid grid-cols-2 gap-gutter-sm">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Hora inicio *</span>
              <input
                type="time"
                required
                value={startTimeLocal}
                onChange={(e) => setStartTimeLocal(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Hora término *</span>
              <input
                type="time"
                required
                value={endTimeLocal}
                onChange={(e) => setEndTimeLocal(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
              />
            </label>
          </div>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Horario de llegada general (opcional)</span>
            <input
              type="time"
              value={arrivalTimeLocal}
              onChange={(e) => setArrivalTimeLocal(e.target.value)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
            />
          </label>

          <div className="grid grid-cols-2 gap-gutter-sm">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Inicio ensayo (opc.)</span>
              <input
                type="time"
                value={rehearsalStartTimeLocal}
                onChange={(e) => setRehearsalStartTimeLocal(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Término ensayo (opc.)</span>
              <input
                type="time"
                value={rehearsalEndTimeLocal}
                onChange={(e) => setRehearsalEndTimeLocal(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
              />
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md">Ministerios participantes</span>
          {ministriesLoading ? (
            <p className="text-body-md text-light-on-surface-muted">
              Cargando ministerios reales desde Supabase...
            </p>
          ) : activeMinistries.length === 0 ? (
            <p className="text-body-md text-light-on-surface-muted">
              No hay ministerios activos todavía. Puedes crear el evento igual sin ministerios vinculados.
            </p>
          ) : (
            <div className="flex flex-wrap gap-gutter-sm">
              {activeMinistries.map((m) => {
                const checked = selectedMinistryIds.includes(m.id);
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
                      onChange={() => toggleMinistry(m.id)}
                      className="rounded text-light-primary"
                    />
                    <span className="font-label text-label-md">{m.name}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md">Descripción general (opcional)</span>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Temática o contexto de la reunión..."
            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
          />
        </label>

        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md">Instrucciones para los equipos (opcional)</span>
          <textarea
            rows={3}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Detalles de montaje, prueba de sonido o recepción..."
            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
          />
        </label>

        <div className="flex justify-end gap-gutter-sm pt-gutter-sm border-t border-light-outline dark:border-dark-outline">
          <Link
            to="/eventos"
            className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-lg"
          >
            Cancelar
          </Link>
          <button
            type="submit"
            disabled={submitting || isMutating}
            className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50"
          >
            {submitting || isMutating ? 'Creando evento...' : 'Crear evento'}
          </button>
        </div>
      </form>
    </AppShell>
  );
};

const DemoCreateEventPage: React.FC = () => {
  const { db, currentUser, updateDatabase } = usePlatform();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const activeMinistries = (db?.ministries ?? []).filter((m) => m.status === 'active');

  const [title, setTitle] = useState('');
  const [eventType, setEventType] = useState<EventType>('Reunión especial');
  const [location, setLocation] = useState('Auditorio Central · Los Ángeles');
  const [dateLocal, setDateLocal] = useState('2026-12-18');
  const [startTimeLocal, setStartTimeLocal] = useState('19:30');
  const [endTimeLocal, setEndTimeLocal] = useState('21:30');
  const [arrivalTimeLocal, setArrivalTimeLocal] = useState('18:15');
  const [rehearsalTimeLocal, setRehearsalTimeLocal] = useState('18:30');
  const [instructions, setInstructions] = useState('');
  const [selectedMinistryIds, setSelectedMinistryIds] = useState<string[]>(
    activeMinistries.map((m) => m.id)
  );
  const [roleCounts, setRoleCounts] = useState<Record<string, number>>({});

  if (!db || !currentUser) return null;

  const toggleMinistry = (ministryId: string) => {
    setSelectedMinistryIds((prev) =>
      prev.includes(ministryId)
        ? prev.filter((id) => id !== ministryId)
        : [...prev, ministryId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      showToast('Ingresa el nombre del evento.', 'error');
      return;
    }
    if (startTimeLocal >= endTimeLocal) {
      showToast('La hora de término debe ser posterior a la hora de inicio.', 'error');
      return;
    }

    const nowIso = new Date().toISOString();
    const eventId = createUuid();
    const startsAtUtc = localSantiagoToUtcIso(dateLocal, startTimeLocal);
    const endsAtUtc = localSantiagoToUtcIso(dateLocal, endTimeLocal);
    const arrivalAtUtc = localSantiagoToUtcIso(dateLocal, arrivalTimeLocal);
    const rehearsalAtUtc = rehearsalTimeLocal
      ? localSantiagoToUtcIso(dateLocal, rehearsalTimeLocal)
      : null;

    const newEventMinistries: EventMinistry[] = selectedMinistryIds.map((ministryId) => ({
      id: createUuid(),
      event_id: eventId,
      ministry_id: ministryId,
      arrival_time_local: arrivalTimeLocal,
      rehearsal_time_local: rehearsalTimeLocal || null,
      arrival_at_utc: arrivalAtUtc,
      rehearsal_at_utc: rehearsalAtUtc,
    }));

    const newRequirements: EventRequirement[] = [];
    for (const ministryId of selectedMinistryIds) {
      const mRoles = db.serviceRoles.filter((r) => r.ministry_id === ministryId);
      for (const role of mRoles) {
        const count = roleCounts[role.id] ?? 1;
        if (count > 0) {
          newRequirements.push({
            id: createUuid(),
            event_id: eventId,
            ministry_id: ministryId,
            service_role_id: role.id,
            required_count: count,
          });
        }
      }
    }

    await updateDatabase((prev) => ({
      ...prev,
      events: [
        ...prev.events,
        {
          id: eventId,
          organization_id: prev.organization.id,
          title: title.trim(),
          event_type: eventType,
          date_local: dateLocal,
          start_time_local: startTimeLocal,
          end_time_local: endTimeLocal,
          starts_at_utc: startsAtUtc,
          ends_at_utc: endsAtUtc,
          location: location.trim() || 'Auditorio Central',
          instructions: instructions.trim() || undefined,
          status: 'scheduled',
          created_by: currentUser.id,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      eventMinistries: [...prev.eventMinistries, ...newEventMinistries],
      eventRequirements: [...prev.eventRequirements, ...newRequirements],
      auditLogs: [
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          actor_profile_id: currentUser.id,
          action: 'CREATE_EVENT',
          entity_type: 'event',
          entity_id: eventId,
          summary: `Creó el evento "${title.trim()}" para el ${dateLocal} (${startTimeLocal}–${endTimeLocal}).`,
          created_at: nowIso,
        },
        ...prev.auditLogs,
      ],
    }));

    showToast('Evento creado correctamente.', 'success');
    navigate(`/eventos/${eventId}`);
  };

  return (
    <AppShell
      title="Crear evento"
      subtitle="Configura horarios, llegada, ensayo, ministerios y cupos por función"
      headerActions={
        <div className="flex items-center gap-gutter-sm">
          <Link
            to="/eventos"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Eventos</span>
          </Link>
          <Link
            to="/eventos/recurrentes"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle"
          >
            <Repeat className="w-4 h-4" />
            <span>Crear serie recurrente</span>
          </Link>
        </div>
      }
      maxWidthClass="max-w-3xl"
    >
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
          <label className="sm:col-span-2 flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Nombre del evento</span>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Noche de Adoración y Oración"
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
            />
          </label>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Tipo de evento</span>
            <select
              value={eventType}
              onChange={(e) => setEventType(e.target.value as EventType)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
            >
              <option value="Reunión dominical">Reunión dominical</option>
              <option value="Reunión especial">Reunión especial</option>
              <option value="Ensayo">Ensayo</option>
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
            <span className="font-label text-label-md">Fecha (Chile)</span>
            <input
              type="date"
              required
              value={dateLocal}
              onChange={(e) => setDateLocal(e.target.value)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
            />
          </label>

          <div className="grid grid-cols-2 gap-gutter-sm">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Hora inicio</span>
              <input
                type="time"
                required
                value={startTimeLocal}
                onChange={(e) => setStartTimeLocal(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Hora término</span>
              <input
                type="time"
                required
                value={endTimeLocal}
                onChange={(e) => setEndTimeLocal(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
              />
            </label>
          </div>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Horario de llegada</span>
            <input
              type="time"
              value={arrivalTimeLocal}
              onChange={(e) => setArrivalTimeLocal(e.target.value)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Horario de ensayo / preparación</span>
            <input
              type="time"
              value={rehearsalTimeLocal}
              onChange={(e) => setRehearsalTimeLocal(e.target.value)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md tabular-nums"
            />
          </label>
        </div>

        <div className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md">Ministerios participantes y cupos</span>
          {activeMinistries.length === 0 ? (
            <p className="text-body-md text-light-on-surface-muted">
              No hay ministerios activos todavía. Puedes crear el evento igual y asociar ministerios después.
            </p>
          ) : (
            <div className="flex flex-col gap-gutter-sm">
              <div className="flex flex-wrap gap-gutter-sm">
                {activeMinistries.map((m) => {
                  const checked = selectedMinistryIds.includes(m.id);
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
                        onChange={() => toggleMinistry(m.id)}
                        className="rounded text-light-primary"
                      />
                      <span className="font-label text-label-md">{m.name}</span>
                    </label>
                  );
                })}
              </div>

              {selectedMinistryIds.length > 0 && (
                <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-md flex flex-col gap-gutter-sm">
                  <span className="font-label text-label-sm text-light-on-surface-muted">
                    Cupos requeridos por función (múltiples servidores por función soportado)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs">
                    {selectedMinistryIds.flatMap((mid) => {
                      const min = activeMinistries.find((m) => m.id === mid);
                      const mRoles = db.serviceRoles.filter((r) => r.ministry_id === mid);
                      return mRoles.map((role) => (
                        <div key={role.id} className="flex items-center justify-between gap-2 text-body-md">
                          <span className="truncate">
                            {min?.name} · {role.name}
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={10}
                            value={roleCounts[role.id] ?? 1}
                            onChange={(e) =>
                              setRoleCounts((prev) => ({
                                ...prev,
                                [role.id]: Math.max(0, Number(e.target.value)),
                              }))
                            }
                            className="w-16 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-2 py-0.5 text-body-md tabular-nums"
                          />
                        </div>
                      ));
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md">Instrucciones para los equipos</span>
          <textarea
            rows={3}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Detalles de montaje, prueba de sonido o recepción..."
            className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
          />
        </label>

        <div className="flex justify-end gap-gutter-sm pt-gutter-sm border-t border-light-outline dark:border-dark-outline">
          <Link
            to="/eventos"
            className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-lg"
          >
            Cancelar
          </Link>
          <button
            type="submit"
            className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90"
          >
            Crear evento
          </button>
        </div>
      </form>
    </AppShell>
  );
};
