import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:border-light-primary transition-colors"
      >
        <Download className="w-4 h-4 text-light-primary shrink-0" />
        {!compact && <span>Instalar app</span>}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:border-light-primary transition-colors"
        >
          <Download className="w-4 h-4 text-light-primary shrink-0" />
          {!compact && <span>Instalar en iOS</span>}
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-center justify-center p-gutter-md">
            <div className="w-full max-w-sm rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between">
                <h3 className="font-headline text-headline-md">Instalar Viña Connect</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Cerrar"
                  className="p-gutter-xs rounded hover:bg-light-surface-subtle"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted space-y-2 list-decimal pl-5">
                <li>
                  Toca el botón <strong className="inline-flex items-center gap-1"><Share className="w-3.5 h-3.5" /> Compartir</strong> en la barra de Safari.
                </li>
                <li>
                  Desliza y selecciona <strong>Agregar a inicio</strong>.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
