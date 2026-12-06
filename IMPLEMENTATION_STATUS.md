# Estado de Implementación — Viña Connect

Última actualización: **Etapa 12H.2C — Confirmación de Correo, Recuperación y Cambio Seguro de Contraseña en Supabase Auth** (`VITE_AUTH_MODE=supabase` + `VITE_USERS_MODE=supabase` + `VITE_MINISTRIES_MODE=supabase` + `VITE_EVENTS_MODE=supabase` + `VITE_PLANNING_MODE=supabase` + `VITE_SERVICES_MODE=supabase` + `VITE_SETTINGS_MODE=supabase` + `VITE_NOTIFICATIONS_MODE=supabase` + `VITE_APP_MODE=demo`).

---

## 1. Funcionalidades Conectadas a Supabase (Producción / Reales)

- **Cliente Centralizado (`src/lib/supabaseClient.ts` y `src/lib/env.ts`):**
  - Configurado con `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (clave pública, nunca `service_role`).
  - Modos independientes (`VITE_AUTH_MODE`, `VITE_USERS_MODE`, `VITE_MINISTRIES_MODE`, `VITE_EVENTS_MODE`, `VITE_PLANNING_MODE`, `VITE_SERVICES_MODE`, `VITE_SETTINGS_MODE`, `VITE_NOTIFICATIONS_MODE`) separados de `VITE_APP_MODE=demo`.
  - Validación de variables requeridas en tiempo de ejecución sin simulación silenciosa ante errores.
- **Autenticación, Registro, Confirmación, Recuperación, Google OAuth, Perfil y Administración de Usuarios (`VITE_AUTH_MODE=supabase` & `VITE_USERS_MODE=supabase`):**
  - Registro (`signUp` con redirección dinámica a `/login`), **reenvío de confirmación** (`auth.resend({ type: 'signup' })` con espera de 60 s en `/registro` y `/verify-email`), inicio de sesión con correo/contraseña (`signInWithPassword`, manteniendo compatibilidad con contraseñas existentes <8 caracteres), **inicio de sesión real con Google OAuth** (`signInWithGoogleOAuth` con redirección dinámica a `${window.location.origin}/login` y `prompt: 'select_account'`), **recuperación y restablecimiento seguro de contraseña** (`/forgot-password`, `/recuperar`, `/restablecer-contrasena`, `/reset-password` exigiendo sesión `PASSWORD_RECOVERY` real y cerrando la sesión temporal al guardar), cierre de sesión (`signOut` con limpieza de caché React Query y protección contra botón Atrás), menú desplegable superior y edición de perfil/preferencias/seguridad (`/perfil#seguridad` con soporte de cambio seguro y código de reautenticación de 8 dígitos `reauthenticate()` + alta de contraseña para cuentas Google-only). Documentado en `docs/AUTH_PASSWORD_RECOVERY.md` y `docs/GOOGLE_OAUTH_SETUP.md`.
  - Tras cualquier retorno OAuth, `loadAuthenticatedUserState()` valida `profiles`, `profile_private`, `organization_memberships` y `permission_assignments` (solo si `status === 'active'`) sin confiar en `user_metadata` y redirige según el estado real (`pending`, `active`, `suspended`, `rejected`, `no_membership`).
  - Validación administrativa mediante `vc_validate_user` en `/admin/usuarios`, `/admin/validaciones`, `/admin/permisos` y KPIs reales en `/admin`.
- **Estructura Ministerial Completa (`VITE_MINISTRIES_MODE=supabase`):**
  - Ministerios, subáreas jerárquicas (`buildMinistryAreaTree`), equipos, funciones dinámicas, membresías, solicitudes de ingreso y permisos de liderazgo vía RPCs (`vc_set_ministry_leader`, `vc_set_team_leader`, `vc_add_ministry_member`, `vc_archive_ministry_member`, `vc_set_team_member`, `vc_set_service_role`, `vc_resolve_join_request`).
- **Calendario General y Administración Real de Eventos (`VITE_EVENTS_MODE=supabase`):**
  - Servicio `src/services/supabase/supabaseEventsService.ts` y hook `src/hooks/useSupabaseEvents.ts`.
  - Calendario General (`/calendario`), creación puntual (`vc_create_event`), creación masiva recurrente (`vc_create_recurring_events`), edición/cancelación (`vc_update_event`, `vc_manage_recurring_events`, `vc_cancel_event`), detalle (`/eventos/:id`) con acceso directo a `/planificacion/:id` y lectura estricta de equipos publicados.
- **Planificador Real de Turnos, Borradores y Publicación (`VITE_PLANNING_MODE=supabase`):**
  - Servicio `src/services/supabase/supabasePlanningService.ts`, hook `src/hooks/useSupabasePlanning.ts`, `src/features/scheduling/SupabasePlannerView.tsx` y `src/features/scheduling/SupabasePlannerModals.tsx`.
  - Vistas mensual, semanal, por reunión, día y personalizado; borradores (`vc_create_planning_draft`), requerimientos `1..100` (`vc_save_event_requirement`), candidatos disponibles (`vc_get_available_servers`), advertencias (`vc_get_assignment_warnings`), asignación/retiro (`vc_assign_server`, `vc_remove_assignment`), descarte (`vc_discard_planning_draft`) y publicación por lotes (`vc_publish_planning`), protegiendo estrictamente `assignments.notes` y mostrando umbrales referenciales reales desde `organizations.settings`.
- **Experiencia Completa del Servidor (`VITE_SERVICES_MODE=supabase`):**
  - **Calendario personal y confirmaciones (`/mi-calendario`, `/mis-turnos`):** `src/services/supabase/supabasePersonalCalendarService.ts`, `src/hooks/useSupabasePersonalCalendar.ts` y `src/features/calendar/SupabasePersonalCalendarView.tsx` conectados a `vc_get_my_calendar`, `vc_respond_assignment` y `vc_respond_assignments` (1..200 turnos, transaccional), modal de detalle completo, exportación Google Calendar / `.ICS` y control estricto de versiones optimistas.
  - **Ausencias e indisponibilidades recurrentes (`/disponibilidad`):** `src/services/supabase/supabaseAvailabilityService.ts`, `src/hooks/useSupabaseAvailability.ts` y `src/features/availability/SupabaseAvailabilityView.tsx` conectados a `availability`, `organizations.settings` (fecha límite orientativa sin bloqueo), `vc_save_availability`, `vc_cancel_availability`, `vc_save_recurring_availability` y `vc_cancel_recurring_availability`, con alertas no destructivas ante turnos ya asignados.
  - **Reemplazos (`/reemplazos`):** `src/services/supabase/supabaseReplacementsService.ts`, `src/hooks/useSupabaseReplacements.ts` y `src/features/replacements/SupabaseReplacementsView.tsx` conectados a `replacement_requests`, `vc_request_replacement`, `vc_resolve_replacement` y `vc_replace_assignment`, respetando privacidad de motivos y disponibilidad de terceros.
- **Configuración General, Compatibilidades, Notificaciones, Auditoría y Preparación Cron (`VITE_SETTINGS_MODE=supabase` & `VITE_NOTIFICATIONS_MODE=supabase`):**
  - **Configuración general y compatibilidades (`/admin/configuracion`):** `organizations` (`vc_update_settings`), `role_compatibility` (`vc_set_role_compatibility`, sin `DELETE`) y referencia a `docs/SUPABASE_CRON_SETUP.md`.
  - **Centro de notificaciones y campana (`/notificaciones` y encabezado):** `notifications`, vista previa de 5 elementos, marcado de lectura, rutas seguras (`action_url`), sondeo cada 60 s con visibilidad, estado explícito por canal (*Notificaciones internas disponibles*, *Recordatorios 48 h en Cron externo* y *Correos electrónicos: motor preparado en backend pendiente de autorización*) y contadores de cola (`vc_get_notification_stats`).
  - **Historial de auditoría (`/admin/auditoria`):** `audit_logs` en solo lectura sin exponer `old_values`, `new_values` ni `metadata`.
  - **Supabase Cron de recordatorios (`docs/SUPABASE_CRON_SETUP.md`):** tarea `vina-connect-internal-reminders` configurada y verificada externamente cada 5 minutos ejecutando `vc_process_internal_jobs(100)`.
  - **Motor de correos transaccionales (`supabase/functions/vina-email-worker/`):** Edge Function Deno con autenticación `x-worker-secret` en tiempo constante, modos `disabled` (predeterminado), `test` (datos sintéticos hacia `EMAIL_TEST_RECIPIENT` con `onboarding@resend.dev` sin tocar `notification_jobs`) y `production` (`vc_claim_email_jobs`, `vc_check_email_job`, `vc_finish_email_job` + `Idempotency-Key` en Resend). Plantillas HTML responsive + texto plano en `America/Santiago` con escape estricto (`docs/RESEND_SETUP.md` y `docs/EMAIL_WORKER_SECURITY.md`).
- **PWA, Aislamiento de Caché y Optimización de Bundle:**
  - `vite.config.ts` configurado con `cleanupOutdatedCaches: true`, `navigateFallbackDenylist` y rutas `NetworkOnly` para `*.supabase.co`, `/rest|auth|storage|functions|realtime/v1/*`, `accounts.google.com` y `oauth2.googleapis.com`.
  - `logout()` en `PlatformContext.tsx` limpia consultas `supabase-*` de React Query junto con `supabase.auth.signOut()`.
  - `React.lazy` + `Suspense` en `src/App.tsx`, chunk separado `supabase` e importación dinámica de `exportUtils` en el planificador.

---

## 2. Entorno Demostración y Cobertura de Pruebas

- `VITE_APP_MODE=demo` permanece disponible únicamente cuando `VITE_AUTH_MODE=demo` para pruebas locales sin Supabase (`localStorage`). En sesiones Supabase nunca se consultan repositorios demo.
- **Pruebas Unitarias (`src/tests/businessRules.test.ts`, `src/tests/emailWorker.test.ts`, `src/tests/googleOAuth.test.ts`, `src/tests/publicLegalPages.test.ts` y `src/tests/passwordRecoveryAuth.test.ts`):** pruebas Vitest con mocks cubriendo reglas de negocio, fronteras de seguridad frontend/PWA, motor de correos Resend, Google OAuth, identidad pública institucional, confirmación de correo, recuperación de contraseña, restablecimiento seguro y reautenticación OTP de 8 dígitos.

---

## 3. Funcionalidades Pendientes de Despliegue / Autorización Externa

1. Agregar `https://vina-2.onrender.com/restablecer-contrasena` y `https://vina-2.onrender.com/reset-password` a **Supabase -> Authentication -> URL Configuration -> Redirect URLs** y ejecutar la verificación manual en entorno real (`docs/AUTH_PASSWORD_RECOVERY.md`).
2. Verificación real interactiva de Google OAuth en `https://vina-2.onrender.com/login` (cuenta nueva, cuenta existente, cancelación) y revisión del trigger SQL en `auth.users` (`docs/GOOGLE_OAUTH_SETUP.md`).
3. Despliegue manual de `vina-email-worker`, configuración de secretos en Supabase y prueba controlada en `EMAIL_WORKER_MODE=test` (`docs/RESEND_SETUP.md`).
4. Verificación futura del dominio institucional en Resend / SMTP personalizado, activación expresa de `EMAIL_WORKER_MODE=production` y programación de `vina-connect-email-worker` vía Supabase Vault.
5. Notificaciones Push nativas del navegador (Web Push / FCM), suscripción Supabase Realtime y subida de avatares a Supabase Storage.
