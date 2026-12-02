export interface MinistryTemplate {
  key: string;
  name: string;
  defaultMinistryName: string;
  description: string;
  icon: string;
  color: string;
  suggestedAreas: string[];
  suggestedTeams: string[];
  suggestedRoles: string[];
}

export const MINISTRY_TEMPLATES: MinistryTemplate[] = [
  {
    key: 'musical',
    name: 'Equipo musical',
    defaultMinistryName: 'Adoración',
    description: 'Líder de adoración, Director musical, Guitarras, Bajo, Batería, Teclado, Voces.',
    icon: 'music',
    color: '#DC8541',
    suggestedAreas: ['Banda', 'Voces'],
    suggestedTeams: ['Equipo Domingo A', 'Equipo Domingo B'],
    suggestedRoles: [
      'Líder de adoración',
      'Director musical',
      'Guitarra acústica',
      'Guitarra eléctrica',
      'Bajo',
      'Batería',
      'Teclado',
      'Voces',
    ],
  },
  {
    key: 'produccion',
    name: 'Producción técnica',
    defaultMinistryName: 'Producción',
    description: 'Audio, Data y proyección, Iluminación DMX, Control de cámaras, Streaming.',
    icon: 'sliders',
    color: '#202020',
    suggestedAreas: ['Audio y consola', 'Transmisión y visuales'],
    suggestedTeams: ['Equipo Técnico Principal'],
    suggestedRoles: [
      'Audio',
      'Data y proyección',
      'Iluminación',
      'Control de cámaras',
      'Streaming',
    ],
  },
  {
    key: 'bienvenida',
    name: 'Bienvenida',
    defaultMinistryName: 'Bienvenida',
    description: 'Recepción, puerta, acomodadores y punto de conexión.',
    icon: 'hand-heart',
    color: '#15803D',
    suggestedAreas: ['Acceso principal', 'Auditorio'],
    suggestedTeams: [],
    suggestedRoles: ['Coordinador de puerta', 'Recepción', 'Acomodador', 'Punto de información'],
  },
  {
    key: 'comunicaciones',
    name: 'Comunicaciones',
    defaultMinistryName: 'Comunicaciones',
    description: 'Fotografía, video, diseño gráfico y redes sociales.',
    icon: 'camera',
    color: '#B45309',
    suggestedAreas: ['Contenido digital'],
    suggestedTeams: [],
    suggestedRoles: ['Fotografía', 'Video y reels', 'Redes sociales', 'Diseño gráfico'],
  },
  {
    key: 'general',
    name: 'Equipo general',
    defaultMinistryName: 'Servicio General',
    description: 'Coordinador y servidores para actividades transversales.',
    icon: 'users',
    color: '#52525B',
    suggestedAreas: [],
    suggestedTeams: [],
    suggestedRoles: ['Coordinador', 'Servidor general'],
  },
  {
    key: 'custom',
    name: 'Crear desde cero',
    defaultMinistryName: '',
    description: 'Estructura completamente personalizada sin funciones sugeridas.',
    icon: 'layers',
    color: '#DC8541',
    suggestedAreas: [],
    suggestedTeams: [],
    suggestedRoles: [],
  },
];
