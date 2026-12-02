import React from 'react';
import { Inbox } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  action,
  icon,
}) => {
  return (
    <div className="rounded-xl border border-dashed border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl flex flex-col items-center text-center gap-gutter-sm">
      <div className="w-11 h-11 rounded-lg bg-light-surface-subtle dark:bg-dark-surface flex items-center justify-center text-light-on-surface-muted dark:text-dark-on-surface-muted">
        {icon ?? <Inbox className="w-5 h-5" />}
      </div>
      <h3 className="font-title text-title-lg">{title}</h3>
      <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted max-w-md">
        {description}
      </p>
      {action && <div className="pt-gutter-xs">{action}</div>}
    </div>
  );
};
