import { interfaceMessage } from '../lib/interfaceMessage';
import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import { createUuid } from '../lib/uuid';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: {
    (toast: Omit<ToastItem, 'id'>): void;
    (title: string, variant?: ToastVariant, description?: string): void;
  };
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (
      toastOrTitle: Omit<ToastItem, 'id'> | string,
      variant: ToastVariant = 'info',
      description?: string
    ) => {
      const id = createUuid();
      const normalized: Omit<ToastItem, 'id'> =
        typeof toastOrTitle === 'string'
          ? { title: toastOrTitle, variant, description }
          : toastOrTitle;
      setToasts((prev) => [...prev.slice(-3), { ...normalized, id }]);
      setTimeout(() => {
        dismiss(id);
      }, 4500);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-20 lg:bottom-6 right-4 z-50 flex flex-col gap-gutter-sm max-w-sm w-full pointer-events-none px-2 sm:px-0"
      >
        {toasts.map((t) => {
          const styles: Record<ToastVariant, string> = {
            success:
              'border-light-success bg-light-surface dark:bg-dark-surface-elevated text-light-on-surface dark:text-dark-on-surface',
            error:
              'border-light-error bg-light-surface dark:bg-dark-surface-elevated text-light-on-surface dark:text-dark-on-surface',
            warning:
              'border-light-warning bg-light-surface dark:bg-dark-surface-elevated text-light-on-surface dark:text-dark-on-surface',
            info: 'border-light-outline-strong bg-light-surface dark:bg-dark-surface-elevated text-light-on-surface dark:text-dark-on-surface',
          };
          const icons: Record<ToastVariant, React.ReactNode> = {
            success: <CheckCircle2 className="w-4 h-4 text-light-success dark:text-dark-success shrink-0 mt-0.5" />,
            error: <AlertCircle className="w-4 h-4 text-light-error dark:text-dark-error shrink-0 mt-0.5" />,
            warning: <AlertTriangle className="w-4 h-4 text-light-warning dark:text-dark-warning shrink-0 mt-0.5" />,
            info: <Info className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />,
          };
          return (
            <div
              key={t.id}
              role="status"
              className={`pointer-events-auto rounded-xl border p-gutter-md flex items-start gap-gutter-sm shadow-[0_4px_16px_rgba(32,32,32,0.08)] ${styles[t.variant]}`}
            >
              {icons[t.variant]}
              <div className="flex-1 min-w-0">
                <p className="font-title text-title-md">{interfaceMessage(t.title)}</p>
                {t.description && (
                  <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted mt-0.5">
                    {interfaceMessage(t.description)}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Cerrar notificación"
                className="p-gutter-xs rounded text-light-on-surface-muted hover:text-light-on-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast debe usarse dentro de ToastProvider');
  return ctx;
}
