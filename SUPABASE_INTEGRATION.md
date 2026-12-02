# Integración Progresiva con Supabase — Viña Connect

Este documento describe la arquitectura híbrida implementada para conectar **Viña Connect** progresivamente a la base de datos de Supabase sin interrumpir el funcionamiento visual ni los módulos en demostración.

---

## 1. Variables de Entorno

| Variable | Valor Recomendado (Etapa 6) | Propósito |
| --- | --- | --- |
| `VITE_APP_MODE` | `demo` | Mantiene los módulos aún no conectados en modo local cuando `VITE_AUTH_MODE=demo`. En sesiones reales (`VITE_AUTH_MODE=supabase`), sus pantallas muestran estado pendiente sin datos ficticios. |
| `VITE_AUTH_MODE` | `supabase` | Activa autenticación, sesión, membresía, permisos reales y perfil/preferencias contra Supabase. |
| `VITE_USERS_MODE` | `supabase` | Activa la administración real de usuarios, validaciones y consulta de permisos contra Supabase sin usuarios ficticios. |
| `VITE_MINISTRIES_MODE` | `supabase` | Conecta ministerios, subáreas jerárquicas, equipos, funciones dinámicas, membresías, solicitudes de ingreso y liderazgo contra Supabase. |
| `VITE_EVENTS_MODE` | `supabase` | Conecta calendario general, listado/detalle/edición/cancelación de reuniones, creación masiva recurrente y lectura de equipos publicados contra Supabase. |
| `VITE_PLANNING_MODE` | `supabase` | Conecta el planificador real de turnos, borradores, asignación manual, advertencias de sobrecarga y publicación por lotes contra Supabase. |
| `VITE_SERVICES_MODE` | `supabase` | Conecta calendario personal (`/mi-calendario`), confirmaciones individuales/lote, ausencias y recurrencias (`/disponibilidad`), reemplazos (`/reemplazos`) y resúmenes en dashboards. |
| `VITE_SUPABASE_URL` | URL del proyecto Supabase | Endpoint público del proyecto (`https://...supabase.co`). |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Clave publishable (`sb_publishable_...`) | Clave pública de cliente controlada por políticas RLS (nunca `service_role`). |

> **Seguridad:** El archivo `.env` está excluido en `.gitignore` para evitar subir credenciales al repositorio. Solo `.env.example` (sin secretos) se versiona en Git.

---

## 2. Flujo Real de Autenticación y Autorización (`src/services/supabase/supabaseAuthService.ts`)

### A. Registro (`signUpWithSupabase`)
1. El usuario completa nombre completo, correo, contraseña y confirmación en `/registro`.
2. Se ejecuta `supabase.auth.signUp({ email, password, options: { data: { full_name } } })`.
3. El trigger de PostgreSQL en `auth.users` crea automáticamente las filas en `profiles`, `profile_private` y `organization_memberships` (con `status = 'pending'`). El frontend **no** inserta manualmente en esas tablas.
4. La interfaz informa al usuario que debe verificar su correo y esperar la validación del administrador.

### B. Inicio de Sesión y Restauración (`signInWithSupabasePassword` / `loadAuthenticatedUserState`)
1. Se autentica con `supabase.auth.signInWithPassword` o se restaura mediante `supabase.auth.getSession()` y `supabase.auth.onAuthStateChange`.
2. Se consulta `profiles` por `id = user.id`.
3. Se consulta `profile_private` por `user_id = user.id` (`theme_preference`, `notification_preferences`, correo de respaldo; el email principal viene de `user.email`).
4. Se consulta `organization_memberships` por `organization_id = 'd305a995-0e4b-4b09-a095-7d02a2a17f01'` y `user_id = user.id`.
5. **Solo si `status === 'active'`**, se consulta `permission_assignments` filtrando por `organization_id` y `user_id`.
6. Los guards (`RouteGuards.tsx`) y permisos (`currentPermissions` en `PlatformContext.tsx`) evalúan exclusivamente los permisos reales obtenidos de Supabase:
   - `pending` -> `/pending-validation` (con botón `Verificar estado nuevamente` y `Cerrar sesión`)
   - `suspended` -> `/suspended`
   - `rejected` -> `/rejected`
   - Sin fila de membresía -> `/no-membership`
   - `active` -> acceso a `/inicio` y módulos habilitados según `permission` (`organization_admin`, `ministry_leader`, `team_leader`, o servidor común si la lista está vacía).

### C. Recuperación de Contraseña
- `/recuperar` llama a `supabase.auth.resetPasswordForEmail(..., { redirectTo: '${origin}/reset-password' })`.
- `/reset-password` escucha `PASSWORD_RECOVERY` / sesión activa y actualiza la contraseña mediante `supabase.auth.updateUser({ password })`.

### D. Google OAuth
- La función `prepareGoogleOAuthSignIn()` en `supabaseAuthService.ts` encapsula `supabase.auth.signInWithOAuth({ provider: 'google' })`.
- Permanece deshabilitada en `/login` y `/registro` hasta completar la configuración de Google OAuth en el panel de Supabase.

---

## 3. Perfil y Preferencias Personales (`/perfil`)

- **`profiles`:** actualización de `full_name` y `avatar_url` (validando esquema `http://` o `https://`).
- **`profile_private`:** actualización de `theme_preference` (`system` | `light` | `dark`) y `notification_preferences` (`in_app`, `email_summary`, `reminder_48h`).
- **Mis ministerios y funciones habilitadas:** consulta en tiempo real los ministerios y funciones activas del usuario desde `useSupabaseMinistries()`. En sesiones reales (`VITE_AUTH_MODE=supabase`), las opciones de reinicio del entorno demo quedan ocultas.

---

## 4. Administración Real de Usuarios y Permisos (`VITE_USERS_MODE=supabase`)

- **Acceso restringido:** Solo administradores generales (`organization_admin` vía `AdminOnlyRoute`) acceden a `/admin/usuarios`, `/admin/validaciones` y `/admin/permisos`.
- **Validación mediante RPC (`vc_validate_user`):** aprueba (`active`), rechaza (`rejected`), suspende (`suspended`) o devuelve a pendiente (`pending`).
- **Permisos (`/admin/permisos`):** muestra en modo lectura los permisos reales (`permission_assignments`) resolviendo nombres reales de ministerios y equipos desde Supabase y dirigiendo al detalle de cada ministerio para asignar líderes.

---

## 5. Estructura Ministerial Completa (`VITE_MINISTRIES_MODE=supabase`)

Servicio principal: `src/services/supabase/supabaseMinistriesService.ts` y hook `src/hooks/useSupabaseMinistries.ts`.

- **Listado (`/ministerios`):** consulta `ministries`, `ministry_areas`, `teams`, `service_roles`, `ministry_memberships` y `ministry_join_requests`. Permite a servidores activos solicitar unirse (`INSERT` en `ministry_join_requests` sin columna `message`) y cancelar solicitudes pendientes.
- **Asistente de creación (`/ministerios/nuevo`):** exclusivo para administradores generales (`organization_admin`). Crea el ministerio, selecciona líderes activos mediante `vc_set_ministry_leader`, y opcionalmente crea subáreas jerárquicas, equipos y funciones iniciales.
- **Detalle y gestión (`/ministerios/:id`):**
  - **Servidores:** incorpora miembros activos (`vc_add_ministry_member`), archiva o reactiva membresías (`vc_archive_ministry_member`), habilita o deshabilita funciones (`vc_set_service_role`), y resuelve solicitudes pendientes (`vc_resolve_join_request`).
  - **Subáreas (`ministry_areas`):** árbol jerárquico multi-nivel (`buildMinistryAreaTree`) con validación en UI y en backend contra ciclos (`getDescendantAreaIds`), edición y archivado/reactivación.
  - **Equipos (`teams`):** creación/edición/archivado de equipos vinculados a subárea opcional, asignación de jefes de equipo (`vc_set_team_leader`) e integrantes (`vc_set_team_member`).
  - **Funciones (`service_roles`):** creación, edición y archivado dinámico de funciones (`name`, `description`, `area_id`, `status`) por ministerio.
  - **Configuración e identidad:** edición de nombre, descripción, ícono y color del ministerio y gestión de líderes (`vc_set_ministry_leader`). No permite archivar ministerios completos.

---

## 6. Calendario General y Eventos Reales (`VITE_EVENTS_MODE=supabase`)

Servicio principal: `src/services/supabase/supabaseEventsService.ts` y hook `src/hooks/useSupabaseEvents.ts`.

- **Calendario General (`/calendario`):** consulta `events`, `event_series`, `event_ministries` (activos) y solo asignaciones pertenecientes a `planning_revisions.status = 'published'` con estado público (`pending`, `confirmed`, `replacement_requested`), sin consultar `notes` ni mostrar borradores. Incluye vistas Mes, Semana, Día, Agenda, botón `Hoy`, filtros por ministerio/tipo/estado y lista diaria adaptada a móvil.
- **Listado y Creación Puntual (`/eventos`, `/eventos/nuevo`):** listado con búsqueda, filtro de estado y eventos pasados. Creación exclusiva mediante RPC `vc_create_event`, convirtiendo fecha/hora local de `America/Santiago` (con horario de verano/invierno automático) a `timestamptz` UTC.
- **Creación Masiva Recurrente (`/eventos/recurrentes`):** wizard con frecuencias `daily`, `weekly`, `biweekly` (`weekly` + `interval = 2`) y `monthly` (conserva día del mes omitiendo meses sin ese día), límite máximo de `731` días, excepciones, múltiples horarios (`HH:mm:ss`), vista previa en vivo, retención de `p_series_id` y verificación automática en Supabase ante errores de red. Invoca `vc_create_recurring_events`.
- **Detalle, Edición y Cancelación (`/eventos/:id`):** muestra ficha completa, ministerios convocados, equipos publicados (o `Aún no hay servidores asignados a esta reunión`), control deshabilitado visible de planificación para usuarios autorizados, edición puntual (`vc_update_event`) o por alcance de serie (`vc_manage_recurring_events` con `single`, `next`, `following`, `future`), cancelación (`vc_cancel_event` / `vc_manage_recurring_events`) y bloqueo automático de edición/cancelación en reuniones pasadas.

---

## 7. Planificador Real de Turnos, Borradores y Publicación (`VITE_PLANNING_MODE=supabase`)

Servicio principal: `src/services/supabase/supabasePlanningService.ts`, hook `src/hooks/useSupabasePlanning.ts`, `src/features/scheduling/SupabasePlannerView.tsx` y `src/features/scheduling/SupabasePlannerModals.tsx`.

- **Alcance y permisos:**
  - `organization_admin` planifica todos los ministerios activos.
  - `ministry_leader` planifica únicamente sus ministerios asignados.
  - `team_leader` (sin liderazgo ministerial ni admin general) solo asigna o retira servidores en los cupos de su `team_id` dentro de borradores existentes (sin crear/descartar borradores, sin modificar requerimientos ni publicar).
  - Servidores comunes no acceden a borradores ni al planificador.
- **Ciclo de borradores y publicación:**
  - `vc_create_planning_draft`, `vc_save_event_requirement` (1–100 cupos y horarios propios opcionales por reunión), `vc_get_available_servers`, `vc_get_assignment_warnings`, `vc_assign_server`, `vc_remove_assignment`, `vc_discard_planning_draft` y `vc_publish_planning`.
  - Nunca se usa `select('*')` ni se consulta la columna `assignments.notes`.
  - Copia opcional de estructura de funciones (sin personas) mediante llamadas RPC individuales por reunión sin funciones existentes.

---

## 8. Experiencia del Servidor (`VITE_SERVICES_MODE=supabase`)

Servicios principales: `supabasePersonalCalendarService.ts`, `supabaseAvailabilityService.ts` y `supabaseReplacementsService.ts`.

- **Mi Calendario / Mis Turnos (`/mi-calendario`, `/mis-turnos`):** consulta `vc_get_my_calendar`, muestra hora de llegada destacada, secciones (`Próximos servicios`, `Pendientes de confirmación`, `Confirmados`, `Reemplazos solicitados`, `Historial`), filtros por ministerio/período, modal de detalle completo, exportación `.ICS` / Google Calendar, confirmación/rechazo individual (`vc_respond_assignment`) y en lote transaccional (`vc_respond_assignments`, máximo 200).
- **Disponibilidad (`/disponibilidad`):** consulta `availability` propia y `organizations.settings` (día límite orientativo sin bloqueo). Permite registrar/editar/cancelar bloqueos puntuales o por rango (`vc_save_availability`, `vc_cancel_availability` con límites de día completo en `America/Santiago` hasta las `00:00` del día posterior) y ausencias recurrentes (`vc_save_recurring_availability`, `vc_cancel_recurring_availability`), agrupadas por `recurrence_group_id` y `recurrence_pattern`, alertando sin destruir cuando un bloqueo coincide con turnos ya asignados.
- **Reemplazos (`/reemplazos`):** permite solicitar reemplazo en turnos confirmados (`vc_request_replacement`), proponer candidatos habilitados del ministerio/equipo/función (sin consultar indisponibilidades privadas de terceros), aprobar/rechazar desde liderazgo (`vc_resolve_replacement`) y ejecutar reemplazo directo sobre turnos publicados o rechazados (`vc_replace_assignment`).
- **Dashboards e invalicación:** `/inicio`, `/lider`, `/admin` reflejan turnos reales y conteos autorizados por RLS; tras cada respuesta o reemplazo se invalidan `['supabase-my-calendar']`, `['supabase-availability']`, `['supabase-replacements']`, `['supabase-events']`, `['supabase-event-detail']`, `['supabase-planning']` y `['supabase-leader-ops']`, limpiándose completamente en `logout()`.

---

## 9. Tablas y Funciones RPC Utilizadas

- **Tablas consultadas/actualizadas:**
  - Autenticación y usuarios: `profiles`, `profile_private`, `organization_memberships`, `permission_assignments`.
  - Ministerios y operación interna: `ministries`, `ministry_areas`, `teams`, `service_roles`, `ministry_memberships`, `team_memberships`, `user_service_roles`, `ministry_join_requests`.
  - Eventos, calendario y planificación: `events`, `event_series`, `event_ministries`, `planning_revisions`, `event_requirements`, `assignments` (sin columna privada `notes`), `publication_batches`.
  - Experiencia del servidor: `availability`, `replacement_requests`, `organizations` (`id, settings`).
- **Funciones RPC invocadas desde el frontend:**
  - `vc_validate_user`, `vc_set_ministry_leader`, `vc_set_team_leader`, `vc_add_ministry_member`, `vc_archive_ministry_member`, `vc_set_team_member`, `vc_set_service_role`, `vc_resolve_join_request`
  - `vc_create_event`, `vc_create_recurring_events`, `vc_update_event`, `vc_manage_recurring_events`, `vc_cancel_event`
  - `vc_create_planning_draft`, `vc_save_event_requirement`, `vc_get_available_servers`, `vc_get_assignment_warnings`, `vc_assign_server`, `vc_remove_assignment`, `vc_discard_planning_draft`, `vc_publish_planning`
  - `vc_get_my_calendar`, `vc_respond_assignment`, `vc_respond_assignments`, `vc_save_availability`, `vc_cancel_availability`, `vc_save_recurring_availability`, `vc_cancel_recurring_availability`, `vc_request_replacement`, `vc_resolve_replacement`, `vc_replace_assignment`

---

## 10. Aislamiento Total entre Datos Reales y Datos Demo

- Cuando `VITE_AUTH_MODE=supabase`:
  - El selector rápido de personas de prueba (`DEMO_PERSONAS`) y las opciones de reinicio demo en `/perfil` quedan deshabilitados y ocultos.
  - Los dashboards (`/inicio`, `/admin`, `/lider`) muestran únicamente datos reales desde Supabase, sin métricas ni turnos ficticios.
  - Los módulos pendientes de conexión (`/notificaciones`, `/admin/configuracion`, `/admin/auditoria`) muestran `ModuleNotEnabledNotice` sin consultar ni renderizar `demoRepository` / `mockRepository`.
  - Si una consulta real devuelve lista vacía o error, nunca se generan datos de ejemplo ni se reemplazan con datos ficticios.
