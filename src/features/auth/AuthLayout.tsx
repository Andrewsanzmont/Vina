import React from 'react';
import { Link } from 'react-router-dom';
import { SunMoon } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { usePlatform } from '../../contexts/PlatformContext';
import { VinaBrandMark } from '../../components/ui/VinaBrandMark';

export const AuthLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { toggleTheme } = useTheme();
  const { env } = usePlatform();

  return (
    <div className="min-h-screen flex flex-col justify-between p-gutter-md sm:p-gutter-lg bg-light-surface-subtle text-light-on-surface dark:bg-dark-surface dark:text-dark-on-surface font-body antialiased">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-gutter-sm">
        <Link to="/" className="flex items-center gap-gutter-sm">
          <VinaBrandMark size="sm" />
          <div className="flex flex-col">
            <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
              Viña Connect
            </span>
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Iglesia Viña Los Ángeles
            </span>
          </div>
        </Link>
        <div className="flex items-center gap-gutter-sm">
          {env.shouldShowDemoIndicators && (
            <span className="px-gutter-sm py-0.5 rounded bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container font-label text-label-sm">
              Modo demostración
            </span>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Cambiar apariencia"
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated text-light-on-surface-muted dark:text-dark-on-surface-muted hover:text-light-on-surface dark:hover:text-dark-on-surface font-label text-label-md transition-colors"
          >
            <SunMoon className="w-4 h-4" />
            <span className="hidden sm:inline">Apariencia</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center py-gutter-xl">
        {children}
      </main>

      <footer className="max-w-5xl w-full mx-auto flex flex-wrap items-center justify-between gap-gutter-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
        <div className="flex flex-wrap items-center gap-x-gutter-sm gap-y-1 font-label text-label-md">
          <span>Viña Connect · Iglesia Viña Los Ángeles, Chile</span>
          <span aria-hidden="true">·</span>
          <Link
            to="/privacidad"
            className="underline decoration-light-outline-strong dark:decoration-dark-outline-strong underline-offset-4 hover:text-light-on-surface dark:hover:text-dark-on-surface"
          >
            Política de Privacidad
          </Link>
          <span aria-hidden="true">·</span>
          <Link
            to="/terminos"
            className="underline decoration-light-outline-strong dark:decoration-dark-outline-strong underline-offset-4 hover:text-light-on-surface dark:hover:text-dark-on-surface"
          >
            Condiciones del Servicio
          </Link>
        </div>
        <span className="font-label text-label-md tabular-nums">
          Zona horaria: America/Santiago (24 h)
        </span>
      </footer>
    </div>
  );
};
