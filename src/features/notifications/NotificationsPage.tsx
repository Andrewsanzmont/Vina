import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Clock, Mail } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { utcIsoToLocalSantiago } from '../../utils/datetime';
import { SupabaseNotificationsView } from './SupabaseNotificationsView';

export const NotificationsPage: React.FC = () => {
  const { isSupabaseAuth, isSupabaseNotifications, currentUser } = usePlatform();
  if (isSupabaseNotifications) {
    if (!currentUser) return null;
    return <SupabaseNotificationsView />;
  }
  if (isSupabaseAuth) {
    if (!currentUser) return null;
    return (
      <AppShell
        title="Centro de notificaciones"
        subtitle="0 sin leer · Avisos en aplicación y recordatorios"
        maxWidthClass="max-w-4xl"
      >
        <ModuleNotEnabledNotice
          title="Centro de notificaciones aún no conectado a Supabase"
          description="Las notificaciones en aplicación y recordatorios automáticos todavía no están conectados a Supabase en esta etapa. No tienes notificaciones reales registradas."
        />
      </AppShell>
    );
  }
  return <DemoNotificationsPage />;
};

const DemoNotificationsPage: React.FC = () => {
  const { db, currentUser, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'inbox' | 'reminders' | 'emails'>('inbox');
  const [filterUnread, setFilterUnread] = useState(false);

  if (!db || !currentUser) return null;

  const myNotifications = db.notifications
    .filter((n) => n.recipient_profile_id === currentUser.id)
    .filter((n) => (filterUnread ? !n.read_at : true))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const unreadCount = db.notifications.filter(
    (n) => n.recipient_profile_id === currentUser.id && !n.read_at
  ).length;

  const myReminders = db.scheduledReminders.filter(
    (r) => r.recipient_profile_id === currentUser.id
  );

  const myEmails = db.emailQueue.filter(
    (e) => e.to_email.toLowerCase() === currentUser.email.toLowerCase()
  );

  const handleMarkRead = async (id: string) => {
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === id && !n.read_at ? { ...n, read_at: nowIso } : n
      ),
    }));
  };

  const handleMarkAllRead = async () => {
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.recipient_profile_id === currentUser.id && !n.read_at
          ? { ...n, read_at: nowIso }
          : n
      ),
    }));
    showToast('Todas las notificaciones marcadas como leídas.', 'success');
  };

  return (
    <AppShell
      title="Centro de notificaciones"
      subtitle={`${unreadCount} sin leer · Notificaciones en app y cola de recordatorios 48h`}
      headerActions={
        unreadCount > 0 ? (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:bg-light-surface-subtle"
          >
            <CheckCheck className="w-4 h-4" />
            <span>Marcar todas como leídas</span>
          </button>
        ) : undefined
      }
      maxWidthClass="max-w-4xl"
    >
      <div className="flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="inline-flex rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface p-0.5">
            <button
              type="button"
              onClick={() => setTab('inbox')}
              className={`px-gutter-sm py-1 rounded font-label text-label-md ${
                tab === 'inbox' ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-muted'
              }`}
            >
              En aplicación ({myNotifications.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('reminders')}
              className={`px-gutter-sm py-1 rounded font-label text-label-md ${
                tab === 'reminders' ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-muted'
              }`}
            >
              Recordatorios 48h ({myReminders.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('emails')}
              className={`px-gutter-sm py-1 rounded font-label text-label-md ${
                tab === 'emails' ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-muted'
              }`}
            >
              Cola de correo ({myEmails.length})
            </button>
          </div>

          {tab === 'inbox' && (
            <label className="inline-flex items-center gap-1 font-label text-label-md">
              <input
                type="checkbox"
                checked={filterUnread}
                onChange={(e) => setFilterUnread(e.target.checked)}
                className="rounded text-light-primary"
              />
              <span>Solo sin leer</span>
            </label>
          )}
        </div>

        {tab === 'inbox' && (
          <>
            {myNotifications.length === 0 ? (
              <EmptyState
                icon={<Bell className="w-5 h-5" />}
                title="Bandeja al día"
                description="No tienes notificaciones en esta vista."
              />
            ) : (
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated divide-y divide-light-outline dark:divide-dark-outline">
                {myNotifications.map((n) => {
                  const local = utcIsoToLocalSantiago(n.created_at);
                  return (
                    <div
                      key={n.id}
                      className={`p-gutter-md flex flex-wrap items-start justify-between gap-gutter-sm ${
                        !n.read_at ? 'bg-light-primary-container/15 dark:bg-dark-primary-container/15' : ''
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          {!n.read_at && <span className="w-2 h-2 rounded-full bg-light-primary shrink-0" />}
                          <h2 className="font-title text-title-md">{n.title}</h2>
                        </div>
                        <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted mt-0.5">
                          {n.body}
                        </p>
                        <span className="text-label-sm text-light-on-surface-muted tabular-nums block mt-1">
                          {local.dateLocal} · {local.timeLocal}
                        </span>
                      </div>
                      <div className="flex items-center gap-gutter-xs shrink-0">
                        {n.link_path && (
                          <Link
                            to={n.link_path}
                            onClick={() => handleMarkRead(n.id)}
                            className="px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-sm"
                          >
                            Abrir
                          </Link>
                        )}
                        {!n.read_at && (
                          <button
                            type="button"
                            onClick={() => handleMarkRead(n.id)}
                            className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong font-label text-label-sm"
                          >
                            Marcar leída
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === 'reminders' && (
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-sm">
            <p className="text-body-md text-light-on-surface-muted">
              Recordatorios programados automáticamente 48 horas antes de la hora de llegada de cada turno publicado.
            </p>
            {myReminders.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted">No tienes recordatorios programados.</p>
            ) : (
              <div className="divide-y divide-light-outline dark:divide-dark-outline">
                {myReminders.map((r) => {
                  const local = utcIsoToLocalSantiago(r.scheduled_for_utc);
                  const ev = db.events.find((e) => e.id === r.event_id);
                  return (
                    <div key={r.id} className="py-gutter-sm flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-light-primary shrink-0" />
                        <div>
                          <p className="font-title text-title-md">{ev?.title ?? 'Servicio'}</p>
                          <p className="text-label-sm text-light-on-surface-muted tabular-nums">
                            Envío programado: {local.dateLocal} a las {local.timeLocal}
                          </p>
                        </div>
                      </div>
                      <span className="px-gutter-sm py-0.5 rounded-full bg-light-surface-subtle dark:bg-dark-surface text-label-sm">
                        {r.status === 'scheduled' ? 'Programado' : r.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'emails' && (
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-sm">
            <p className="text-body-md text-light-on-surface-muted">
              En modo demostración no se envían correos reales. Esta cola registra los correos preparados para el adaptador backend Resend.
            </p>
            {myEmails.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted">No hay correos en cola para tu dirección.</p>
            ) : (
              <div className="divide-y divide-light-outline dark:divide-dark-outline">
                {myEmails.map((em) => (
                  <div key={em.id} className="py-gutter-sm flex items-start gap-2">
                    <Mail className="w-4 h-4 text-light-primary shrink-0 mt-1" />
                    <div>
                      <p className="font-title text-title-md">{em.subject}</p>
                      <p className="text-body-md text-light-on-surface-muted">{em.summary}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
};
