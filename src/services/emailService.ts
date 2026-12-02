import type { EmailQueueItem, ScheduledReminderJob } from '../types/domain';

export interface EmailProviderAdapter {
  mode: 'demo' | 'resend_edge_function';
  queueGroupedNotificationEmail: (item: EmailQueueItem) => Promise<{ queued: boolean }>;
  scheduleReminderJob: (job: ScheduledReminderJob) => Promise<{ scheduled: boolean }>;
}

/**
 * Adaptador preparado para conectar Resend mediante Supabase Edge Functions / pg_cron.
 * En modo demostración nunca se envían correos reales ni se almacenan claves de Resend en el frontend.
 */
export const demoEmailAdapter: EmailProviderAdapter = {
  mode: 'demo',
  async queueGroupedNotificationEmail() {
    return { queued: true };
  },
  async scheduleReminderJob() {
    return { scheduled: true };
  },
};
