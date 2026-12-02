import React from 'react';
import { Info } from 'lucide-react';

interface ModuleNotEnabledNoticeProps {
  title: string;
  description?: string;
  compact?: boolean;
}

export const ModuleNotEnabledNotice: React.FC<ModuleNotEnabledNoticeProps> = ({
  title,
  description = 'Esta sección aún no está conectada a Supabase. Por ahora no se muestran datos ficticios ni de demostración en sesiones reales.',
  compact = false,
}) => {
  return (
    <div
      role="note"
      className={`rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated flex items-start gap-gutter-sm ${
        compact ? 'p-gutter-md' : 'p-gutter-lg'
      }`}
    >
      <div className="w-8 h-8 rounded-lg bg-light-primary-container/60 dark:bg-dark-primary-container/60 text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center shrink-0">
        <Info className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
          {title}
        </p>
        <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted mt-0.5">
          {description}
        </p>
      </div>
    </div>
  );
};
