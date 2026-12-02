import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  destructive = false,
  isLoading = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-center justify-center p-gutter-md"
    >
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md shadow-[0_4px_16px_rgba(32,32,32,0.12)]">
        <div className="flex items-start justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            {destructive && (
              <span className="w-8 h-8 rounded-lg bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </span>
            )}
            <h2 id="confirm-dialog-title" className="font-headline text-headline-md">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cerrar"
            className="p-gutter-xs rounded text-light-on-surface-muted hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
          {description}
        </p>

        <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
          <button
            type="button"
            disabled={isLoading}
            onClick={onCancel}
            className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-lg hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={onConfirm}
            className={`px-gutter-md py-gutter-sm rounded font-label text-label-lg hover:opacity-90 disabled:opacity-50 ${
              destructive
                ? 'bg-light-error text-light-on-error dark:bg-dark-error dark:text-dark-on-error'
                : 'bg-light-primary text-light-on-primary'
            }`}
          >
            {isLoading ? 'Procesando...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
