import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SunMoon } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { usePlatform } from '../../contexts/PlatformContext';
import { VinaBrandMark } from '../../components/ui/VinaBrandMark';
import { getInstitutionalConfig } from '../../lib/institutionalConfig';

interface PublicSiteLayoutProps {
  children: React.ReactNode;
}

export const PublicSiteLayout: React.FC<PublicSiteLayoutProps> = ({ children }) => {
  const { toggleTheme } = useTheme();
  const { currentUser, membershipStatus } = usePlatform();
  const location = useLocation();
  const info = getInstitutionalConfig();

  const isAuthenticatedActive = Boolean(currentUser && membershipStatus === 'active');

  return (
    <div className="min-h-screen flex flex-col bg-light-surface-subtle text-light-on-surface dark:bg-dark-surface dark:text-dark-on-surface font-body antialiased">
      <header className="w-full border-b border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated">
        <div className="max-w-5xl mx-auto px-gutter-md sm:px-gutter-lg py-gutter-md flex items-center justify-between gap-gutter-md">
          <Link
            to="/"
            className="inline-flex items-center gap-gutter-sm whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary rounded"
          >
            <VinaBrandMark size="sm" />
            <span className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
              {info.appName}
            </span>
          </Link>

          <nav
            aria-label="Navegación pública"
            className="hidden md:flex items-center gap-gutter-lg text-label-lg font-label text-light-on-surface-muted dark:text-dark-on-surface-muted"
          >
            <Link
              to="/"
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-light-on-surface dark:hover:text-dark-on-surface ${
                location.pathname === '/'
                  ? 'text-light-on-surface dark:text-dark-on-surface underline decoration-light-primary underline-offset-4'
                  : ''
              }`}
            >
              Inicio
            </Link>
            <Link
              to="/privacidad"
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-light-on-surface dark:hover:text-dark-on-surface ${
                location.pathname === '/privacidad'
                  ? 'text-light-on-surface dark:text-dark-on-surface underline decoration-light-primary underline-offset-4'
                  : ''
              }`}
            >
              Política de Privacidad
            </Link>
            <Link
              to="/terminos"
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-light-on-surface dark:hover:text-dark-on-surface ${
                location.pathname === '/terminos'
                  ? 'text-light-on-surface dark:text-dark-on-surface underline decoration-light-primary underline-offset-4'
                  : ''
              }`}
            >
              Condiciones del Servicio
            </Link>
          </nav>

          <div className="flex items-center gap-gutter-sm shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Cambiar apariencia"
              className="min-h-[40px] inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline dark:border-dark-outline bg-light-surface-subtle dark:bg-dark-surface text-light-on-surface-muted dark:text-dark-on-surface-muted hover:text-light-on-surface dark:hover:text-dark-on-surface font-label text-label-md transition-colors whitespace-nowrap shrink-0"
            >
              <SunMoon className="w-4 h-4" />
              <span className="hidden sm:inline">Apariencia</span>
            </button>
            <Link
              to={isAuthenticatedActive ? '/inicio' : '/login'}
              className="min-h-[40px] inline-flex items-center justify-center px-gutter-md py-gutter-xs rounded bg-naranja-institucional text-white font-label text-label-lg hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              {isAuthenticatedActive ? 'Ir al panel' : 'Iniciar sesión'}
            </Link>
          </div>
        </div>

        <nav
          aria-label="Enlaces legales móviles"
          className="md:hidden border-t border-light-outline dark:border-dark-outline px-gutter-md py-gutter-xs flex flex-wrap items-center gap-gutter-md text-label-md font-label text-light-on-surface-muted dark:text-dark-on-surface-muted"
        >
          <Link
            to="/"
            className={
              location.pathname === '/'
                ? 'text-light-on-surface dark:text-dark-on-surface underline decoration-light-primary underline-offset-4'
                : 'hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }
          >
            Inicio
          </Link>
          <Link
            to="/privacidad"
            className={
              location.pathname === '/privacidad'
                ? 'text-light-on-surface dark:text-dark-on-surface underline decoration-light-primary underline-offset-4'
                : 'hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }
          >
            Política de Privacidad
          </Link>
          <Link
            to="/terminos"
            className={
              location.pathname === '/terminos'
                ? 'text-light-on-surface dark:text-dark-on-surface underline decoration-light-primary underline-offset-4'
                : 'hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }
          >
            Condiciones del Servicio
          </Link>
        </nav>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-gutter-md sm:px-gutter-lg py-gutter-xl">
        {children}
      </main>

      <footer className="w-full border-t border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated">
        <div className="max-w-5xl mx-auto px-gutter-md sm:px-gutter-lg py-gutter-lg flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md text-label-md font-label text-light-on-surface-muted dark:text-dark-on-surface-muted">
          <div className="flex flex-wrap items-center gap-x-gutter-sm gap-y-1">
            <span className="text-light-on-surface dark:text-dark-on-surface font-semibold">
              {info.appName}
            </span>
            <span aria-hidden="true">·</span>
            <span>{info.organizationName}</span>
            <span aria-hidden="true">·</span>
            <span>{info.cityCountry}</span>
          </div>
          <div className="flex flex-wrap items-center gap-gutter-md">
            <Link
              to="/privacidad"
              className="underline decoration-light-outline-strong dark:decoration-dark-outline-strong underline-offset-4 hover:text-light-on-surface dark:hover:text-dark-on-surface"
            >
              Política de Privacidad
            </Link>
            <Link
              to="/terminos"
              className="underline decoration-light-outline-strong dark:decoration-dark-outline-strong underline-offset-4 hover:text-light-on-surface dark:hover:text-dark-on-surface"
            >
              Condiciones del Servicio
            </Link>
            <Link
              to="/login"
              className="underline decoration-light-outline-strong dark:decoration-dark-outline-strong underline-offset-4 hover:text-light-on-surface dark:hover:text-dark-on-surface"
            >
              Iniciar sesión
            </Link>
            <Link
              to="/register"
              className="underline decoration-light-outline-strong dark:decoration-dark-outline-strong underline-offset-4 hover:text-light-on-surface dark:hover:text-dark-on-surface"
            >
              Crear cuenta
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
