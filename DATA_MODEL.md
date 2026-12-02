# Modelo de Datos de Viña Connect (PostgreSQL / Supabase)

Todas las entidades definidas en `src/types/domain.ts` utilizan identificadores `uuid`, campos en `snake_case` y marcas temporales `timestamptz` en PostgreSQL.

> **Estado actual (Integración progresiva híbrida):**
> - `VITE_AUTH_MODE=supabase`: Las tablas reales de autenticación, perfil, membresía y permisos (`profiles`, `profile_private`, `organization_memberships`, `permission_assignments`) se consultan y actualizan directamente en **Supabase**.
> - `VITE_USERS_MODE=supabase`: La administración real de usuarios, validaciones (`vc_validate_user`) y consulta de permisos (`/admin/usuarios`, `/admin/validaciones`, `/admin/permisos` y KPIs del panel) operan exclusivamente contra **Supabase**, sin datos ficticios.
> - `VITE_APP_MODE=demo`: Los demás módulos operativos (ministerios, eventos, planificación, disponibilidad, reemplazos, notificaciones y auditoría) permanecen en el repositorio de demostración local (`localStorage`).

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
| `notification_preferences` | `jsonb` | Preferencias (`in_app`, `email_summary`, `reminder_48h`) editables en `/perfil`. |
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
| `permission` | `text` (`organization_admin` \| `ministry_leader` \| `team_leader`) | Permiso real. Un servidor común validado puede no tener filas aquí. |
| `created_at` | `timestamptz` | Fecha de asignación. |

---

## 3. Convenciones Temporales (Módulos Operativos)

- **Instantes absolutos (`timestamptz`):** `starts_at_utc`, `ends_at_utc`, `arrival_at_utc`, `rehearsal_at_utc`, `preparation_at_utc`, `published_at`, `confirmed_at`, `rejected_at`, `scheduled_for_utc`, `created_at`, `updated_at`.
- **Fecha calendario local (`date`):** `date_local`, `start_date_local`, `end_date_local` en formato `YYYY-MM-DD` (sin desplazamiento UTC).
- **Hora local institucional (`time` / `text` `HH:mm`):** `start_time_local`, `end_time_local`, `arrival_time_local`, garantizando que una reunión recurrente mantenga su hora local en `America/Santiago` tras cambios de horario de verano/invierno.

---

## 4. Entidades Aún en Modo Demostración (`VITE_APP_MODE=demo`)

Las siguientes entidades siguen operando en memoria/localStorage dentro de `demoRepository.ts` hasta su fase de conexión dedicada (la base de datos Supabase ya contiene las 26 tablas correspondientes):

- **Organización y administración operativa:** `organizations`, `audit_logs`.
- **Ministerios y equipos:** `ministries`, `ministry_areas`, `teams`, `service_roles`, `ministry_memberships`, `team_memberships`, `user_service_roles`, `ministry_join_requests`.
- **Eventos y recurrencia:** `event_series`, `events`, `event_ministries`, `event_requirements`.
- **Planificación, disponibilidad y reemplazos:** `assignments`, `planning_revisions`, `publication_batches`, `availabilities`, `role_compatibilities`, `replacement_requests`.
- **Notificaciones y correos:** `notifications`, `scheduled_reminder_jobs`, `email_queue_items`.
