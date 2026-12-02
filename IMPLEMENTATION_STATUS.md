# Estado de Implementación — Viña Connect

Última actualización: **Etapa 6 de Integración Real con Supabase completada** (`VITE_AUTH_MODE=supabase` + `VITE_USERS_MODE=supabase` + `VITE_MINISTRIES_MODE=supabase` + `VITE_EVENTS_MODE=supabase` + `VITE_PLANNING_MODE=supabase` + `VITE_SERVICES_MODE=supabase` + `VITE_APP_MODE=demo`).

---

## 1. Funcionalidades Conectadas a Supabase (Producción / Reales)

- **Cliente Centralizado (`src/lib/supabaseClient.ts` y `src/lib/env.ts`):**
  - Configurado con `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (clave pública, nunca `service_role`).
  - Modos independientes (`VITE_AUTH_MODE`, `VITE_USERS_MODE`, `VITE_MINISTRIES_MODE`, `VITE_EVENTS_MODE`, `VITE_PLANNING_MODE`, `VITE_SERVICES_MODE`) separados de `VITE_APP_MODE=demo`.
  - Validación de variables requeridas en tiempo de ejecución sin simulación silenciosa ante errores.
- **Autenticación, Registro, Perfil y Administración de Usuarios (`VITE_AUTH_MODE=supabase` & `VITE_USERS_MODE=supabase`):**
  - Registro (`signUp`), inicio de sesión (`signInWithPassword`), recuperación de contraseña, cierre de sesión (`signOut` con protección contra botón Atrás), menú desplegable superior y edición de perfil (`/perfil`).
  - Validación administrativa mediante `vc_validate_user` en `/admin/usuarios`, `/admin/validaciones`, `/admin/permisos` y KPIs reales en `/admin`.
- **Estructura Ministerial Completa (`VITE_MINISTRIES_MODE=supabase`):**
  - Ministerios, subáreas jerárquicas (`buildMinistryAreaTree`), equipos, funciones dinámicas, membresías, solicitudes de ingreso y permisos de liderazgo vía RPCs (`vc_set_ministry_leader`, `vc_set_team_leader`, `vc_add_ministry_member`, `vc_archive_ministry_member`, `vc_set_team_member`, `vc_set_service_role`, `vc_resolve_join_request`).
- **Calendario General y Administración Real de Eventos (`VITE_EVENTS_MODE=supabase`):**
  - Servicio `src/services/supabase/supabaseEventsService.ts` y hook `src/hooks/useSupabaseEvents.ts`.
  - Calendario General (`/calendario`), creación puntual (`vc_create_event`), creación masiva recurrente (`vc_create_recurring_events`), edición/cancelación (`vc_update_event`, `vc_manage_recurring_events`, `vc_cancel_event`), detalle (`/eventos/:id`) con acceso directo a `/planificacion/:id` y lectura estricta de equipos publicados.
- **Planificador Real de Turnos, Borradores y Publicación (`VITE_PLANNING_MODE=supabase`):**
  - Servicio `src/services/supabase/supabasePlanningService.ts`, hook `src/hooks/useSupabasePlanning.ts`, `src/features/scheduling/SupabasePlannerView.tsx` y `src/features/scheduling/SupabasePlannerModals.tsx`.
  - Vistas mensual, semanal, por reunión, día y personalizado; borradores (`vc_create_planning_draft`), requerimientos `1..100` (`vc_save_event_requirement`), candidatos disponibles (`vc_get_available_servers`), advertencias (`vc_get_assignment_warnings`), asignación/retiro (`vc_assign_server`, `vc_remove_assignment`), descarte (`vc_discard_planning_draft`) y publicación por lotes (`vc_publish_planning`), protegiendo estrictamente `assignments.notes`.
- **Experiencia Completa del Servidor (`VITE_SERVICES_MODE=supabase`):**
  - **Calendario personal y confirmaciones (`/mi-calendario`, `/mis-turnos`):** `src/services/supabase/supabasePersonalCalendarService.ts`, `src/hooks/useSupabasePersonalCalendar.ts` y `src/features/calendar/SupabasePersonalCalendarView.tsx` conectados a `vc_get_my_calendar`, `vc_respond_assignment` y `vc_respond_assignments` (1..200 turnos, transaccional), modal de detalle completo, exportación Google Calendar / `.ICS` y control estricto de versiones optimistas.
  - **Ausencias e indisponibilidades recurrentes (`/disponibilidad`):** `src/services/supabase/supabaseAvailabilityService.ts`, `src/hooks/useSupabaseAvailability.ts` y `src/features/availability/SupabaseAvailabilityView.tsx` conectados a `availability`, `organizations.settings` (fecha límite orientativa sin bloqueo), `vc_save_availability`, `vc_cancel_availability`, `vc_save_recurring_availability` y `vc_cancel_recurring_availability`, con alertas no destructivas ante turnos ya asignados.
  - **Reemplazos (`/reemplazos`):** `src/services/supabase/supabaseReplacementsService.ts`, `src/hooks/useSupabaseReplacements.ts` y `src/features/replacements/SupabaseReplacementsView.tsx` conectados a `replacement_requests`, `vc_request_replacement`, `vc_resolve_replacement` y `vc_replace_assignment`, respetando privacidad de motivos y disponibilidad de terceros.
  - **Dashboards y navegación móvil (`/inicio`, `/lider`, `/admin`, barra inferior móvil):** resumen real del próximo turno con hora de llegada destacada, KPIs reales permitidos por RLS y navegación inferior móvil fija (`Inicio`, `Calendario`, `Mis turnos`, `Ausencias`, `Más`).

---

## 2. Módulos Aislados / En Modo Demostración (`VITE_APP_MODE=demo`)

Cuando `VITE_AUTH_MODE=supabase`, los módulos aún no conectados permanecen sin datos ficticios y con sus accesos protegidos o informativos:

- **Notificaciones (`/notificaciones`), configuración operativa editable (`/admin/configuracion`) y auditoría (`/admin/auditoria`).**
- **Pruebas Unitarias (`src/tests/businessRules.test.ts`):** 29 pruebas Vitest cubriendo reglas de negocio, permisos, usuarios, jerarquía ministerial, eventos recurrentes, planificación Etapa 5 y experiencia del servidor Etapa 6 (10 RPCs, DST en `America/Santiago`, recurrencias sin offset UTC, reemplazos y protección de `notes`).

---

## 3. Funcionalidades Pendientes de Conexión Real a Supabase

1. Centro de notificaciones en tiempo real y recordatorios automáticos 48 h.
2. Configuración operativa editable de organización y registro de auditoría en Supabase.
3. Configuración de Google OAuth en Supabase Auth y Supabase Storage para avatares.
