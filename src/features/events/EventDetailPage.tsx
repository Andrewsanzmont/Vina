import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, Edit3, Trash2 } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ConfirmationBadge, PlanningStatusBadge } from '../../components/ui/StatusBadge';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { canCreateEvent, getManageableMinistryIds } from '../../services/permissions';
import { applyEventUpdateWithScope, type SeriesEditScope } from '../../services/recurrenceService';
import { formatDateLongEs, getTodayLocalSantiago } from '../../utils/datetime';
import { createUuid } from '../../lib/uuid';

export const EventDetailPage: React.FC = () => {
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
