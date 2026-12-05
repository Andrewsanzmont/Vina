import React from 'react';
import { Link } from 'react-router-dom';
import { PublicSiteLayout } from './PublicSiteLayout';
import { VinaBrandMark } from '../../components/ui/VinaBrandMark';
import { getInstitutionalConfig } from '../../lib/institutionalConfig';

export const TermsOfServicePage: React.FC = () => {
  const info = getInstitutionalConfig();

  return (
    <PublicSiteLayout>
      <article className="max-w-3xl mx-auto rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-lg">
        <header className="flex flex-col gap-gutter-sm pb-gutter-lg border-b border-light-outline dark:border-dark-outline">
          <div className="flex items-center gap-gutter-sm">
            <VinaBrandMark size="md" />
            <div>
              <p className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                {info.appName} · {info.organizationName}
              </p>
              <h1 className="font-headline text-headline-lg sm:text-display-lg-mobile text-light-on-surface dark:text-dark-on-surface text-balance">
                Condiciones del Servicio
              </h1>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-gutter-sm gap-y-1 text-label-md font-label text-light-on-surface-muted dark:text-dark-on-surface-muted">
            <span>Última actualización: {info.lastUpdatedDate}</span>
            <span aria-hidden="true">·</span>
            <span>{info.platformStage}</span>
            <span aria-hidden="true">·</span>
            <span>{info.cityCountry}</span>
          </div>
          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted leading-relaxed">
            Estas condiciones regulan el acceso y uso de <strong>{info.appName}</strong> como
            herramienta interna de coordinación ministerial de <strong>{info.organizationName}</strong>.
          </p>
        </header>

        <div className="flex flex-col gap-gutter-lg text-body-md text-light-on-surface dark:text-dark-on-surface leading-relaxed">
          <section className="flex flex-col gap-gutter-xs">
            <h2 className="font-title text-title-lg">01. Descripción de {info.appName}</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <strong>{info.appName}</strong> es una plataforma web privada de uso comunitario y
              ministerial desarrollada para <strong>{info.organizationName}</strong> en{' '}
              {info.cityCountry}. Facilita la administración de ministerios, subáreas, equipos y
              funciones de servicio; la publicación del calendario de reuniones; la planificación de
              turnos; las confirmaciones de asistencia; el registro de indisponibilidades; y la
              gestión de reemplazos. La plataforma se encuentra actualmente en{' '}
              <strong>{info.platformStage.toLowerCase()}</strong>.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">
              02. Requisitos para utilizar la plataforma
            </h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              El uso interno de la plataforma está reservado exclusivamente a integrantes, servidores,
              líderes y administradores autorizados de {info.organizationName}. Para crear y utilizar
              una cuenta se requiere entregar un nombre real, disponer de un correo electrónico válido
              (verificado mediante registro tradicional o cuenta de Google) y utilizar la aplicación
              únicamente conforme a fines ministeriales de la iglesia.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">03. Validación administrativa de usuarios</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              El registro inicial de una cuenta —ya sea mediante correo y contraseña o a través de
              Google OAuth— no otorga acceso automático a la información interna de la iglesia. Toda
              cuenta nueva ingresa en estado <strong>pendiente de validación</strong> y requiere la
              aprobación expresa de un administrador general de {info.organizationName} antes de
              visualizar ministerios, calendario general, turnos o directorios internos.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">04. Responsabilidades de los integrantes</h2>
            <ul className="list-disc pl-gutter-lg flex flex-col gap-gutter-xs text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <li>Mantener verídica la información básica de su perfil y correo de acceso.</li>
              <li>
                Registrar oportunamente sus fechas o períodos de indisponibilidad en{' '}
                <em>Mi disponibilidad</em> para evitar asignaciones en días en que no podrá asistir.
              </li>
              <li>
                Confirmar o rechazar con responsabilidad las asignaciones publicadas desde{' '}
                <em>Mi calendario</em>.
              </li>
              <li>
                Solicitar reemplazo a través de la plataforma cuando ocurra un imprevisto posterior a
                una confirmación.
              </li>
              <li>
                Cuidar el acceso personal a su dispositivo y cerrar sesión en equipos compartidos.
              </li>
            </ul>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">05. Uso adecuado de la información</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Queda estrictamente prohibido recopilar, exportar, reproducir o utilizar los nombres,
              correos electrónicos, horarios de servicio o información ministerial de otros
              integrantes para propósitos comerciales, proselitismo ajeno a la iglesia, mensajería
              masiva no autorizada o divulgación pública sin consentimiento institucional.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">
              06. Gestión de asignaciones y confirmaciones
            </h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Las planificaciones en estado borrador son internas del liderazgo y no constituyen
              citaciones definitivas hasta su publicación. Una vez publicado un turno, el servidor
              puede confirmarlo o rechazarlo. Si la administración modifica de manera relevante el
              horario o condiciones de una reunión, la confirmación previa puede invalidarse
              automáticamente para requerir una nueva confirmación del servidor. Las advertencias de
              sobrecarga mostradas al planificar tienen carácter orientativo y no impiden
              asignaciones acordadas pastoralmente.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">07. Confidencialidad</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Los líderes, jefes de equipo y administradores que tengan acceso a solicitudes de
              reemplazo, motivos personales informados por servidores, historial de auditoría o
              estados de cuentas deben tratar dicha información con reserva pastoral y limitarse
              estrictamente al alcance de su ministerio o función administrativa.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">08. Suspensión y rechazo de cuentas</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              La administración general de {info.organizationName} podrá rechazar solicitudes de
              ingreso o suspender temporal o definitivamente una cuenta cuando el usuario deje de
              participar en la congregación o sus ministerios, cuando utilice indebidamente la
              información interna o ante incumplimiento de estas condiciones. La suspensión revoca de
              inmediato el acceso a todas las vistas internas protegidas.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">09. Disponibilidad del servicio</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Durante la actual <strong>{info.platformStage.toLowerCase()}</strong>, el servicio se
              ofrece según disponibilidad técnica operativa, pudiendo presentar interrupciones
              programadas, ajustes de arquitectura, migración de dominio hacia hosting en Chile o
              indisponibilidades temporales atribuibles a infraestructura de terceros (alojamiento
              estático, Supabase o Google OAuth). No se garantiza disponibilidad continua
              ininterrumpida ni acuerdos formales de nivel de servicio (SLA).
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">10. Modificaciones de las condiciones</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              {info.organizationName} podrá actualizar estas Condiciones del Servicio para reflejar
              mejoras de la plataforma, cambios operacionales o revisiones legales institucionales.
              Cada actualización mantendrá visible su fecha de vigencia en esta página pública.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">11. Procedimiento de contacto</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <strong>Responsable provisional:</strong> {info.privacyContactResponsible} ({info.cityCountry}).
            </p>
            {info.privacyContactEmail ? (
              <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
                <strong>Correo de contacto administrativo:</strong>{' '}
                <a
                  href={`mailto:${info.privacyContactEmail}`}
                  className="text-light-on-surface dark:text-dark-on-surface underline decoration-light-primary underline-offset-4"
                >
                  {info.privacyContactEmail}
                </a>
              </p>
            ) : (
              <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
                <strong>Canal oficial de contacto:</strong> configurable mediante{' '}
                <code>VITE_PRIVACY_CONTACT_EMAIL</code> y actualmente{' '}
                <strong>pendiente de aprobación institucional</strong>. Ante consultas sobre estas
                condiciones, validación de cuentas o suspensión, comunícate directamente con la
                administración general o liderazgo de {info.organizationName}.
              </p>
            )}
          </section>

          <section className="rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface-subtle dark:bg-dark-surface p-gutter-md flex flex-col gap-gutter-xs">
            <h2 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
              Revisión institucional pendiente antes de versión definitiva
            </h2>
            <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Este texto acompaña la etapa de pruebas y verificación de marca de {info.appName}. La
              aprobación formal del correo oficial de contacto, los responsables designados y la
              redacción definitiva corresponden a la dirección administrativa de{' '}
              {info.organizationName}.
            </p>
          </section>
        </div>

        <footer className="pt-gutter-md border-t border-light-outline dark:border-dark-outline flex flex-wrap items-center justify-between gap-gutter-sm text-label-lg font-label">
          <Link
            to="/privacidad"
            className="underline decoration-light-primary underline-offset-4 hover:text-light-primary"
          >
            Ver Política de Privacidad
          </Link>
          <Link
            to="/login"
            className="underline decoration-light-primary underline-offset-4 hover:text-light-primary"
          >
            Ir a Iniciar sesión
          </Link>
        </footer>
      </article>
    </PublicSiteLayout>
  );
};
