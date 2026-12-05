import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, ShieldCheck, Users } from 'lucide-react';
import { PublicSiteLayout } from './PublicSiteLayout';
import { VinaBrandMark } from '../../components/ui/VinaBrandMark';
import { getInstitutionalConfig } from '../../lib/institutionalConfig';

export const PublicHomePage: React.FC = () => {
  const info = getInstitutionalConfig();

  return (
    <PublicSiteLayout>
      <div className="flex flex-col gap-section">
        <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-lg">
          <div className="flex flex-col gap-gutter-md max-w-3xl">
            <div className="flex items-center gap-gutter-md">
              <VinaBrandMark size="lg" />
              <div className="flex flex-col gap-0.5">
                <p className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  {info.organizationName} · {info.cityCountry}
                </p>
                <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  {info.appName}
                </h1>
              </div>
            </div>

            <p className="text-body-lg text-light-on-surface dark:text-dark-on-surface leading-relaxed max-w-2xl">
              Plataforma web interna para la coordinación ministerial de{' '}
              <strong>{info.organizationName}</strong>. Centraliza la organización de ministerios,
              equipos de servicio, calendario de reuniones, asignación manual de turnos,
              confirmaciones de asistencia, registro de disponibilidad y gestión de reemplazos.
            </p>

            <div className="flex flex-wrap items-center gap-x-gutter-sm gap-y-1 text-label-md font-label text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <span>{info.platformStage}</span>
              <span aria-hidden="true">·</span>
              <span>Acceso validado por administración</span>
              <span aria-hidden="true">·</span>
              <span>Horario Chile (America/Santiago)</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-gutter-sm pt-gutter-xs">
            <Link
              to="/login"
              className="min-h-[44px] inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-gutter-sm rounded bg-naranja-institucional text-white font-label text-label-lg hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <span>Iniciar sesión</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/register"
              className="min-h-[44px] inline-flex items-center justify-center px-gutter-lg py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle font-label text-label-lg transition-colors whitespace-nowrap"
            >
              Crear cuenta de servidor
            </Link>
          </div>

          <div className="pt-gutter-md border-t border-light-outline dark:border-dark-outline flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
            <span>
              Documentación pública disponible sin iniciar sesión:
            </span>
            <div className="flex flex-wrap items-center gap-gutter-md font-label text-label-lg">
              <Link
                to="/privacidad"
                className="text-light-on-surface dark:text-dark-on-surface underline decoration-light-primary underline-offset-4 hover:text-light-primary"
              >
                Política de Privacidad
              </Link>
              <Link
                to="/terminos"
                className="text-light-on-surface dark:text-dark-on-surface underline decoration-light-primary underline-offset-4 hover:text-light-primary"
              >
                Condiciones del Servicio
              </Link>
            </div>
          </div>
        </section>

        <section aria-labelledby="funciones-plataforma" className="flex flex-col gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <h2
              id="funciones-plataforma"
              className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface"
            >
              Finalidad de la plataforma
            </h2>
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted max-w-2xl">
              Diseñada exclusivamente para facilitar la organización práctica de quienes sirven en
              los distintos ministerios de la iglesia.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
            <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
              <div className="w-9 h-9 rounded-lg bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center">
                <Users className="w-5 h-5" />
              </div>
              <h3 className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Ministerios y equipos
              </h3>
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted leading-relaxed">
                Ordena ministerios, subáreas, equipos de trabajo y funciones habilitadas para cada
                integrante activo.
              </p>
            </article>

            <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
              <div className="w-9 h-9 rounded-lg bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center">
                <CalendarDays className="w-5 h-5" />
              </div>
              <h3 className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Reuniones, turnos y reemplazos
              </h3>
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted leading-relaxed">
                Permite planificar reuniones, confirmar turnos desde el celular, declarar fechas de
                indisponibilidad y gestionar reemplazos.
              </p>
            </article>

            <article className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
              <div className="w-9 h-9 rounded-lg bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Acceso validado y uso acotado
              </h3>
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted leading-relaxed">
                Cada registro ingresa en estado pendiente hasta ser validado por un administrador.
                Al iniciar sesión con Google solo se solicita nombre, correo e imagen de perfil para
                autenticar tu cuenta.
              </p>
            </article>
          </div>
        </section>
      </div>
    </PublicSiteLayout>
  );
};
