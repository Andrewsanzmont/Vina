# Modelo de Datos de Viña Connect (PostgreSQL / Supabase)

Todas las entidades definidas en `src/types/domain.ts` utilizan identificadores `uuid`, campos en `snake_case` y marcas temporales `timestamptz` en PostgreSQL.

> **Estado actual (Integración progresiva completa — Etapa 8):**
> - `VITE_AUTH_MODE=supabase`: Las tablas reales de autenticación, perfil, membresía y permisos (`profiles`, `profile_private`, `organization_memberships`, `permission_assignments`) se consultan y actualizan directamente en **Supabase**.
> - `VITE_USERS_MODE=supabase`: La administración real de usuarios, validaciones (`vc_validate_user`) y consulta de permisos (`/admin/usuarios`, `/admin/validaciones`, `/admin/permisos` y KPIs del panel) operan exclusivamente contra **Supabase**, sin datos ficticios.
> - `VITE_MINISTRIES_MODE=supabase`: Toda la estructura ministerial (`ministries`, `ministry_areas`, `teams`, `service_roles`, `ministry_memberships`, `team_memberships`, `user_service_roles`, `ministry_join_requests` y asignaciones de liderazgo vía RPCs `vc_*`) opera directamente contra **Supabase**, sin datos ficticios.
> - `VITE_EVENTS_MODE=supabase`: El calendario general (`/calendario`), administración de reuniones (`/eventos`, `/eventos/nuevo`, `/eventos/recurrentes`, `/eventos/:id`) y próximas reuniones en dashboards operan directamente contra **Supabase** vía funciones RPC `vc_*`, mostrando en lectura solo equipos pertenecientes a `planning_revisions.status = 'published'` y sin consultar columnas privadas como `assignments.notes`.
> - `VITE_PLANNING_MODE=supabase`: El planificador de turnos (`/planificacion`, `/planificacion/:eventId`), borradores, requerimientos por reunión, asignación manual cupo por cupo, advertencias de sobrecarga y publicación de lotes operan directamente contra **Supabase** vía las 8 funciones RPC `vc_*`, protegiendo estrictamente `assignments.notes`.
> - `VITE_SERVICES_MODE=supabase`: La experiencia completa del servidor (`/mi-calendario`, `/mis-turnos`, `/disponibilidad`, `/reemplazos` y resúmenes en `/inicio`, `/lider`, `/admin`) opera directamente contra **Supabase** vía 10 funciones RPC `vc_*`, sin exponer `assignments.notes`, indisponibilidad privada de terceros ni motivos privados de reemplazo a usuarios no autorizados.
> - `VITE_SETTINGS_MODE=supabase`: Configuración general editable (`organizations`, `vc_update_settings`), reglas de compatibilidad (`role_compatibility`, `vc_set_role_compatibility`), preferencias privadas extendidas (`profile_private.notification_preferences`) e historial administrativo en solo lectura (`audit_logs`) operan directamente contra **Supabase**.
> - `VITE_NOTIFICATIONS_MODE=supabase`: Campana superior con sondeo cada 60 s, centro `/notificaciones`, marcado de lectura (`is_read`, `read_at`), validación de rutas seguras (`action_url`), estadísticas de cola (`vc_get_notification_stats`) y documentación operativa para Supabase Cron (`docs/SUPABASE_CRON_SETUP.md`) operan sin consultar `notification_jobs` ni cachear respuestas en PWA.
> - `VITE_APP_MODE=demo`: Mantiene únicamente compatibilidad para sesiones pure-demo (`VITE_AUTH_MODE=demo`) usando `localStorage`. En sesiones reales (`VITE_AUTH_MODE=supabase`) nunca se utilizan datos ni repositorios de demostración.

---

## 1. Organización Principal Conectada

- **Identificador (`organization_id`):** `d305a995-0e4b-4b09-a095-7d02a2a17f01`
- **Nombre:** Iglesia Viña Los Ángeles
- **Zona horaria:** `America/Santiago`

---

## 2. Tablas Reales Conectadas a Supabase (Autenticación, Perfil y Permisos)

### `profiles` (Perfil público básico)
| Columna | Tipo | Uso en Frontend |
| --- | --- | --- |
| `id` | `uuid` (PK, `auth.users.id`) | Identificador del usuario autenticado. |
| `full_name` | `text` | Nombre completo (lectura y edición en `/perfil`; creado vía trigger al registrarse). |
| `avatar_url` | `text` (nullable) | URL externa `http://`/`https://` del avatar (lectura y edición en `/perfil`). |
| `created_at` | `timestamptz` | Fecha de creación del perfil. |
| `updated_at` | `timestamptz` | Actualizado al modificar nombre o avatar. |

> **Nota de esquema real:** No existe columna `role`, `email`, `phone` ni `account_status` en `profiles`.

### `profile_private` (Datos privados y preferencias del usuario)
| Columna | Tipo | Uso en Frontend |
| --- | --- | --- |
| `user_id` | `uuid` (PK/FK -> `auth.users.id`) | Clave de consulta/actualización del usuario autenticado. |
| `email` | `text` | Solo lectura de respaldo; el correo principal proviene de `Supabase Auth` (`user.email`) y no se modifica directamente en esta tabla. |
| `theme_preference` | `text` (`system` \| `light` \| `dark`) | Sincroniza el tema visual de la app y se edita en `/perfil`. |
| `notification_preferences` | `jsonb` | Preferencias personales (`email_enabled`, `reminders_enabled`, preservando cualquier otra clave existente en el JSON) editables en `/perfil#preferencias`. |
| `updated_at` | `timestamptz` | Marca de actualización al guardar preferencias. |

### `organization_memberships` (Validación de membresía en la iglesia)
| Columna | Tipo | Uso en Frontend |
| --- | --- | --- |
| `organization_id` | `uuid` | Filtrado por `d305a995-0e4b-4b09-a095-7d02a2a17f01`. |
| `user_id` | `uuid` | Filtrado por el `id` del usuario autenticado. |
| `status` | `text` (`pending` \| `active` \| `suspended` \| `rejected`) | Controla el acceso (`active` permite entrar; `pending`, `suspended`, `rejected` o sin fila bloquean con su pantalla dedicada). |
| `validated_at` | `timestamptz` (nullable) | Marca temporal de validación administrativa. |
| `validated_by` | `uuid` (nullable) | Administrador que validó la membresía. |
| `created_at` | `timestamptz` | Fecha de creación (generada automáticamente en `pending` por trigger de registro). |

### `permission_assignments` (Permisos reales acumulables)
| Columna | Tipo | Uso en Frontend |
| --- | --- | --- |
| `id` | `uuid` (PK) | Identificador del permiso asignado. |
| `organization_id` | `uuid` | Filtrado por `d305a995-0e4b-4b09-a095-7d02a2a17f01`. |
| `user_id` | `uuid` | Consultado **únicamente** cuando `organization_memberships.status === 'active'`. |
| `ministry_id` | `uuid` (nullable) | Alcance de ministerio (para `ministry_leader` o `team_leader`). |
| `team_id` | `uuid` (nullable) | Alcance de equipo (para `team_leader`). |
| `permission` | `text` (`organization_admin` \| `ministry_leader` \| `team_leader`) | Permiso real. Se administra exclusivamente mediante funciones RPC (`vc_set_ministry_leader`, `vc_set_team_leader`). |
| `created_at` | `timestamptz` | Fecha de asignación. |

---

## 3. Tablas Reales Conectadas a Supabase (Estructura Ministerial — Etapa 3)

En escrituras directas (`INSERT` / `UPDATE`) sobre estas tablas, PostgreSQL administra `created_at` y `updated_at` automáticamente (el frontend **nunca** envía timestamps manuales).

- **`ministries`**: `id`, `organization_id`, `name`, `description`, `icon`, `color`, `status` (`active` | `archived`), `created_at`, `updated_at`.
- **`ministry_areas`**: `id`, `ministry_id`, `parent_area_id` (jerarquía recursiva multi-nivel validada contra ciclos), `name`, `description`, `status` (`active` | `archived`), `created_at`.
- **`teams`**: `id`, `ministry_id`, `area_id` (opcional), `name`, `description`, `status` (`active` | `archived`), `created_at`.
- **`service_roles`**: `id`, `ministry_id`, `area_id` (opcional), `name`, `description`, `status` (`active` | `archived`), `created_at` (sin columnas `team_id` ni `default_arrival_minutes_before`).
- **`ministry_memberships`**: `ministry_id`, `organization_id`, `user_id`, `status` (`active` | `archived`), `created_at`.
- **`team_memberships`**: `team_id`, `ministry_id`, `user_id`, `status` (`active` | `archived`), `created_at`.
- **`user_service_roles`**: `service_role_id`, `ministry_id`, `user_id`, `status` (`active` | `archived`), `created_at`.
- **`ministry_join_requests`**: `id`, `organization_id`, `ministry_id`, `user_id`, `status` (`pending` | `approved` | `rejected` | `cancelled`), `created_at`, `resolved_at`, `resolved_by`.

---

## 4. Tablas Reales Conectadas a Supabase (Eventos, Calendario y Lectura Publicada — Etapa 4)

Todas las escrituras sobre eventos se realizan exclusivamente mediante funciones RPC (`vc_create_event`, `vc_create_recurring_events`, `vc_update_event`, `vc_manage_recurring_events`, `vc_cancel_event`) sin `INSERT`/`UPDATE`/`DELETE` directos desde frontend:

- **`events`**: `id`, `organization_id`, `series_id`, `recurrence_key`, `name`, `event_type` (texto libre), `description`, `location`, `instructions`, `starts_at`, `ends_at`, `arrival_at`, `rehearsal_starts_at`, `rehearsal_ends_at`, `status` (`scheduled` | `cancelled` | `completed`), `created_by`, `created_at`, `updated_at`.
- **`event_series`**: `id`, `organization_id`, `name`, `description`, `start_date`, `end_date`, `timezone`, `recurrence_rule`, `meeting_times`, `exceptions`, `duration_minutes`, `location`, `instructions`, `status` (`active` | `archived`), `created_by`, `created_at`, `updated_at`.
- **`event_ministries`**: `id`, `organization_id`, `event_id`, `ministry_id`, `arrival_at`, `preparation_starts_at`, `rehearsal_starts_at`, `rehearsal_ends_at`, `instructions`, `status` (`active` | `cancelled`), `created_at`, `updated_at`.
- **Lectura pública de equipos publicados (solo lectura):**
  - `planning_revisions` filtrado por `status = 'published'` (nunca borradores).
  - `assignments` proyectado explícitamente sin `select('*')` ni columna privada `notes` (`id, planning_revision_id, event_requirement_id, event_id, ministry_id, service_role_id, user_id, slot_number, arrival_at, starts_at, ends_at, status, version`) y filtrado por `status IN ('pending', 'confirmed', 'replacement_requested')`.
  - `event_requirements`: `id`, `event_id`, `ministry_id`, `service_role_id`, `team_id`, `required_count` (solo lectura para resolver equipo en detalle).

---

## 5. Tablas Reales Conectadas a Supabase (Planificador de Turnos — Etapa 5)

Todas las operaciones de creación, edición, asignación, descarte y publicación pasan exclusivamente por funciones RPC (`vc_create_planning_draft`, `vc_save_event_requirement`, `vc_get_available_servers`, `vc_get_assignment_warnings`, `vc_assign_server`, `vc_remove_assignment`, `vc_discard_planning_draft`, `vc_publish_planning`):

- **`planning_revisions`**: `id`, `organization_id`, `event_id`, `ministry_id`, `version`, `status` (`draft` | `published` | `superseded` | `cancelled`), `publication_batch_id`, `created_by`, `published_by`, `published_at`, `created_at`, `updated_at`.
- **`event_requirements`**: `id`, `planning_revision_id`, `event_id`, `ministry_id`, `service_role_id`, `team_id`, `required_count`, `arrival_at`, `starts_at`, `ends_at`, `instructions`, `created_at`, `updated_at`.
- **`assignments`** (proyección segura sin `select('*')` ni `notes`): `id`, `organization_id`, `planning_revision_id`, `event_requirement_id`, `event_id`, `ministry_id`, `service_role_id`, `user_id`, `slot_number`, `arrival_at`, `starts_at`, `ends_at`, `status`, `responded_at`, `response_note`, `version`, `published_at`, `created_at`, `updated_at`.
- **`publication_batches`**: `id`, `organization_id`, `ministry_id`, `period_start`, `period_end`, `published_by`, `published_at`, `status`.

---

## 6. Tablas Reales Conectadas a Supabase (Experiencia del Servidor — Etapa 6)

Todas las operaciones de respuesta a turnos, ausencias y reemplazos se ejecutan exclusivamente mediante funciones RPC (`vc_get_my_calendar`, `vc_respond_assignment`, `vc_respond_assignments`, `vc_save_availability`, `vc_cancel_availability`, `vc_save_recurring_availability`, `vc_cancel_recurring_availability`, `vc_request_replacement`, `vc_resolve_replacement`, `vc_replace_assignment`):

- **`availability`** (nombre singular en Supabase): `id`, `organization_id`, `user_id`, `starts_at`, `ends_at`, `all_day`, `timezone`, `is_recurring`, `recurrence_rule`, `recurrence_until`, `recurrence_group_id`, `recurrence_pattern`, `status` (`active` | `cancelled`), `created_at`, `updated_at`. Representa períodos de **indisponibilidad** propios del servidor autenticado.
- **`organizations` (lectura de parámetros):** `id`, `settings` (`availability_deadline_day` usado únicamente como referencia visual orientativa).
- **`replacement_requests`**: `id`, `assignment_id`, `requested_by`, `proposed_user_id`, `replacement_assignment_id`, `reason` (visible solo al solicitante y líderes/admins autorizados), `status` (`pending` | `approved` | `rejected` | `cancelled` | `completed`), `resolved_by`, `resolution_notes`, `created_at`, `resolved_at`, `updated_at`.

---

## 7. Tablas Reales Conectadas a Supabase (Configuración, Notificaciones y Auditoría — Etapa 7)

- **`organizations`**: `id`, `name`, `description`, `logo_url`, `timezone`, `settings` (`availability_deadline_day`, `monthly_turn_warning`, `consecutive_weeks_warning`, `reminder_hours`, `warn_double_meeting`), `created_at`, `updated_at`. Las modificaciones operativas se ejecutan exclusivamente mediante `vc_update_settings` (sin alterar `reminder_hours`, `name`, `logo_url` ni `timezone`).
- **`role_compatibility`**: `id`, `organization_id`, `ministry_a_id`, `ministry_b_id`, `role_a_id`, `role_b_id`, `is_compatible`, `description`, `created_by`, `created_at`, `updated_at`. Toda creación/edición se realiza exclusivamente mediante `vc_set_role_compatibility` (nunca `DELETE`).
- **`notifications`**: `id`, `organization_id`, `user_id`, `type`, `title`, `message`, `action_url`, `event_id`, `assignment_id`, `ministry_id`, `metadata`, `is_read`, `read_at`, `deduplication_key`, `created_at`. El frontend únicamente consulta las propias y actualiza `is_read` y `read_at`.
- **`audit_logs` (solo lectura admin):** proyección segura `id, organization_id, actor_user_id, ministry_id, action, entity_type, entity_id, description, created_at` (excluyendo `old_values`, `new_values` y `metadata` en el listado principal).
- **Estadísticas agregadas de notificaciones (solo admin):** consultadas exclusivamente mediante `vc_get_notification_stats(p_organization_id)` sin consultar directamente `notification_jobs`.
- **RPCs exclusivas de backend (nunca invocadas desde frontend):** `vc_claim_email_jobs`, `vc_check_email_job`, `vc_finish_email_job`, `vc_process_internal_jobs`. En `supabase/functions/vina-email-worker/` el backend ya implementa el consumidor seguro con modos `disabled` (predeterminado), `test` (datos sintéticos hacia `EMAIL_TEST_RECIPIENT`) y `production` (pendiente de autorización y dominio verificado).

---

## 8. Convenciones Temporales

- **Instantes absolutos (`timestamptz`):** `starts_at`, `ends_at`, `arrival_at`, `rehearsal_starts_at`, `rehearsal_ends_at` convertidos entre UTC y `America/Santiago` respetando cambios de horario de verano (`UTC-3`) e invierno (`UTC-4`).
- **Ausencias de día completo:** se almacenan con inicio a las `00:00:00` local de `America/Santiago` del primer día y término exclusivo a las `00:00:00` local del día posterior al último día.
- **Recurrencias de ausencia (`vc_save_recurring_availability`):** `p_local_start` / `p_local_end` en formato local `YYYY-MM-DDTHH:mm:ss` sin offset UTC ni sufijo `Z`.
- **Fechas y horarios de series de eventos:** `start_date`, `end_date`, `exceptions` (`YYYY-MM-DD`) y `meeting_times` (`HH:mm:ss`).
- **Filtros de auditoría (`audit_logs`):** límites diarios en `America/Santiago` desde `00:00` local del día inicial hasta `< 00:00` local del día posterior al día final.

---

## 9. Capacidades Pendientes de Activación / Infraestructura Externa

Las siguientes capacidades permanecen claramente identificadas en la interfaz y documentación:

- **Despacho productivo de correos (Resend + Edge Function `vina-email-worker`):** Código implementado y deshabilitado por defecto (`EMAIL_WORKER_MODE=disabled`), pendiente de pruebas controladas (`EMAIL_WORKER_MODE=test`), verificación del dominio institucional en Resend, programación futura del cron `vina-connect-email-worker` mediante Supabase Vault (`docs/RESEND_SETUP.md`) y autorización expresa de producción.
- **Notificaciones Push nativas** del navegador/dispositivo y suscripción **Supabase Realtime** (actualmente se usa sondeo cada 60 s con control de visibilidad).
- **Google OAuth en Supabase Auth:** conectado vía `signInWithOAuth({ provider: 'google' })` respetando `profiles`, `profile_private`, `organization_memberships` y `permission_assignments` sin duplicar filas desde frontend (`docs/GOOGLE_OAUTH_SETUP.md`).
- **Subida de avatares a Supabase Storage:** actualmente `profiles.avatar_url` acepta URL externa `http://`/`https://` o URL entregada por el proveedor al crearse el perfil.
