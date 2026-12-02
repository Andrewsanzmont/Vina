import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, CheckSquare, Download, ExternalLink, Repeat, X } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { ConfirmationBadge } from '../../components/ui/StatusBadge';
import { EmptyState } from '../../components/ui/EmptyState';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import {
  confirmAssignmentsForUser,
  rejectAssignmentWithNotification,
} from '../../services/schedulingService';
import { formatDateLongEs } from '../../utils/datetime';
import {
  buildGoogleCalendarEventUrl,
  buildPersonalShiftsIcs,
  downloadTextFile,
} from '../../utils/exportUtils';
import type { Assignment, AssignmentConfirmationStatus } from '../../types/domain';
import { SupabasePersonalCalendarView } from './SupabasePersonalCalendarView';

export const PersonalCalendarPage: React.FC = () => {
  const { isSupabaseAuth, isSupabaseServices, currentUser } = usePlatform();
  if (isSupabaseServices) {
    if (!currentUser) return null;
    return <SupabasePersonalCalendarView />;
  }
  if (isSupabaseAuth) {
    if (!currentUser) return null;
    return (
      <AppShell
        title="Mi calendario y confirmación de turnos"
        subtitle="Turnos asignados y confirmación personal de servicio"
        maxWidthClass="max-w-5xl"
      >
        <ModuleNotEnabledNotice
          title="Mis turnos aún no están conectados a Supabase"
          description="El módulo de turnos y confirmaciones todavía no está conectado a Supabase en esta etapa. No tienes turnos registrados en el sistema real."
        />
      </AppShell>
    );
  }
  return <DemoPersonalCalendarPage />;
};

const DemoPersonalCalendarPage: React.FC = () => {
  const { db, currentUser, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const [statusFilter, setStatusFilter] = useState<'all' | AssignmentConfirmationStatus>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [rejectTarget, setRejectTarget] = useState<Assignment | null>(null);
  const [rejectNote, setRejectNote] = useState('');

  // Solo turnos publicados del usuario (todos los 5 estados posibles en historial/activos)
  const myPublishedAssignments = useMemo(() => {
    if (!db || !currentUser) return [];
    return db.assignments
      .filter((a) => a.profile_id === currentUser.id && !a.is_draft)
      .filter((a) => (statusFilter === 'all' ? true : a.confirmation_status === statusFilter))
      .sort((a, b) => a.starts_at_utc.localeCompare(b.starts_at_utc));
  }, [db, currentUser, statusFilter]);

  if (!db || !currentUser) return null;

  const pendingAssignments = myPublishedAssignments.filter(
    (a) => a.confirmation_status === 'pending'
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const confirmIds = async (ids: string[]) => {
    if (ids.length === 0) return;
    const expectedVersions: Record<string, number> = {};
    for (const a of myPublishedAssignments) {
      if (ids.includes(a.id)) expectedVersions[a.id] = a.version;
    }

    await updateDatabase((prev) => {
      const result = confirmAssignmentsForUser({
        profileId: currentUser.id,
        assignmentIds: ids,
        expectedVersions,
        assignments: prev.assignments,
      });
      showToast(
        `Confirmaste ${result.confirmedCount} turno(s) correctamente.`,
        'success'
      );
      return { ...prev, assignments: result.updatedAssignments };
    });
    setSelectedIds([]);
  };

  const handleRejectConfirm = async () => {
    if (!rejectTarget) return;
    await updateDatabase((prev) => {
      const leaders = Array.from(
        new Set(
          prev.permissionAssignments
            .filter(
              (p) =>
                (p.role === 'ministry_leader' && p.ministry_id === rejectTarget.ministry_id) ||
                p.role === 'general_admin' ||
                p.role === 'superadmin'
            )
            .map((p) => p.profile_id)
        )
      );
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
        leaderProfileIds: leaders,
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
    showToast('Turno rechazado y líder notificado.', 'info');
  };

  const handleExportIcsBatch = (targetAssignments: Assignment[]) => {
    const items = targetAssignments
      .map((assignment) => {
        const event = db.events.find((e) => e.id === assignment.event_id);
        if (!event) return null;
        return {
          assignment,
          event,
          ministry: db.ministries.find((m) => m.id === assignment.ministry_id),
          role: db.serviceRoles.find((r) => r.id === assignment.service_role_id),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (items.length === 0) {
      showToast('No hay turnos válidos para exportar.', 'warning');
      return;
    }

    const ics = buildPersonalShiftsIcs({ items });
    downloadTextFile('mis-turnos-vina-connect.ics', ics, 'text/calendar;charset=utf-8');
    showToast(`Exportados ${items.length} turno(s) en archivo .ICS.`, 'success');
  };

  const selectedPendingIds = selectedIds.filter((id) =>
    pendingAssignments.some((p) => p.id === id)
  );

  return (
    <AppShell
      title="Mi calendario y confirmación de turnos"
      subtitle="Confirma tus turnos publicados, exporta a tu calendario personal o solicita reemplazos"
      headerActions={
        <div className="flex flex-wrap items-center gap-gutter-sm">
          {pendingAssignments.length > 0 && (
            <button
              type="button"
              onClick={() => confirmIds(pendingAssignments.map((p) => p.id))}
              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
            >
              <CheckSquare className="w-4 h-4" />
              <span>Confirmar todos ({pendingAssignments.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              handleExportIcsBatch(
                selectedIds.length > 0
                  ? myPublishedAssignments.filter((a) => selectedIds.includes(a.id))
                  : myPublishedAssignments.filter(
                      (a) =>
                        a.confirmation_status !== 'cancelled' &&
                        a.confirmation_status !== 'rejected'
                    )
              )
            }
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md"
          >
            <Download className="w-4 h-4" />
            <span>{selectedIds.length > 0 ? `Exportar .ICS (${selectedIds.length})` : 'Exportar todos .ICS'}</span>
          </button>
        </div>
      }
      maxWidthClass="max-w-5xl"
    >
      <div className="flex flex-col gap-gutter-md">
        {/* Filtros de estado (todos los 5 estados) */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex flex-wrap gap-gutter-xs">
            {(
              [
                { key: 'all', label: 'Todos' },
                { key: 'pending', label: 'Pendiente' },
                { key: 'confirmed', label: 'Confirmado' },
                { key: 'replacement_requested', label: 'Reemplazo solicitado' },
                { key: 'rejected', label: 'Rechazado' },
                { key: 'cancelled', label: 'Cancelado' },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setStatusFilter(f.key)}
                className={`px-gutter-sm py-gutter-xs rounded-lg border font-label text-label-md ${
                  statusFilter === f.key
                    ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container'
                    : 'border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated text-light-on-surface-muted'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {selectedPendingIds.length > 0 && (
            <button
              type="button"
              onClick={() => confirmIds(selectedPendingIds)}
              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-secondary text-light-on-secondary font-label text-label-md"
            >
              <Check className="w-4 h-4" />
              <span>Confirmar seleccionados ({selectedPendingIds.length})</span>
            </button>
          )}
        </div>

        {myPublishedAssignments.length === 0 ? (
          <EmptyState
            title="Sin turnos en esta categoría"
            description="Tus turnos publicados aparecerán aquí tan pronto el líder de tu ministerio publique la planificación."
          />
        ) : (
          <div className="flex flex-col gap-gutter-md">
            {myPublishedAssignments.map((a) => {
              const ev = db.events.find((e) => e.id === a.event_id);
              const min = db.ministries.find((m) => m.id === a.ministry_id);
              const role = db.serviceRoles.find((r) => r.id === a.service_role_id);
              if (!ev) return null;

              const checked = selectedIds.includes(a.id);
              const needsReconfirm = a.version > 1 && a.confirmation_status === 'pending';

              return (
                <article
                  key={a.id}
                  className={`rounded-xl border bg-light-surface dark:bg-dark-surface-elevated p-gutter-md lg:p-gutter-lg flex flex-col gap-gutter-md ${
                    needsReconfirm
                      ? 'border-light-warning'
                      : 'border-light-outline dark:border-dark-outline'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
                    <div className="flex items-start gap-gutter-sm">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(a.id)}
                        aria-label={`Seleccionar turno ${ev.title}`}
                        className="mt-1 rounded text-light-primary"
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-gutter-xs mb-1">
                          <span className="font-label text-label-sm text-light-on-surface-muted">
                            {min?.name} · Versión {a.version}
                          </span>
                          {needsReconfirm && (
                            <span className="px-gutter-sm py-0.5 rounded-full bg-light-warning-container text-light-on-warning-container font-label text-label-sm">
                              Requiere reconfirmación
                            </span>
                          )}
                        </div>
                        <h2 className="font-title text-title-lg">
                          {formatDateLongEs(ev.date_local)} · {ev.title}
                        </h2>
                        <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                          Función: <strong className="text-light-on-surface dark:text-dark-on-surface">{role?.name}</strong> · Llegada {a.arrival_time_local} · Reunión {a.start_time_local}–{a.end_time_local} · {ev.location}
                        </p>
                      </div>
                    </div>
                    <ConfirmationBadge status={a.confirmation_status} />
                  </div>

                  {a.rejection_note && (
                    <p className="text-label-md text-light-on-surface-muted bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm rounded">
                      Motivo registrado: {a.rejection_note}
                    </p>
                  )}

                  {a.confirmation_status !== 'cancelled' && a.confirmation_status !== 'rejected' && (
                    <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline dark:border-dark-outline">
                      <div className="flex flex-wrap gap-gutter-sm">
                        {a.confirmation_status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => confirmIds([a.id])}
                              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
                            >
                              <Check className="w-4 h-4" />
                              <span>Confirmar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectTarget(a)}
                              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
                            >
                              <X className="w-4 h-4" />
                              <span>Rechazar</span>
                            </button>
                          </>
                        )}

                        {a.confirmation_status !== 'replacement_requested' && (
                          <Link
                            to={`/reemplazos?assignmentId=${a.id}`}
                            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
                          >
                            <Repeat className="w-4 h-4" />
                            <span>Solicitar reemplazo</span>
                          </Link>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-gutter-xs">
                        <a
                          href={buildGoogleCalendarEventUrl({
                            assignment: a,
                            event: ev,
                            ministry: min,
                            role,
                          })}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm"
                        >
                          <span>Google Calendar</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleExportIcsBatch([a])}
                          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>.ICS</span>
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal rechazo */}
      <ConfirmDialog
        open={Boolean(rejectTarget)}
        title="Confirmar rechazo de turno"
        description="Si rechazas este turno, tu cupo quedará disponible para que el líder asigne a otro servidor. Si lo prefieres, puedes cerrar y solicitar un reemplazo directo."
        confirmLabel="Rechazar turno"
        destructive
        onCancel={() => {
          setRejectTarget(null);
          setRejectNote('');
        }}
        onConfirm={handleRejectConfirm}
      />
    </AppShell>
  );
};
