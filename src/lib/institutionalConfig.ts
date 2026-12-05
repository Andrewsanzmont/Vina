import { MAIN_ORGANIZATION_NAME } from './env';

export interface InstitutionalConfig {
  appName: string;
  organizationName: string;
  cityCountry: string;
  platformStage: string;
  privacyContactEmail: string | null;
  privacyContactResponsible: string;
  institutionalDomainNote: string;
  hostingSummary: string;
  lastUpdatedDate: string;
  pendingApprovalItems: readonly string[];
}

function readOptionalEnv(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    const raw = env?.[key];
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

export function getInstitutionalConfig(): InstitutionalConfig {
  const rawEmail = readOptionalEnv('VITE_PRIVACY_CONTACT_EMAIL');
  const rawResponsible = readOptionalEnv('VITE_PRIVACY_CONTACT_RESPONSIBLE');

  return {
    appName: 'Viña Connect',
    organizationName: MAIN_ORGANIZATION_NAME,
    cityCountry: 'Los Ángeles, Región del Biobío, Chile',
    platformStage: 'Etapa de pruebas controladas',
    privacyContactEmail: rawEmail.includes('@') ? rawEmail : null,
    privacyContactResponsible:
      rawResponsible || `Administración General · ${MAIN_ORGANIZATION_NAME}`,
    institutionalDomainNote:
      'Operando temporalmente en Render Static Site mientras se completa la configuración del dominio institucional definitivo en Chile.',
    hostingSummary:
      'Render Static Site (distribución estática de interfaz web y shell PWA), Supabase (base de datos PostgreSQL, autenticación y almacenamiento de registros) y Resend (motor de correos transaccionales preparado en backend en modo de pruebas / desactivado por defecto).',
    lastUpdatedDate: '5 de diciembre de 2026',
    pendingApprovalItems: [
      'Correo electrónico institucional oficial dedicado para consultas de privacidad, rectificación y solicitudes de eliminación de cuentas.',
      'Designación formal de la persona encargada o comité responsable ante titulares de datos en Iglesia Viña Los Ángeles.',
      'Definición oficial de plazos máximos de retención y criterio de archivo histórico para ex-servidores o cuentas dadas de baja.',
      'Revisión final del texto legal por la dirección administrativa de la iglesia conforme a la Ley N.º 19.628 y la entrada en vigencia gradual de la Ley N.º 21.719 en Chile.',
      'Confirmación de la fecha de transición desde etapa de pruebas hacia operación regular y dominio web institucional definitivo en Chile.',
    ],
  };
}
