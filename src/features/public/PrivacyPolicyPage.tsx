import React from 'react';
import { Link } from 'react-router-dom';
import { PublicSiteLayout } from './PublicSiteLayout';
import { VinaBrandMark } from '../../components/ui/VinaBrandMark';
import { getInstitutionalConfig } from '../../lib/institutionalConfig';

export const PrivacyPolicyPage: React.FC = () => {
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
                Política de Privacidad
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
            Este documento describe de forma transparente qué datos trata actualmente la plataforma{' '}
            <strong>{info.appName}</strong>, cómo se utilizan y qué aspectos administrativos se
            encuentran pendientes de aprobación institucional antes de su versión definitiva.
          </p>
        </header>

        <div className="flex flex-col gap-gutter-lg text-body-md text-light-on-surface dark:text-dark-on-surface leading-relaxed">
          <section className="flex flex-col gap-gutter-xs">
            <h2 className="font-title text-title-lg">
              01. Identificación de la plataforma y etapa actual
            </h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <strong>{info.appName}</strong> es la plataforma web interna de coordinación
              ministerial de <strong>{info.organizationName}</strong>, con sede en{' '}
              {info.cityCountry}. Actualmente la aplicación opera en{' '}
              <strong>{info.platformStage.toLowerCase()}</strong> bajo supervisión administrativa
              para validar flujos reales de organización interna antes de su apertura definitiva a
              toda la congregación. {info.institutionalDomainNote}
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">02. Finalidad de la plataforma</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              La plataforma tiene como única finalidad apoyar la coordinación pastoral y operativa de
              los ministerios, subáreas, equipos y reuniones de {info.organizationName}. Permite
              gestionar miembros habilitados por función, planificar y publicar turnos de servicio,
              confirmar asistencias, registrar fechas de indisponibilidad, coordinar reemplazos y
              entregar notificaciones internas relacionadas con el servicio.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">03. Información personal recopilada</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              De acuerdo con el funcionamiento real de la aplicación, se registran exclusivamente los
              siguientes datos:
            </p>
            <ul className="list-disc pl-gutter-lg flex flex-col gap-gutter-xs text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <li>
                <strong>Identificación y cuenta:</strong> nombre completo, correo electrónico, URL de
                avatar opcional, identificador interno de usuario, verificación de correo y estado
                de membresía organizacional (pendiente, activo, suspendido o rechazado).
              </li>
              <li>
                <strong>Preferencias personales:</strong> tema visual seleccionado (claro, oscuro o
                sistema) y preferencias de notificación (avisos internos, recordatorios y correos).
              </li>
              <li>
                <strong>Participación ministerial y operación:</strong> ministerios y equipos a los
                que perteneces, funciones habilitadas, permisos asignados (administrador general,
                líder de ministerio o jefe de equipo), asignaciones de turnos publicadas,
                confirmaciones o rechazos, notas de respuesta, bloqueos de indisponibilidad
                (puntuales o recurrentes), solicitudes de reemplazo, notificaciones internas y
                registros de auditoría administrativa (actor, acción y fecha).
              </li>
            </ul>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              {info.appName} no solicita datos bancarios, antecedentes de salud ni ubicación GPS en
              segundo plano.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">
              04. Uso de datos obtenidos mediante Google OAuth
            </h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Cuando decides ingresar mediante <strong>«Continuar con Google»</strong>, la
              autenticación se realiza a través de Supabase Auth solicitando únicamente los ámbitos
              básicos de identidad (<code>openid</code>, <code>email</code> y <code>profile</code>).
              A partir de Google se obtienen exclusivamente:
            </p>
            <ul className="list-disc pl-gutter-lg flex flex-col gap-gutter-xs text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <li>
                <strong>Nombre completo:</strong> para identificar al servidor en su perfil y en los
                equipos publicados donde participa.
              </li>
              <li>
                <strong>Correo electrónico verificado:</strong> para autenticar tu identidad,
                asociar tu cuenta existente si coincide el mismo correo verificado y enviar
                comunicaciones operativas cuando corresponda.
              </li>
              <li>
                <strong>Imagen de perfil:</strong> utilizada de forma opcional como foto visible en
                tu perfil y listados internos del equipo.
              </li>
            </ul>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              {info.appName} <strong>no</strong> lee ni accede a correos de Gmail, archivos de Google
              Drive, contactos personales ni eventos privados de Google Calendar (la exportación de un
              turno a Google Calendar abre manualmente un enlace generado por el propio usuario).
              Tampoco utiliza datos provenientes de Google para publicidad, perfilamiento comercial
              ni venta a terceros. Los permisos internos dentro de la plataforma nunca se toman de
              los metadatos de Google, sino exclusivamente de la validación administrativa en base
              de datos.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">
              05. Tratamiento de información sobre ministerios, turnos, disponibilidad y participación
            </h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              El acceso a los datos operativos está segmentado según el rol real aprobado para cada
              cuenta:
            </p>
            <ul className="list-disc pl-gutter-lg flex flex-col gap-gutter-xs text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <li>
                Los servidores activos consultan sus propios turnos, notificaciones e
                indisponibilidades, además de la conformación publicada de las reuniones en el
                calendario general. No ven borradores ni notas privadas de planificación.
              </li>
              <li>
                Las ausencias registradas en <em>Disponibilidad</em> son visibles para el servidor y
                para la validación de conflictos durante la planificación del liderazgo autorizado,
                sin exponer tus bloqueos privados a terceros no autorizados al sugerir reemplazos.
              </li>
              <li>
                Los líderes de ministerio y jefes de equipo solo administran asignaciones y
                reemplazos dentro de los ministerios o equipos asignados.
              </li>
              <li>
                Los administradores generales validan cuentas nuevas, gestionan permisos, configuran
                reglas operativas y revisan el historial administrativo de auditoría.
              </li>
            </ul>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">06. Finalidad del tratamiento de datos</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Los datos se tratan exclusivamente para: (a) verificar identidad y membresía dentro de{' '}
              {info.organizationName}; (b) coordinar asignaciones de servicio evitando cruces
              horarios, funciones incompatibles o sobrecarga; (c) emitir avisos internos y
              recordatorios sobre turnos publicados o reemplazos; y (d) mantener trazabilidad básica
              de cambios administrativos y de seguridad.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">
              07. Proveedores tecnológicos: Supabase, Resend y alojamiento web
            </h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Para su operación técnica, {info.appName} utiliza los siguientes servicios de
              infraestructura:
            </p>
            <ul className="list-disc pl-gutter-lg flex flex-col gap-gutter-xs text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <li>
                <strong>Supabase:</strong> gestiona la autenticación (correo/contraseña y Google
                OAuth), la base de datos PostgreSQL, las reglas de seguridad por fila (RLS), las
                funciones de negocio y las tareas programadas internas de recordatorios.
              </li>
              <li>
                <strong>Resend:</strong> el motor de envío de correos transaccionales mediante
                Edge Function se encuentra implementado en backend en{' '}
                <strong>modo desactivado / pruebas controladas</strong>, pendiente de verificación
                del dominio institucional y autorización expresa para envíos en producción. Cuando se
                habilite, procesará únicamente la dirección de correo y el contenido operativo del
                turno o recordatorio según las preferencias del usuario.
              </li>
              <li>
                <strong>Proveedor de alojamiento web (cPanelHost Chile):</strong> la interfaz web y
                los recursos PWA se alojan actualmente en <strong>cPanelHost Chile</strong> (
                <code>https://vinaconnect.cl</code>) mediante conexión cifrada HTTPS. Este
                alojamiento distribuye únicamente los archivos de la interfaz y no almacena la base
                de datos de usuarios, la cual opera en Supabase como infraestructura externa.
              </li>
            </ul>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">08. Medidas de protección de datos</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              La aplicación implementa medidas técnicas acordes a su arquitectura actual:
            </p>
            <ul className="list-disc pl-gutter-lg flex flex-col gap-gutter-xs text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <li>Comunicaciones cifradas mediante HTTPS/TLS en tránsito.</li>
              <li>
                Políticas de Row Level Security (RLS) y validación de permisos en base de datos
                (Supabase) para restringir lecturas y escrituras según rol y membresía activa.
              </li>
              <li>
                Exclusión total de claves privadas administrativas, secretos de cliente OAuth y
                credenciales de envío de correo del código ejecutado en el navegador.
              </li>
              <li>
                Validación administrativa obligatoria (estado inicial pendiente) antes de permitir
                acceso interno al directorio o calendarios.
              </li>
              <li>
                Configuración de caché PWA en modo <code>NetworkOnly</code> para endpoints de
                autenticación y datos de Supabase, y limpieza de consultas locales al cerrar sesión.
              </li>
            </ul>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              {info.organizationName} no declara certificaciones de seguridad externas propias no
              emitidas ni garantías absolutas frente a fallos ajenos de conectividad o proveedores.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">
              09. Acceso, rectificación y eliminación de información personal
            </h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Todo integrante con cuenta activa puede revisar y actualizar directamente en la sección{' '}
              <em>Mi perfil</em> su nombre completo, URL de avatar, apariencia y preferencias de
              notificación, así como registrar o cancelar sus períodos futuros de indisponibilidad en{' '}
              <em>Mi disponibilidad</em>.
            </p>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Actualmente la plataforma no dispone de un botón automático de autoeliminación total
              de cuenta desde la interfaz web. Para rectificar el correo electrónico principal,
              revocar membresía o solicitar eliminación de datos, la gestión se realiza mediante
              solicitud directa a la administración general conforme al procedimiento indicado en la
              sección 11.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">10. Retención de datos</h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Mientras {info.appName} se encuentra en {info.platformStage.toLowerCase()}, los datos
              de cuenta, historial de turnos, confirmaciones y auditoría se mantienen en la base de
              datos mientras la persona conserve vínculo activo o historial operativo con la
              organización, o hasta que la administración procese una solicitud expresa de baja o
              eliminación. Aún no existe un mecanismo automático de borrado periódico ni plazos fijos
              de retención aprobados formalmente por la dirección de la iglesia.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">
              11. Procedimiento para solicitar la eliminación de una cuenta
            </h2>
            <ol className="list-decimal pl-gutter-lg flex flex-col gap-gutter-xs text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <li>
                Envía una solicitud al canal de contacto indicado en la sección 12 indicando tu
                nombre completo y el correo electrónico registrado (incluido si accediste mediante
                Google OAuth).
              </li>
              <li>
                La administración general verificará tu identidad como titular de la cuenta antes de
                ejecutar cambios.
              </li>
              <li>
                Una vez confirmada la identidad, se deshabilitará el acceso en la organización y se
                gestionará en Supabase la eliminación o disociación de tu cuenta y datos personales
                asociados, informándote cuando el requerimiento haya sido completado (sujeto al
                resguardo administrativo mínimo que apruebe la institución).
              </li>
            </ol>
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">
              12. Contacto para consultas de privacidad
            </h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              <strong>Responsable provisional:</strong> {info.privacyContactResponsible} ({info.cityCountry}).
            </p>
            {info.privacyContactEmail ? (
              <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
                <strong>Correo electrónico de contacto:</strong>{' '}
                <a
                  href={`mailto:${info.privacyContactEmail}`}
                  className="text-light-on-surface dark:text-dark-on-surface underline decoration-light-primary underline-offset-4"
                >
                  {info.privacyContactEmail}
                </a>
              </p>
            ) : (
              <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
                <strong>Correo electrónico oficial:</strong> configurable vía variable de entorno (
                <code>VITE_PRIVACY_CONTACT_EMAIL</code>) y actualmente{' '}
                <strong>pendiente de aprobación institucional</strong>. Mientras se habilita la
                casilla oficial definitiva, las consultas deben dirigirse directamente a la
                administración general de {info.organizationName}.
              </p>
            )}
          </section>

          <section className="flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <h2 className="font-title text-title-lg">
              13. Normativa chilena y Políticas de Datos de Usuarios de Google
            </h2>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              El tratamiento de datos personales en {info.appName} se diseña en concordancia con la
              normativa aplicable en la República de Chile sobre protección de la vida privada y
              datos personales (Ley N.º 19.628 y adecuación progresiva hacia los principios de la
              Ley N.º 21.719 conforme a su calendario de entrada en vigor y revisión legal
              institucional).
            </p>
            <p className="text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Respecto de la información recibida desde Google OAuth, el uso y transferencia de datos
              por parte de {info.appName} se limita estrictamente a lo necesario para autenticar e
              identificar al integrante dentro de esta aplicación, en cumplimiento de la{' '}
              <strong>Política de Datos de Usuarios de los Servicios de API de Google</strong>{' '}
              (<em>Google API Services User Data Policy</em>), incluyendo los requisitos de uso
              limitado.
            </p>
          </section>

          <section className="rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface-subtle dark:bg-dark-surface p-gutter-md flex flex-col gap-gutter-xs">
            <h2 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
              Aspectos pendientes de aprobación institucional (versión previa a producción)
            </h2>
            <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Antes de publicar la versión definitiva de esta política para toda la iglesia, la
              dirección administrativa de {info.organizationName} debe confirmar formalmente los
              siguientes puntos:
            </p>
            <ul className="list-disc pl-gutter-lg flex flex-col gap-gutter-xs text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              {info.pendingApprovalItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        </div>

        <footer className="pt-gutter-md border-t border-light-outline dark:border-dark-outline flex flex-wrap items-center justify-between gap-gutter-sm text-label-lg font-label">
          <Link
            to="/terminos"
            className="underline decoration-light-primary underline-offset-4 hover:text-light-primary"
          >
            Ver Condiciones del Servicio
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
