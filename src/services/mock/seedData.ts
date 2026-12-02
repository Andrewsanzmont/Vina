import type { AppDatabaseState, Profile, UUID } from '../../types/domain';
import { addMinutesLocal, localSantiagoToUtcIso } from '../../utils/datetime';

// UUIDs determinísticos para datos de demostración consistentes
export const DEMO_IDS = {
  ORG_VINA_LA: '00000000-0000-4000-8000-000000000001',

  // Perfiles de demostración principales (6 personas solicitadas en sección 7)
  USER_ADMIN: '10000000-0000-4000-8000-000000000001', // Andrés Sánchez (Admin general + Superadmin)
  USER_CAMILA: '10000000-0000-4000-8000-000000000002', // Camila Riquelme (Líder Adoración + Serv. Comunicaciones)
  USER_DIEGO: '10000000-0000-4000-8000-000000000003', // Diego Morales (Jefe de equipo Producción)
  USER_MATIAS: '10000000-0000-4000-8000-000000000004', // Matías Fuentes (Servidor Adoración + Producción)
  USER_CONSTANZA: '10000000-0000-4000-8000-000000000005', // Constanza Garrido (Pendiente de validación)
  USER_VALENTINA: '10000000-0000-4000-8000-000000000006', // Valentina Rojas (Líder Comunicaciones + Serv. Producción)

  // Servidores adicionales (>= 20 servidores totales)
  USER_TOMAS: '10000000-0000-4000-8000-000000000007',
  USER_FELIPE: '10000000-0000-4000-8000-000000000008',
  USER_JAVIERA: '10000000-0000-4000-8000-000000000009',
  USER_LUCAS: '10000000-0000-4000-8000-000000000010',
  USER_IGNACIO: '10000000-0000-4000-8000-000000000011',
  USER_PAULA: '10000000-0000-4000-8000-000000000012',
  USER_SEBASTIAN: '10000000-0000-4000-8000-000000000013',
  USER_FRANCISCA: '10000000-0000-4000-8000-000000000014',
  USER_BENJAMIN: '10000000-0000-4000-8000-000000000015',
  USER_SOFIA: '10000000-0000-4000-8000-000000000016',
  USER_NICOLAS: '10000000-0000-4000-8000-000000000017',
  USER_CATALINA: '10000000-0000-4000-8000-000000000018',
  USER_GABRIEL: '10000000-0000-4000-8000-000000000019',
  USER_FERNANDA: '10000000-0000-4000-8000-000000000020',
  USER_RODRIGO: '10000000-0000-4000-8000-000000000021',
  USER_ANTONIA: '10000000-0000-4000-8000-000000000022',
  USER_PENDIENTE_2: '10000000-0000-4000-8000-000000000023',
  USER_PENDIENTE_3: '10000000-0000-4000-8000-000000000024',
  USER_SUSPENDED: '10000000-0000-4000-8000-000000000025',

  // Ministerios
  MIN_ADORACION: '20000000-0000-4000-8000-000000000001',
  MIN_PRODUCCION: '20000000-0000-4000-8000-000000000002',
  MIN_BIENVENIDA: '20000000-0000-4000-8000-000000000003',
  MIN_COMUNICACIONES: '20000000-0000-4000-8000-000000000004',

  // Subáreas
  AREA_BANDA: '30000000-0000-4000-8000-000000000001',
  AREA_VOCES: '30000000-0000-4000-8000-000000000002',
  AREA_AUDIO: '30000000-0000-4000-8000-000000000003',
  AREA_VISUAL: '30000000-0000-4000-8000-000000000004',

  // Equipos
  TEAM_ADORACION_A: '31000000-0000-4000-8000-000000000001',
  TEAM_PROD_VIDEO: '31000000-0000-4000-8000-000000000002',

  // Funciones
  ROLE_DIR_MUSICAL: '40000000-0000-4000-8000-000000000001',
  ROLE_GUITARRA: '40000000-0000-4000-8000-000000000002',
  ROLE_BAJO: '40000000-0000-4000-8000-000000000003',
  ROLE_BATERIA: '40000000-0000-4000-8000-000000000004',
  ROLE_TECLADO: '40000000-0000-4000-8000-000000000005',
  ROLE_VOCES: '40000000-0000-4000-8000-000000000006',
  ROLE_AUDIO: '40000000-0000-4000-8000-000000000007',
  ROLE_DATA: '40000000-0000-4000-8000-000000000008',
  ROLE_ILUMINACION: '40000000-0000-4000-8000-000000000009',
  ROLE_CAMARAS: '40000000-0000-4000-8000-000000000010',
  ROLE_STREAMING: '40000000-0000-4000-8000-000000000011',
  ROLE_RECEPCION: '40000000-0000-4000-8000-000000000012',
  ROLE_ACOMODADOR: '40000000-0000-4000-8000-000000000013',
  ROLE_FOTOGRAFIA: '40000000-0000-4000-8000-000000000014',
  ROLE_REDES: '40000000-0000-4000-8000-000000000015',

  // Serie y eventos
  SERIES_DOMINICAL: '50000000-0000-4000-8000-000000000001',
  EV_DIC_03_ENSAYO: '51000000-0000-4000-8000-000000000001',
  EV_DIC_06_AM: '51000000-0000-4000-8000-000000000002',
  EV_DIC_06_PM: '51000000-0000-4000-8000-000000000003',
  EV_DIC_13_AM: '51000000-0000-4000-8000-000000000004',
  EV_DIC_13_PM: '51000000-0000-4000-8000-000000000005',
  EV_DIC_20_AM: '51000000-0000-4000-8000-000000000006',
  EV_DIC_20_PM: '51000000-0000-4000-8000-000000000007',
  EV_DIC_27_AM: '51000000-0000-4000-8000-000000000008',
  EV_DIC_27_PM: '51000000-0000-4000-8000-000000000009',
};

export interface DemoPersonaOption {
  profileId: UUID;
  badge: string;
  description: string;
}

export const DEMO_PERSONAS: DemoPersonaOption[] = [
  {
    profileId: DEMO_IDS.USER_ADMIN,
    badge: 'Administrador general',
    description: 'Control total de ministerios, usuarios, permisos y eventos.',
  },
  {
    profileId: DEMO_IDS.USER_CAMILA,
    badge: 'Líder de ministerio',
    description: 'Líder de Adoración y servidora en Comunicaciones.',
  },
  {
    profileId: DEMO_IDS.USER_DIEGO,
    badge: 'Jefe de equipo',
    description: 'Jefe de equipo Audiovisual en Producción (prepara borradores).',
  },
  {
    profileId: DEMO_IDS.USER_MATIAS,
    badge: 'Servidor',
    description: 'Guitarra en Adoración y Data en Producción.',
  },
  {
    profileId: DEMO_IDS.USER_CONSTANZA,
    badge: 'Pendiente de validación',
    description: 'Cuenta recién registrada esperando aprobación del administrador.',
  },
  {
    profileId: DEMO_IDS.USER_VALENTINA,
    badge: 'Líder y servidor multifuncional',
    description: 'Líder de Comunicaciones y servidora en Producción.',
  },
];

const NOW = '2026-12-01T14:00:00.000Z';

function makeProfile(
  id: UUID,
  full_name: string,
  email: string,
  account_status: Profile['account_status'] = 'active'
): Profile {
  return {
    id,
    full_name,
    email,
    account_status,
    theme_preference: 'light',
    notification_preferences: {
      in_app: true,
      email_summary: true,
      reminder_48h: true,
    },
    onboarding_completed: account_status === 'active',
    email_verified: true,
    created_at: NOW,
    updated_at: NOW,
  };
}

function makeEvent(
  id: UUID,
  title: string,
  event_type: AppDatabaseState['events'][number]['event_type'],
  date_local: string,
  start_time_local: string,
  durationMinutes: number,
  location: string,
  series_id?: UUID | null,
  status: 'scheduled' | 'cancelled' = 'scheduled',
  instructions?: string
): AppDatabaseState['events'][number] {
  const end = addMinutesLocal(date_local, start_time_local, durationMinutes);
  return {
    id,
    organization_id: DEMO_IDS.ORG_VINA_LA,
    series_id: series_id ?? null,
    title,
    event_type,
    date_local,
    start_time_local,
    end_time_local: end.timeLocal,
    starts_at_utc: localSantiagoToUtcIso(date_local, start_time_local),
    ends_at_utc: end.utcIso,
    location,
    description: 'Reunión general de Iglesia Viña Los Ángeles.',
    instructions: instructions ?? 'Llegada puntual según horario de cada ministerio.',
    status,
    created_by: DEMO_IDS.USER_ADMIN,
    created_at: NOW,
    updated_at: NOW,
  };
}

export function createDemoSeedState(): AppDatabaseState {
  const profiles: Profile[] = [
    makeProfile(DEMO_IDS.USER_ADMIN, 'Andrés Sánchez', 'andres.sanchez@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_CAMILA, 'Camila Riquelme', 'camila@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_DIEGO, 'Diego Morales', 'diego.morales@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_MATIAS, 'Matías Fuentes', 'matias.fuentes@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_CONSTANZA, 'Constanza Garrido', 'constanza.garrido@gmail.com', 'pending'),
    makeProfile(DEMO_IDS.USER_VALENTINA, 'Valentina Rojas', 'valentina.rojas@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_TOMAS, 'Tomás Vega', 'tomas.vega@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_FELIPE, 'Felipe Soto', 'felipe.soto@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_JAVIERA, 'Javiera Paz', 'javiera.paz@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_LUCAS, 'Lucas Paredes', 'lucas.paredes@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_IGNACIO, 'Ignacio Silva', 'ignacio.silva@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_PAULA, 'Paula Contreras', 'paula.contreras@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_SEBASTIAN, 'Sebastián Díaz', 'sebastian.diaz@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_FRANCISCA, 'Francisca Muñoz', 'francisca.munoz@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_BENJAMIN, 'Benjamín Castro', 'benjamin.castro@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_SOFIA, 'Sofía Herrera', 'sofia.herrera@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_NICOLAS, 'Nicolás Bravo', 'nicolas.bravo@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_CATALINA, 'Catalina Araya', 'catalina.araya@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_GABRIEL, 'Gabriel Lagos', 'gabriel.lagos@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_FERNANDA, 'Fernanda Tapia', 'fernanda.tapia@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_RODRIGO, 'Rodrigo Valdés', 'rodrigo.valdes@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_ANTONIA, 'Antonia Navarro', 'antonia.navarro@vinalosangeles.cl', 'active'),
    makeProfile(DEMO_IDS.USER_PENDIENTE_2, 'Joaquín Medina', 'joaquin.medina@gmail.com', 'pending'),
    makeProfile(DEMO_IDS.USER_PENDIENTE_3, 'Daniela Figueroa', 'daniela.figueroa@gmail.com', 'pending'),
    makeProfile(DEMO_IDS.USER_SUSPENDED, 'Esteban Pino', 'esteban.pino@gmail.com', 'suspended'),
  ];

  const organizationMemberships = profiles.map((p, idx) => ({
    id: `15000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
    organization_id: DEMO_IDS.ORG_VINA_LA,
    profile_id: p.id,
    status: p.account_status,
    validated_by: p.account_status === 'active' ? DEMO_IDS.USER_ADMIN : undefined,
    validated_at: p.account_status === 'active' ? NOW : undefined,
    created_at: NOW,
    updated_at: NOW,
  }));

  const ministries: AppDatabaseState['ministries'] = [
    {
      id: DEMO_IDS.MIN_ADORACION,
      organization_id: DEMO_IDS.ORG_VINA_LA,
      name: 'Adoración',
      description: 'Equipo musical y vocal encargado de dirigir la alabanza en reuniones.',
      icon: 'music',
      color: '#DC8541',
      status: 'active',
      created_at: NOW,
      updated_at: NOW,
    },
    {
      id: DEMO_IDS.MIN_PRODUCCION,
      organization_id: DEMO_IDS.ORG_VINA_LA,
      name: 'Producción',
      description: 'Sonido, proyección, iluminación DMX, cámaras y transmisión en vivo.',
      icon: 'sliders',
      color: '#202020',
      status: 'active',
      created_at: NOW,
      updated_at: NOW,
    },
    {
      id: DEMO_IDS.MIN_BIENVENIDA,
      organization_id: DEMO_IDS.ORG_VINA_LA,
      name: 'Bienvenida',
      description: 'Recepción en accesos, acomodación y orientación de visitantes.',
      icon: 'hand-heart',
      color: '#15803D',
      status: 'active',
      created_at: NOW,
      updated_at: NOW,
    },
    {
      id: DEMO_IDS.MIN_COMUNICACIONES,
      organization_id: DEMO_IDS.ORG_VINA_LA,
      name: 'Comunicaciones',
      description: 'Registro fotográfico, video resumen y redes sociales de la iglesia.',
      icon: 'camera',
      color: '#B45309',
      status: 'active',
      created_at: NOW,
      updated_at: NOW,
    },
  ];

  const ministryAreas: AppDatabaseState['ministryAreas'] = [
    { id: DEMO_IDS.AREA_BANDA, ministry_id: DEMO_IDS.MIN_ADORACION, parent_area_id: null, name: 'Banda', description: 'Instrumentistas de tarima', created_at: NOW },
    { id: DEMO_IDS.AREA_VOCES, ministry_id: DEMO_IDS.MIN_ADORACION, parent_area_id: null, name: 'Voces', description: 'Equipo vocal', created_at: NOW },
    { id: DEMO_IDS.AREA_AUDIO, ministry_id: DEMO_IDS.MIN_PRODUCCION, parent_area_id: null, name: 'Audio y consola', created_at: NOW },
    { id: DEMO_IDS.AREA_VISUAL, ministry_id: DEMO_IDS.MIN_PRODUCCION, parent_area_id: null, name: 'Transmisión y visuales', created_at: NOW },
  ];

  const teams: AppDatabaseState['teams'] = [
    {
      id: DEMO_IDS.TEAM_ADORACION_A,
      ministry_id: DEMO_IDS.MIN_ADORACION,
      area_id: DEMO_IDS.AREA_BANDA,
      name: 'Agrupación Base Domingo',
      description: 'Referencia de agrupación para reutilización manual.',
      leader_profile_id: DEMO_IDS.USER_CAMILA,
      created_at: NOW,
    },
    {
      id: DEMO_IDS.TEAM_PROD_VIDEO,
      ministry_id: DEMO_IDS.MIN_PRODUCCION,
      area_id: DEMO_IDS.AREA_VISUAL,
      name: 'Equipo Audiovisual',
      description: 'Cámaras, data y streaming.',
      leader_profile_id: DEMO_IDS.USER_DIEGO,
      created_at: NOW,
    },
  ];

  const serviceRoles: AppDatabaseState['serviceRoles'] = [
    { id: DEMO_IDS.ROLE_DIR_MUSICAL, ministry_id: DEMO_IDS.MIN_ADORACION, area_id: DEMO_IDS.AREA_BANDA, name: 'Director musical', default_arrival_minutes_before: 75, created_at: NOW },
    { id: DEMO_IDS.ROLE_GUITARRA, ministry_id: DEMO_IDS.MIN_ADORACION, area_id: DEMO_IDS.AREA_BANDA, name: 'Guitarra acústica', default_arrival_minutes_before: 75, created_at: NOW },
    { id: DEMO_IDS.ROLE_BAJO, ministry_id: DEMO_IDS.MIN_ADORACION, area_id: DEMO_IDS.AREA_BANDA, name: 'Bajo', default_arrival_minutes_before: 75, created_at: NOW },
    { id: DEMO_IDS.ROLE_BATERIA, ministry_id: DEMO_IDS.MIN_ADORACION, area_id: DEMO_IDS.AREA_BANDA, name: 'Batería', default_arrival_minutes_before: 75, created_at: NOW },
    { id: DEMO_IDS.ROLE_TECLADO, ministry_id: DEMO_IDS.MIN_ADORACION, area_id: DEMO_IDS.AREA_BANDA, name: 'Teclado', default_arrival_minutes_before: 75, created_at: NOW },
    { id: DEMO_IDS.ROLE_VOCES, ministry_id: DEMO_IDS.MIN_ADORACION, area_id: DEMO_IDS.AREA_VOCES, name: 'Voces', default_arrival_minutes_before: 75, created_at: NOW },

    { id: DEMO_IDS.ROLE_AUDIO, ministry_id: DEMO_IDS.MIN_PRODUCCION, area_id: DEMO_IDS.AREA_AUDIO, name: 'Audio', default_arrival_minutes_before: 75, created_at: NOW },
    { id: DEMO_IDS.ROLE_DATA, ministry_id: DEMO_IDS.MIN_PRODUCCION, area_id: DEMO_IDS.AREA_VISUAL, team_id: DEMO_IDS.TEAM_PROD_VIDEO, name: 'Data y proyección', default_arrival_minutes_before: 60, created_at: NOW },
    { id: DEMO_IDS.ROLE_ILUMINACION, ministry_id: DEMO_IDS.MIN_PRODUCCION, area_id: DEMO_IDS.AREA_VISUAL, name: 'Iluminación', default_arrival_minutes_before: 60, created_at: NOW },
    { id: DEMO_IDS.ROLE_CAMARAS, ministry_id: DEMO_IDS.MIN_PRODUCCION, area_id: DEMO_IDS.AREA_VISUAL, team_id: DEMO_IDS.TEAM_PROD_VIDEO, name: 'Control de cámaras', default_arrival_minutes_before: 60, created_at: NOW },
    { id: DEMO_IDS.ROLE_STREAMING, ministry_id: DEMO_IDS.MIN_PRODUCCION, area_id: DEMO_IDS.AREA_VISUAL, team_id: DEMO_IDS.TEAM_PROD_VIDEO, name: 'Streaming', default_arrival_minutes_before: 60, created_at: NOW },

    { id: DEMO_IDS.ROLE_RECEPCION, ministry_id: DEMO_IDS.MIN_BIENVENIDA, name: 'Recepción', default_arrival_minutes_before: 40, created_at: NOW },
    { id: DEMO_IDS.ROLE_ACOMODADOR, ministry_id: DEMO_IDS.MIN_BIENVENIDA, name: 'Acomodador', default_arrival_minutes_before: 40, created_at: NOW },

    { id: DEMO_IDS.ROLE_FOTOGRAFIA, ministry_id: DEMO_IDS.MIN_COMUNICACIONES, name: 'Fotografía', default_arrival_minutes_before: 30, created_at: NOW },
    { id: DEMO_IDS.ROLE_REDES, ministry_id: DEMO_IDS.MIN_COMUNICACIONES, name: 'Redes sociales', default_arrival_minutes_before: 30, created_at: NOW },
  ];

  // Membresías a ministerios
  const memberPairs: Array<[UUID, UUID]> = [
    // Adoración
    [DEMO_IDS.MIN_ADORACION, DEMO_IDS.USER_CAMILA],
    [DEMO_IDS.MIN_ADORACION, DEMO_IDS.USER_MATIAS],
    [DEMO_IDS.MIN_ADORACION, DEMO_IDS.USER_TOMAS],
    [DEMO_IDS.MIN_ADORACION, DEMO_IDS.USER_FELIPE],
    [DEMO_IDS.MIN_ADORACION, DEMO_IDS.USER_JAVIERA],
    [DEMO_IDS.MIN_ADORACION, DEMO_IDS.USER_LUCAS],
    [DEMO_IDS.MIN_ADORACION, DEMO_IDS.USER_IGNACIO],
    [DEMO_IDS.MIN_ADORACION, DEMO_IDS.USER_FRANCISCA],
    [DEMO_IDS.MIN_ADORACION, DEMO_IDS.USER_BENJAMIN],
    // Producción
    [DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.USER_DIEGO],
    [DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.USER_MATIAS],
    [DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.USER_VALENTINA],
    [DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.USER_SEBASTIAN],
    [DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.USER_NICOLAS],
    [DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.USER_GABRIEL],
    [DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.USER_RODRIGO],
    // Bienvenida
    [DEMO_IDS.MIN_BIENVENIDA, DEMO_IDS.USER_PAULA],
    [DEMO_IDS.MIN_BIENVENIDA, DEMO_IDS.USER_SOFIA],
    [DEMO_IDS.MIN_BIENVENIDA, DEMO_IDS.USER_CATALINA],
    [DEMO_IDS.MIN_BIENVENIDA, DEMO_IDS.USER_FERNANDA],
    [DEMO_IDS.MIN_BIENVENIDA, DEMO_IDS.USER_ANTONIA],
    // Comunicaciones
    [DEMO_IDS.MIN_COMUNICACIONES, DEMO_IDS.USER_VALENTINA],
    [DEMO_IDS.MIN_COMUNICACIONES, DEMO_IDS.USER_CAMILA],
    [DEMO_IDS.MIN_COMUNICACIONES, DEMO_IDS.USER_SOFIA],
    [DEMO_IDS.MIN_COMUNICACIONES, DEMO_IDS.USER_ANTONIA],
  ];

  const ministryMemberships = memberPairs.map(([ministry_id, profile_id], i) => ({
    id: `60000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    ministry_id,
    profile_id,
    status: 'active' as const,
    joined_at: NOW,
  }));

  const teamMemberships = [
    { id: '61000000-0000-4000-8000-000000000001', team_id: DEMO_IDS.TEAM_ADORACION_A, profile_id: DEMO_IDS.USER_CAMILA, joined_at: NOW },
    { id: '61000000-0000-4000-8000-000000000002', team_id: DEMO_IDS.TEAM_ADORACION_A, profile_id: DEMO_IDS.USER_MATIAS, joined_at: NOW },
    { id: '61000000-0000-4000-8000-000000000003', team_id: DEMO_IDS.TEAM_ADORACION_A, profile_id: DEMO_IDS.USER_FELIPE, joined_at: NOW },
    { id: '61000000-0000-4000-8000-000000000004', team_id: DEMO_IDS.TEAM_PROD_VIDEO, profile_id: DEMO_IDS.USER_DIEGO, joined_at: NOW },
    { id: '61000000-0000-4000-8000-000000000005', team_id: DEMO_IDS.TEAM_PROD_VIDEO, profile_id: DEMO_IDS.USER_VALENTINA, joined_at: NOW },
    { id: '61000000-0000-4000-8000-000000000006', team_id: DEMO_IDS.TEAM_PROD_VIDEO, profile_id: DEMO_IDS.USER_SEBASTIAN, joined_at: NOW },
  ];

  // Habilitación de funciones
  const rolePairs: Array<[UUID, UUID, UUID]> = [
    [DEMO_IDS.USER_CAMILA, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_DIR_MUSICAL],
    [DEMO_IDS.USER_CAMILA, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_TECLADO],
    [DEMO_IDS.USER_CAMILA, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_VOCES],
    [DEMO_IDS.USER_CAMILA, DEMO_IDS.MIN_COMUNICACIONES, DEMO_IDS.ROLE_FOTOGRAFIA],

    [DEMO_IDS.USER_MATIAS, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_GUITARRA],
    [DEMO_IDS.USER_MATIAS, DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_DATA],

    [DEMO_IDS.USER_TOMAS, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_GUITARRA],
    [DEMO_IDS.USER_IGNACIO, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_GUITARRA],
    [DEMO_IDS.USER_FELIPE, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_BATERIA],
    [DEMO_IDS.USER_LUCAS, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_DIR_MUSICAL],
    [DEMO_IDS.USER_LUCAS, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_TECLADO],
    [DEMO_IDS.USER_JAVIERA, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_VOCES],
    [DEMO_IDS.USER_FRANCISCA, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_VOCES],
    [DEMO_IDS.USER_BENJAMIN, DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_BAJO],

    [DEMO_IDS.USER_DIEGO, DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_AUDIO],
    [DEMO_IDS.USER_DIEGO, DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_CAMARAS],
    [DEMO_IDS.USER_VALENTINA, DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_DATA],
    [DEMO_IDS.USER_VALENTINA, DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_STREAMING],
    [DEMO_IDS.USER_VALENTINA, DEMO_IDS.MIN_COMUNICACIONES, DEMO_IDS.ROLE_FOTOGRAFIA],
    [DEMO_IDS.USER_VALENTINA, DEMO_IDS.MIN_COMUNICACIONES, DEMO_IDS.ROLE_REDES],
    [DEMO_IDS.USER_SEBASTIAN, DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_CAMARAS],
    [DEMO_IDS.USER_SEBASTIAN, DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_STREAMING],
    [DEMO_IDS.USER_NICOLAS, DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_AUDIO],
    [DEMO_IDS.USER_GABRIEL, DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_ILUMINACION],
    [DEMO_IDS.USER_RODRIGO, DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_DATA],

    [DEMO_IDS.USER_PAULA, DEMO_IDS.MIN_BIENVENIDA, DEMO_IDS.ROLE_RECEPCION],
    [DEMO_IDS.USER_SOFIA, DEMO_IDS.MIN_BIENVENIDA, DEMO_IDS.ROLE_RECEPCION],
    [DEMO_IDS.USER_SOFIA, DEMO_IDS.MIN_COMUNICACIONES, DEMO_IDS.ROLE_REDES],
    [DEMO_IDS.USER_CATALINA, DEMO_IDS.MIN_BIENVENIDA, DEMO_IDS.ROLE_ACOMODADOR],
    [DEMO_IDS.USER_FERNANDA, DEMO_IDS.MIN_BIENVENIDA, DEMO_IDS.ROLE_ACOMODADOR],
    [DEMO_IDS.USER_ANTONIA, DEMO_IDS.MIN_BIENVENIDA, DEMO_IDS.ROLE_RECEPCION],
    [DEMO_IDS.USER_ANTONIA, DEMO_IDS.MIN_COMUNICACIONES, DEMO_IDS.ROLE_FOTOGRAFIA],
  ];

  const userServiceRoles = rolePairs.map(([profile_id, ministry_id, service_role_id], i) => ({
    id: `62000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    profile_id,
    ministry_id,
    service_role_id,
    enabled: true,
    created_at: NOW,
  }));

  // Permisos acumulables por ámbito
  const permissionAssignments: AppDatabaseState['permissionAssignments'] = [
    { id: '63000000-0000-4000-8000-000000000001', organization_id: DEMO_IDS.ORG_VINA_LA, profile_id: DEMO_IDS.USER_ADMIN, role: 'superadmin', created_at: NOW },
    { id: '63000000-0000-4000-8000-000000000002', organization_id: DEMO_IDS.ORG_VINA_LA, profile_id: DEMO_IDS.USER_ADMIN, role: 'general_admin', created_at: NOW },
    { id: '63000000-0000-4000-8000-000000000003', organization_id: DEMO_IDS.ORG_VINA_LA, profile_id: DEMO_IDS.USER_CAMILA, role: 'ministry_leader', ministry_id: DEMO_IDS.MIN_ADORACION, created_at: NOW },
    { id: '63000000-0000-4000-8000-000000000004', organization_id: DEMO_IDS.ORG_VINA_LA, profile_id: DEMO_IDS.USER_CAMILA, role: 'server', ministry_id: DEMO_IDS.MIN_COMUNICACIONES, created_at: NOW },
    { id: '63000000-0000-4000-8000-000000000005', organization_id: DEMO_IDS.ORG_VINA_LA, profile_id: DEMO_IDS.USER_DIEGO, role: 'team_leader', ministry_id: DEMO_IDS.MIN_PRODUCCION, team_id: DEMO_IDS.TEAM_PROD_VIDEO, can_publish: false, created_at: NOW },
    { id: '63000000-0000-4000-8000-000000000006', organization_id: DEMO_IDS.ORG_VINA_LA, profile_id: DEMO_IDS.USER_MATIAS, role: 'server', ministry_id: DEMO_IDS.MIN_ADORACION, created_at: NOW },
    { id: '63000000-0000-4000-8000-000000000007', organization_id: DEMO_IDS.ORG_VINA_LA, profile_id: DEMO_IDS.USER_VALENTINA, role: 'ministry_leader', ministry_id: DEMO_IDS.MIN_COMUNICACIONES, created_at: NOW },
    { id: '63000000-0000-4000-8000-000000000008', organization_id: DEMO_IDS.ORG_VINA_LA, profile_id: DEMO_IDS.USER_VALENTINA, role: 'server', ministry_id: DEMO_IDS.MIN_PRODUCCION, created_at: NOW },
    { id: '63000000-0000-4000-8000-000000000009', organization_id: DEMO_IDS.ORG_VINA_LA, profile_id: DEMO_IDS.USER_PAULA, role: 'ministry_leader', ministry_id: DEMO_IDS.MIN_BIENVENIDA, created_at: NOW },
  ];

  const events: AppDatabaseState['events'] = [
    makeEvent(DEMO_IDS.EV_DIC_03_ENSAYO, 'Ensayo General Adoración', 'Ensayo', '2026-12-03', '19:30', 90, 'Auditorio Central', null, 'cancelled', 'Ensayo cancelado por mantención de consola.'),
    makeEvent(DEMO_IDS.EV_DIC_06_AM, 'Primera reunión · Dom 6 dic', 'Reunión dominical', '2026-12-06', '09:30', 105, 'Auditorio Central', DEMO_IDS.SERIES_DOMINICAL, 'scheduled', 'Prueba de sonido puntual a las 08:15. Santa Cena al finalizar la alabanza.'),
    makeEvent(DEMO_IDS.EV_DIC_06_PM, 'Segunda reunión · Dom 6 dic', 'Reunión dominical', '2026-12-06', '12:30', 105, 'Auditorio Central', DEMO_IDS.SERIES_DOMINICAL),
    makeEvent(DEMO_IDS.EV_DIC_13_AM, 'Primera reunión · Dom 13 dic', 'Reunión dominical', '2026-12-13', '09:30', 105, 'Auditorio Central', DEMO_IDS.SERIES_DOMINICAL),
    makeEvent(DEMO_IDS.EV_DIC_13_PM, 'Segunda reunión · Dom 13 dic', 'Reunión dominical', '2026-12-13', '12:30', 105, 'Auditorio Central', DEMO_IDS.SERIES_DOMINICAL),
    makeEvent(DEMO_IDS.EV_DIC_20_AM, 'Primera reunión · Dom 20 dic', 'Reunión dominical', '2026-12-20', '09:30', 105, 'Auditorio Central', DEMO_IDS.SERIES_DOMINICAL),
    makeEvent(DEMO_IDS.EV_DIC_20_PM, 'Segunda reunión · Dom 20 dic', 'Reunión dominical', '2026-12-20', '12:30', 105, 'Auditorio Central', DEMO_IDS.SERIES_DOMINICAL),
    makeEvent(DEMO_IDS.EV_DIC_27_AM, 'Primera reunión · Dom 27 dic', 'Reunión dominical', '2026-12-27', '09:30', 105, 'Auditorio Central', DEMO_IDS.SERIES_DOMINICAL),
    makeEvent(DEMO_IDS.EV_DIC_27_PM, 'Segunda reunión · Dom 27 dic', 'Reunión dominical', '2026-12-27', '12:30', 105, 'Auditorio Central', DEMO_IDS.SERIES_DOMINICAL),
  ];

  const eventMinistries: AppDatabaseState['eventMinistries'] = [];
  const eventRequirements: AppDatabaseState['eventRequirements'] = [];
  let emCounter = 1;
  let erCounter = 1;

  for (const ev of events) {
    if (ev.id === DEMO_IDS.EV_DIC_03_ENSAYO) continue;
    for (const min of ministries) {
      const arrivalOffset = min.id === DEMO_IDS.MIN_ADORACION ? -75 : min.id === DEMO_IDS.MIN_PRODUCCION ? -60 : -35;
      const arr = addMinutesLocal(ev.date_local, ev.start_time_local, arrivalOffset);
      eventMinistries.push({
        id: `52000000-0000-4000-8000-${String(emCounter++).padStart(12, '0')}`,
        event_id: ev.id,
        ministry_id: min.id,
        arrival_time_local: arr.timeLocal,
        arrival_at_utc: arr.utcIso,
      });
    }

    // Requerimientos de ejemplo (incluyendo múltiples cupos para Voces y Cámaras)
    const reqs: Array<[UUID, UUID, number]> = [
      [DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_DIR_MUSICAL, 1],
      [DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_GUITARRA, 1],
      [DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_BATERIA, 1],
      [DEMO_IDS.MIN_ADORACION, DEMO_IDS.ROLE_VOCES, 2],
      [DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_AUDIO, 1],
      [DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_DATA, 1],
      [DEMO_IDS.MIN_PRODUCCION, DEMO_IDS.ROLE_CAMARAS, 2],
      [DEMO_IDS.MIN_BIENVENIDA, DEMO_IDS.ROLE_RECEPCION, 2],
      [DEMO_IDS.MIN_COMUNICACIONES, DEMO_IDS.ROLE_FOTOGRAFIA, 1],
    ];
    for (const [minId, roleId, count] of reqs) {
      eventRequirements.push({
        id: `53000000-0000-4000-8000-${String(erCounter++).padStart(12, '0')}`,
        event_id: ev.id,
        ministry_id: minId,
        service_role_id: roleId,
        required_count: count,
      });
    }
  }

  function makeAssign(params: {
    id: UUID;
    event: AppDatabaseState['events'][number];
    ministry_id: UUID;
    service_role_id: UUID;
    slot_index?: number;
    profile_id: UUID | null;
    arrivalOffsetMin: number;
    confirmation_status: AppDatabaseState['assignments'][number]['confirmation_status'];
    is_draft: boolean;
  }): AppDatabaseState['assignments'][number] {
    const arr = addMinutesLocal(params.event.date_local, params.event.start_time_local, params.arrivalOffsetMin);
    const isPub = !params.is_draft;
    return {
      id: params.id,
      event_id: params.event.id,
      ministry_id: params.ministry_id,
      service_role_id: params.service_role_id,
      slot_index: params.slot_index ?? 1,
      profile_id: params.profile_id,
      arrival_time_local: arr.timeLocal,
      start_time_local: params.event.start_time_local,
      end_time_local: params.event.end_time_local,
      arrival_at_utc: arr.utcIso,
      starts_at_utc: params.event.starts_at_utc,
      ends_at_utc: params.event.ends_at_utc,
      confirmation_status: params.confirmation_status,
      version: 1,
      is_draft: params.is_draft,
      has_unpublished_changes: params.is_draft,
      published_at: isPub ? NOW : null,
      confirmed_at: params.confirmation_status === 'confirmed' ? NOW : null,
      published_snapshot: isPub
        ? {
            profile_id: params.profile_id,
            service_role_id: params.service_role_id,
            arrival_time_local: arr.timeLocal,
            start_time_local: params.event.start_time_local,
            end_time_local: params.event.end_time_local,
            arrival_at_utc: arr.utcIso,
            starts_at_utc: params.event.starts_at_utc,
            ends_at_utc: params.event.ends_at_utc,
            location: params.event.location,
            version: 1,
            published_at: NOW,
          }
        : null,
      updated_at: NOW,
    };
  }

  const ev06Am = events[1];
  const ev06Pm = events[2];
  const ev13Am = events[3];
  const ev13Pm = events[4];
  const ev20Am = events[5];
  const ev27Pm = events[8];

  const assignments: AppDatabaseState['assignments'] = [
    // Dom 6 dic 09:30 (Publicada)
    makeAssign({ id: '70000000-0000-4000-8000-000000000001', event: ev06Am, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_DIR_MUSICAL, profile_id: DEMO_IDS.USER_CAMILA, arrivalOffsetMin: -75, confirmation_status: 'confirmed', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000002', event: ev06Am, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_GUITARRA, profile_id: DEMO_IDS.USER_MATIAS, arrivalOffsetMin: -75, confirmation_status: 'pending', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000003', event: ev06Am, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_BATERIA, profile_id: DEMO_IDS.USER_FELIPE, arrivalOffsetMin: -75, confirmation_status: 'confirmed', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000004', event: ev06Am, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_VOCES, slot_index: 1, profile_id: DEMO_IDS.USER_JAVIERA, arrivalOffsetMin: -75, confirmation_status: 'confirmed', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000005', event: ev06Am, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_VOCES, slot_index: 2, profile_id: DEMO_IDS.USER_FRANCISCA, arrivalOffsetMin: -75, confirmation_status: 'confirmed', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000006', event: ev06Am, ministry_id: DEMO_IDS.MIN_PRODUCCION, service_role_id: DEMO_IDS.ROLE_AUDIO, profile_id: DEMO_IDS.USER_DIEGO, arrivalOffsetMin: -75, confirmation_status: 'confirmed', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000007', event: ev06Am, ministry_id: DEMO_IDS.MIN_PRODUCCION, service_role_id: DEMO_IDS.ROLE_DATA, profile_id: DEMO_IDS.USER_VALENTINA, arrivalOffsetMin: -60, confirmation_status: 'confirmed', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000008', event: ev06Am, ministry_id: DEMO_IDS.MIN_BIENVENIDA, service_role_id: DEMO_IDS.ROLE_RECEPCION, slot_index: 1, profile_id: DEMO_IDS.USER_PAULA, arrivalOffsetMin: -40, confirmation_status: 'confirmed', is_draft: false }),

    // Dom 6 dic 12:30 (Incluye conflicto real de demostración: Matías en Guitarra + Data simultáneamente en borrador)
    makeAssign({ id: '70000000-0000-4000-8000-000000000009', event: ev06Pm, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_DIR_MUSICAL, profile_id: DEMO_IDS.USER_CAMILA, arrivalOffsetMin: -75, confirmation_status: 'confirmed', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000010', event: ev06Pm, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_GUITARRA, profile_id: DEMO_IDS.USER_MATIAS, arrivalOffsetMin: -75, confirmation_status: 'pending', is_draft: true }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000011', event: ev06Pm, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_BATERIA, profile_id: DEMO_IDS.USER_FELIPE, arrivalOffsetMin: -75, confirmation_status: 'confirmed', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000012', event: ev06Pm, ministry_id: DEMO_IDS.MIN_PRODUCCION, service_role_id: DEMO_IDS.ROLE_DATA, profile_id: DEMO_IDS.USER_MATIAS, arrivalOffsetMin: -60, confirmation_status: 'confirmed', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000013', event: ev06Pm, ministry_id: DEMO_IDS.MIN_PRODUCCION, service_role_id: DEMO_IDS.ROLE_AUDIO, profile_id: DEMO_IDS.USER_NICOLAS, arrivalOffsetMin: -75, confirmation_status: 'confirmed', is_draft: false }),

    // Dom 13 dic (Borradores + confirmados)
    makeAssign({ id: '70000000-0000-4000-8000-000000000014', event: ev13Am, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_DIR_MUSICAL, profile_id: DEMO_IDS.USER_LUCAS, arrivalOffsetMin: -75, confirmation_status: 'pending', is_draft: true }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000015', event: ev13Pm, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_GUITARRA, profile_id: DEMO_IDS.USER_TOMAS, arrivalOffsetMin: -75, confirmation_status: 'confirmed', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000016', event: ev13Pm, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_BATERIA, profile_id: DEMO_IDS.USER_FELIPE, arrivalOffsetMin: -75, confirmation_status: 'confirmed', is_draft: false }),
    makeAssign({ id: '70000000-0000-4000-8000-000000000017', event: ev13Pm, ministry_id: DEMO_IDS.MIN_PRODUCCION, service_role_id: DEMO_IDS.ROLE_DATA, profile_id: DEMO_IDS.USER_MATIAS, arrivalOffsetMin: -60, confirmation_status: 'confirmed', is_draft: false }),

    // Dom 20 dic 09:30 (Reemplazo solicitado por Matías -> Tomás)
    makeAssign({ id: '70000000-0000-4000-8000-000000000018', event: ev20Am, ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_GUITARRA, profile_id: DEMO_IDS.USER_MATIAS, arrivalOffsetMin: -75, confirmation_status: 'replacement_requested', is_draft: false }),
    // Dom 27 dic 12:30 (Reemplazo sin persona propuesta)
    makeAssign({ id: '70000000-0000-4000-8000-000000000019', event: ev27Pm, ministry_id: DEMO_IDS.MIN_PRODUCCION, service_role_id: DEMO_IDS.ROLE_CAMARAS, slot_index: 1, profile_id: DEMO_IDS.USER_SEBASTIAN, arrivalOffsetMin: -60, confirmation_status: 'replacement_requested', is_draft: false }),
    // Rechazo histórico en Ensayo cancelado / previo
    makeAssign({ id: '70000000-0000-4000-8000-000000000020', event: events[0], ministry_id: DEMO_IDS.MIN_ADORACION, service_role_id: DEMO_IDS.ROLE_GUITARRA, profile_id: DEMO_IDS.USER_MATIAS, arrivalOffsetMin: -15, confirmation_status: 'cancelled', is_draft: false }),
  ];

  const planningRevisions: AppDatabaseState['planningRevisions'] = [
    { id: '71000000-0000-4000-8000-000000000001', event_id: ev06Am.id, ministry_id: DEMO_IDS.MIN_ADORACION, status: 'published', revision_number: 1, published_by: DEMO_IDS.USER_CAMILA, published_at: NOW, updated_at: NOW },
    { id: '71000000-0000-4000-8000-000000000002', event_id: ev06Am.id, ministry_id: DEMO_IDS.MIN_PRODUCCION, status: 'published', revision_number: 1, published_by: DEMO_IDS.USER_ADMIN, published_at: NOW, updated_at: NOW },
    { id: '71000000-0000-4000-8000-000000000003', event_id: ev06Pm.id, ministry_id: DEMO_IDS.MIN_ADORACION, status: 'draft_with_pending_changes', revision_number: 1, published_by: DEMO_IDS.USER_CAMILA, published_at: NOW, updated_at: NOW },
    { id: '71000000-0000-4000-8000-000000000004', event_id: ev13Am.id, ministry_id: DEMO_IDS.MIN_ADORACION, status: 'draft', revision_number: 1, updated_at: NOW },
  ];

  const availabilities: AppDatabaseState['availabilities'] = [
    {
      id: '80000000-0000-4000-8000-000000000001',
      profile_id: DEMO_IDS.USER_IGNACIO,
      type: 'single',
      dates_local: ['2026-12-13'],
      is_full_day: true,
      submitted_after_deadline: false,
      created_at: NOW,
      updated_at: NOW,
    },
    {
      id: '80000000-0000-4000-8000-000000000002',
      profile_id: DEMO_IDS.USER_MATIAS,
      type: 'range',
      dates_local: [],
      start_date_local: '2026-12-24',
      end_date_local: '2026-12-26',
      is_full_day: true,
      submitted_after_deadline: false,
      created_at: NOW,
      updated_at: NOW,
    },
    {
      id: '80000000-0000-4000-8000-000000000003',
      profile_id: DEMO_IDS.USER_MATIAS,
      type: 'recurring',
      dates_local: [],
      weekdays: [3], // Miércoles
      is_full_day: false,
      start_time_local: '18:00',
      end_time_local: '22:00',
      submitted_after_deadline: false,
      created_at: NOW,
      updated_at: NOW,
    },
  ];

  const roleCompatibilities: AppDatabaseState['roleCompatibilities'] = [
    {
      id: '81000000-0000-4000-8000-000000000001',
      organization_id: DEMO_IDS.ORG_VINA_LA,
      role_a_id: DEMO_IDS.ROLE_STREAMING,
      role_b_id: DEMO_IDS.ROLE_CAMARAS,
      authorized: true,
      notes: 'Permitido cuando el operador centraliza switcher y cámara robotizada.',
      created_by: DEMO_IDS.USER_ADMIN,
      created_at: NOW,
    },
    {
      id: '81000000-0000-4000-8000-000000000002',
      organization_id: DEMO_IDS.ORG_VINA_LA,
      role_a_id: DEMO_IDS.ROLE_DIR_MUSICAL,
      role_b_id: DEMO_IDS.ROLE_TECLADO,
      authorized: true,
      notes: 'Director musical puede ejecutar teclado simultáneamente.',
      created_by: DEMO_IDS.USER_ADMIN,
      created_at: NOW,
    },
  ];

  const replacementRequests: AppDatabaseState['replacementRequests'] = [
    {
      id: '82000000-0000-4000-8000-000000000001',
      assignment_id: '70000000-0000-4000-8000-000000000018',
      event_id: ev20Am.id,
      ministry_id: DEMO_IDS.MIN_ADORACION,
      service_role_id: DEMO_IDS.ROLE_GUITARRA,
      original_profile_id: DEMO_IDS.USER_MATIAS,
      proposed_profile_id: DEMO_IDS.USER_TOMAS,
      status: 'pending_leader',
      notes: 'Propuesta coordinada por viaje familiar.',
      created_at: NOW,
      updated_at: NOW,
    },
    {
      id: '82000000-0000-4000-8000-000000000002',
      assignment_id: '70000000-0000-4000-8000-000000000019',
      event_id: ev27Pm.id,
      ministry_id: DEMO_IDS.MIN_PRODUCCION,
      service_role_id: DEMO_IDS.ROLE_CAMARAS,
      original_profile_id: DEMO_IDS.USER_SEBASTIAN,
      proposed_profile_id: null,
      status: 'open',
      created_at: NOW,
      updated_at: NOW,
    },
  ];

  const notifications: AppDatabaseState['notifications'] = [
    {
      id: '90000000-0000-4000-8000-000000000001',
      organization_id: DEMO_IDS.ORG_VINA_LA,
      recipient_profile_id: DEMO_IDS.USER_MATIAS,
      type: 'planning_published',
      title: 'Planificación publicada · Diciembre 2026',
      body: 'Tienes turnos asignados en Adoración y Producción. Revisa y confirma tus fechas.',
      link_path: '/mi-calendario',
      read_at: null,
      email_queued: true,
      created_at: NOW,
    },
    {
      id: '90000000-0000-4000-8000-000000000002',
      organization_id: DEMO_IDS.ORG_VINA_LA,
      recipient_profile_id: DEMO_IDS.USER_MATIAS,
      type: 'service_reminder',
      title: 'Recordatorio de servicio · 48 h antes',
      body: 'Tu turno en Adoración (Guitarra acústica) comienza el domingo 6 dic a las 09:30 (llegada 08:15).',
      link_path: '/mis-turnos',
      read_at: null,
      email_queued: true,
      created_at: NOW,
    },
    {
      id: '90000000-0000-4000-8000-000000000003',
      organization_id: DEMO_IDS.ORG_VINA_LA,
      recipient_profile_id: DEMO_IDS.USER_CAMILA,
      type: 'replacement_requested',
      title: 'Nueva solicitud de reemplazo · Adoración',
      body: 'Matías Fuentes propuso a Tomás Vega para cubrir Guitarra acústica el domingo 20 de diciembre.',
      link_path: '/reemplazos',
      read_at: null,
      email_queued: true,
      created_at: NOW,
    },
  ];

  const ministryJoinRequests: AppDatabaseState['ministryJoinRequests'] = [
    {
      id: '91000000-0000-4000-8000-000000000001',
      ministry_id: DEMO_IDS.MIN_ADORACION,
      profile_id: DEMO_IDS.USER_SOFIA,
      message: 'Me gustaría participar en el equipo de voces.',
      status: 'pending',
      created_at: NOW,
    },
  ];

  return {
    schema_version: 1,
    organization: {
      id: DEMO_IDS.ORG_VINA_LA,
      name: 'Iglesia Viña Los Ángeles',
      description: 'Conectados para servir · Coordinación interna de ministerios y turnos.',
      timezone: 'America/Santiago',
      settings: {
        availability_deadline_day: 15,
        overload_max_monthly_shifts: 4,
        overload_max_consecutive_weeks: 3,
        primary_color: '#DC8541',
        secondary_color: '#202020',
        reminder_hours_before_arrival: 48,
      },
      created_at: NOW,
      updated_at: NOW,
    },
    profiles,
    organizationMemberships,
    ministries,
    ministryAreas,
    teams,
    serviceRoles,
    ministryMemberships,
    teamMemberships,
    userServiceRoles,
    permissionAssignments,
    ministryJoinRequests,
    eventSeries: [
      {
        id: DEMO_IDS.SERIES_DOMINICAL,
        organization_id: DEMO_IDS.ORG_VINA_LA,
        title: 'Reunión Dominical',
        event_type: 'Reunión dominical',
        location: 'Auditorio Central',
        start_date_local: '2026-12-06',
        end_date_local: '2026-12-27',
        frequency: 'weekly',
        weekdays: [0],
        start_times_local: ['09:30', '12:30'],
        duration_minutes: 105,
        exception_dates_local: [],
        participating_ministry_ids: ministries.map((m) => m.id),
        created_by: DEMO_IDS.USER_ADMIN,
        created_at: NOW,
      },
    ],
    events,
    eventMinistries,
    eventRequirements,
    assignments,
    planningRevisions,
    availabilities,
    roleCompatibilities,
    replacementRequests,
    notifications,
    publicationBatches: [],
    auditLogs: [
      {
        id: '95000000-0000-4000-8000-000000000001',
        organization_id: DEMO_IDS.ORG_VINA_LA,
        actor_profile_id: DEMO_IDS.USER_ADMIN,
        action: 'UPDATE_SETTINGS',
        entity_type: 'organization',
        entity_id: DEMO_IDS.ORG_VINA_LA,
        summary: 'Límite de disponibilidad actualizado a día 15.',
        created_at: NOW,
      },
      {
        id: '95000000-0000-4000-8000-000000000002',
        organization_id: DEMO_IDS.ORG_VINA_LA,
        actor_profile_id: DEMO_IDS.USER_ADMIN,
        action: 'ALLOW_ROLE_COMPATIBILITY',
        entity_type: 'role_compatibility',
        summary: 'Compatibilidad entre Director musical y Teclado habilitada.',
        created_at: NOW,
      },
    ],
    scheduledReminders: [],
    emailQueue: [],
  };
}

/**
 * Permite probar la plataforma con una organización completamente vacía (0 ministerios, 0 eventos).
 */
export function createEmptyOrganizationState(): AppDatabaseState {
  const admin = makeProfile(
    DEMO_IDS.USER_ADMIN,
    'Andrés Sánchez',
    'andres.sanchez@vinalosangeles.cl',
    'active'
  );
  return {
    schema_version: 1,
    organization: {
      id: DEMO_IDS.ORG_VINA_LA,
      name: 'Iglesia Viña Los Ángeles',
      description: 'Organización inicial sin ministerios ni eventos configurados.',
      timezone: 'America/Santiago',
      settings: {
        availability_deadline_day: 15,
        overload_max_monthly_shifts: 4,
        overload_max_consecutive_weeks: 3,
        primary_color: '#DC8541',
        secondary_color: '#202020',
        reminder_hours_before_arrival: 48,
      },
      created_at: NOW,
      updated_at: NOW,
    },
    profiles: [admin],
    organizationMemberships: [
      {
        id: '15000000-0000-4000-8000-000000000001',
        organization_id: DEMO_IDS.ORG_VINA_LA,
        profile_id: admin.id,
        status: 'active',
        validated_by: admin.id,
        validated_at: NOW,
        created_at: NOW,
        updated_at: NOW,
      },
    ],
    ministries: [],
    ministryAreas: [],
    teams: [],
    serviceRoles: [],
    ministryMemberships: [],
    teamMemberships: [],
    userServiceRoles: [],
    permissionAssignments: [
      {
        id: '63000000-0000-4000-8000-000000000001',
        organization_id: DEMO_IDS.ORG_VINA_LA,
        profile_id: admin.id,
        role: 'superadmin',
        created_at: NOW,
      },
      {
        id: '63000000-0000-4000-8000-000000000002',
        organization_id: DEMO_IDS.ORG_VINA_LA,
        profile_id: admin.id,
        role: 'general_admin',
        created_at: NOW,
      },
    ],
    ministryJoinRequests: [],
    eventSeries: [],
    events: [],
    eventMinistries: [],
    eventRequirements: [],
    assignments: [],
    planningRevisions: [],
    availabilities: [],
    roleCompatibilities: [],
    replacementRequests: [],
    notifications: [],
    publicationBatches: [],
    auditLogs: [],
    scheduledReminders: [],
    emailQueue: [],
  };
}
