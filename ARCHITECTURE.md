# Arquitectura de Viña Connect

## 1. Principios de Diseño y Stack Tecnológico

- **Frontend SPA Estático:** React 19 + TypeScript estricto + Vite 8 + React Router v7.
- **Estilos:** Tailwind CSS v4 conservando íntegramente los tokens del sistema de diseño de Google Stitch (`#202020`, `#52525B`, `#DC8541`, `#F4F4F5`, `#FFFFFF`, tipografía `Inter`, bordes de `1px`, espaciado `gutter-*`, barra lateral colapsable en escritorio y barra inferior móvil).
- **Iconografía:** `lucide-react` (con mapeo dinámico seguro de iconos por ministerio en `src/components/ui/MinistryIcon.tsx`).
- **Formularios y Validación:** `react-hook-form` + `zod` + `@hookform/resolvers`.
- **Estado y Datos:** `@tanstack/react-query` configurado en la raíz (`App.tsx`) + `PlatformContext` como punto único de acceso al repositorio activo.
- **Fechas y Zonas Horarias:** `date-fns` + `date-fns-tz` fijado a `America/Santiago` (`src/utils/datetime.ts`), diferenciando fechas locales (`YYYY-MM-DD`), horarios locales (`HH:mm`) e instantes UTC (`timestamptz` ISO).
- **Sin dependencias de IA ni backend Node en runtime:** Todo el frontend compila a activos estáticos desplegables en Cloudflare Pages / Workers Static Assets.

---

## 2. Estructura de Directorios (`src/`)

```text
src/
  components/
    layout/         # AppShell (sidebar desktop colapsable + nav móvil + header + switcher demo)
    ui/             # MinistryIcon, StatusBadge, ConfirmDialog, EmptyState, PWAInstallButton, OfflineIndicator
  contexts/
    PlatformContext.tsx  # Estado global reactivo, sesión actual, acciones de dominio y auditoría
    ThemeContext.tsx     # Preferencia claro / oscuro / automático persistida
    ToastContext.tsx     # Sistema de notificaciones toast (reemplaza alert())
  features/
    auth/           # Login, Registro, Recuperar, Restablecer, Verificación, Onboarding, Pendiente, Suspendida, No Autorizado, Error Supabase
    availability/   # Calendario de indisponibilidad transversal por fecha/rango/recurrencia
    calendar/       # Calendario General y Calendario Personal (Mes/Semana/Día/Agenda + ICS + Google Calendar URL)
    dashboard/      # Inicio del Servidor, Dashboard del Líder, Dashboard del Administrador
    events/         # Listado, Creación individual, Asistente masivo recurrente, Detalle y edición por alcance
    ministries/     # Listado, Asistente de creación con plantillas, Detalle con Subáreas, Equipos, Funciones, Servidores y Solicitudes
    notifications/  # Centro de notificaciones interno + vista previa de cola de correos y recordatorios 48h
    replacements/   # Solicitudes de reemplazo (propuesta de servidor o asignación directa por líder)
    scheduling/     # Planificador de turnos (matriz escritorio + tarjetas móvil, preflight y publicación idempotente, exportación XLS/PDF)
    settings/       # Perfil personal, Configuración general de la iglesia, Registro de auditoría
    users/          # Administración de usuarios, Validación de cuentas, Gestión de permisos granulares
  hooks/
    useOnlineStatus.ts   # Detección de conectividad del navegador
    usePWAInstall.ts     # Manejo de evento beforeinstallprompt
  lib/
    env.ts               # Validación estricta de VITE_APP_MODE, VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY
    supabaseClient.ts    # Instancia lazy de @supabase/supabase-js (solo cuando mode === 'supabase')
    uuid.ts              # Generación compatible con UUID v4
  routes/
    RouteGuards.tsx      # ProtectedRoute, AdminOnlyRoute, LeaderOrAdminRoute, CreateMinistryRoute, CreateEventRoute, MinistryManageGuard
  services/
    conflictEngine.ts    # Motor centralizado de validación de conflictos entre ministerios y compatibilidad
    emailService.ts      # Cola preparada para futura integración con Resend en Edge Functions
    overloadEngine.ts    # Motor configurable de advertencias de sobrecarga (mensual y semanas consecutivas)
    permissions.ts       # Funciones centralizadas de autorización acumulativa por ámbito
    recurrenceService.ts # Generación masiva de series, prevención de duplicados, edición por alcance e invalidación de confirmaciones
    schedulingService.ts # Preflight de publicación, publicación idempotente agrupada, confirmaciones versionadas, rechazos y reemplazos
    mock/
      ministryTemplates.ts # Plantillas opcionales editables (Equipo musical, Producción técnica, Bienvenida, Comunicaciones, Equipo general, Desde cero)
      seedData.ts          # Semilla determinística completa + estado vacío de 0 ministerios
    repositories/
      interfaces.ts        # Contrato PlatformRepository
      demoRepository.ts    # Persistencia versionada en localStorage (clave vina_connect_demo_db_v1)
      supabase/
        supabaseRepository.ts # Adaptador inicial que valida conexión sin simular datos falsos
  tests/
    businessRules.test.ts  # 18 pruebas unitarias Vitest (cubriendo 20 reglas críticas)
  types/
    domain.ts              # Definición completa de las 26+ entidades y enums de estado
  utils/
    datetime.ts            # Conversión America/Santiago <-> UTC, cálculo de intervalos, semana ISO
    exportUtils.ts         # Generación de archivos .ics (RFC 5545), enlaces Google Calendar, exportación Excel (.xls) e impresión PDF
```

---

## 3. Patrón de Repositorios y Modos de Ejecución

La capa `PlatformRepository` (`src/services/repositories/interfaces.ts`) desacopla la interfaz de la fuente de persistencia:

1. **Modo Demo (`VITE_APP_MODE=demo`):**
   - Usa `demoRepository.ts` con versionado de esquema (`schema_version: 1`) en `localStorage`.
   - Expone los 6 perfiles de demostración en `/login` y permite alternar rápidamente entre una iglesia poblada y una iglesia con `0` ministerios.
2. **Modo Supabase (`VITE_APP_MODE=supabase`):**
   - `env.ts` verifica la existencia y formato válido de `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`.
   - Si falta configuración o falla la consulta inicial, `App.tsx` renderiza `SupabaseConfigErrorPage` sin retroceder silenciosamente a datos ficticios.
   - `supabaseRepository.ts` deja establecido el punto de entrada hacia Supabase Auth y consultas protegidas por Row Level Security.

---

## 4. Separación entre Borradores, Snapshot Publicado y Versionado

- Cada `Assignment` mantiene campos diferenciados para el borrador vivo (`is_draft`, `has_unpublished_changes`) y un objeto `published_snapshot` congelado al publicar.
- Los calendarios generales (`/calendario`), personales (`/mi-calendario`) y el inicio del servidor (`/inicio`) leen únicamente turnos publicados (`!is_draft` o desde `published_snapshot`), manteniendo ocultos los borradores y ediciones sin publicar.
- Si una actualización de evento o turno cambia fecha, hora de llegada, inicio, término, función o ubicación material, `schedulingService.ts` y `recurrenceService.ts` incrementan `version` y devuelven el turno confirmado a `pending`, impidiendo confirmar una versión obsoleta.

---

## 5. Seguridad, Rendimiento y Fronteras PWA

- **Seguridad:** Los guards de React Router y `permissions.ts` constituyen la capa de experiencia de usuario; la seguridad definitiva dependerá de políticas RLS, funciones transaccionales y Edge Functions en Supabase.
- **PWA (`vite.config.ts`):** El Service Worker precachea únicamente activos estáticos de compilación (`js`, `css`, `html`, `ico`, `png`, `svg`, `woff`, `woff2`) y fuentes tipográficas, excluyendo explícitamente datos personales y mutaciones offline de planificación para evitar conflictos silenciosos.
- **Rendimiento:** Los calendarios y planificadores filtran por rango visible (evento, día, semana, mes o rango personalizado) y el registro de auditoría incorpora paginación.
