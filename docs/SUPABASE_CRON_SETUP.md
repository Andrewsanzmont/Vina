# Configuración de Supabase Cron y Despliegue en Render — Viña Connect

Guía operativa para configurar el procesamiento automático de recordatorios internos mediante **Supabase Cron (`pg_cron`)**, revisar las protecciones del backend en PostgreSQL y mantener el despliegue productivo de **Viña Connect** (`Andrewsanzmont/Vina`) como **Static Site en Render**.

> **Nota de transparencia técnica:** Este repositorio contiene únicamente el código fuente del frontend React/TypeScript/Vite/PWA. **No existen archivos `.sql` con el código fuente de las funciones RPC, triggers ni políticas RLS dentro del repositorio.** Por esta razón, toda verificación sobre lógica interna de PostgreSQL debe realizarse directamente en el panel SQL / Database Functions del proyecto Supabase antes de considerar la configuración finalizada.

---

## 1. Arquitectura de Notificaciones y Canales

| Canal | Estado actual | Responsable |
| --- | --- | --- |
| **Notificaciones internas** (`notifications`) | Disponibles | Triggers/RPCs de Supabase al publicar, modificar, cancelar o resolver reemplazos; lectura paginada y sondeo cada 60 s en primer plano desde el frontend. |
| **Recordatorios 48 h** (`vina-connect-internal-reminders`) | **Configurado externamente** | **Supabase Cron (`pg_cron`)** ejecutando `SELECT public.vc_process_internal_jobs(100);` cada 5 minutos. El frontend no consulta `cron.job`. |
| **Correos electrónicos operativos** (`vina-email-worker`) | **Motor preparado · Sin producción** | Edge Function `supabase/functions/vina-email-worker/` + Resend (`EMAIL_WORKER_MODE=disabled` por defecto). Pendiente de prueba controlada (`test`), dominio verificado y futura tarea `vina-connect-email-worker`. |
| **Web Push / Realtime** | No habilitado | No implementado en esta etapa. Las preferencias en `/perfil#preferencias` corresponden exclusivamente a `profile_private.notification_preferences` en base de datos. |

---

## 2. Verificación Previa en Supabase (Obligatoria antes de programar Cron)

Debido a que el código SQL de `public.vc_process_internal_jobs` no se encuentra en este repositorio, un administrador de la base de datos **debe inspeccionar la definición real de la función en Supabase** (SQL Editor o Database -> Functions) antes de activar o dar por definitivo el job:

```sql
-- Inspeccionar la definición actual de vc_process_internal_jobs en Supabase
SELECT pg_get_functiondef('public.vc_process_internal_jobs(integer)'::regprocedure);
```

Verifica explícitamente:

1. **Contexto de ejecución y `auth.role()`:** Comprobar si `vc_process_internal_jobs` valida `auth.role()`, `current_user`, `SECURITY DEFINER` o permisos que pudieran fallar o comportarse distinto cuando la invoca el rol interno de `pg_cron` (`postgres` / `supabase_admin` según configuración del proyecto) respecto a llamadas manuales en el SQL Editor.
2. **No modificar ni inventar SQL sin revisión:** No reemplaces ni alteres firmas de RPCs existentes desde supuestos externos. Si la función espera ejecución como `postgres` o `service_role`, confirma cómo ejecuta `pg_cron` en tu proyecto Supabase.
3. **Probar una ejecución controlada manualmente** en el SQL Editor y revisar el resultado antes de depender del cron automático.

---

## 3. Verificación de Duplicados y Registro de `pg_cron`

### Paso A: Comprobar extensiones y trabajos existentes

Antes de crear el job, revisa `cron.job` para asegurarte de **no registrar trabajos duplicados** sobre la misma cola interna:

```sql
-- 1. Verificar trabajos existentes en cron.job
SELECT jobid, jobname, schedule, command, active
FROM cron.job
ORDER BY jobid;
```

Si ya existe algún trabajo antiguo o repetido que invoque `vc_process_internal_jobs`, desactívalo o elimínalo primero para evitar doble procesamiento:

```sql
-- Solo si encontraste un job previo duplicado para la misma cola:
SELECT cron.unschedule('nombre-del-job-duplicado');
```

### Paso B: Registrar el trabajo oficial `vina-connect-internal-reminders`

Programa la ejecución cada **5 minutos** (`*/5 * * * *`) con lote de `100` trabajos internos:

```sql
SELECT cron.schedule(
  'vina-connect-internal-reminders',
  '*/5 * * * *',
  $$SELECT public.vc_process_internal_jobs(100);$$
);
```

### Paso C: Confirmar registro y monitorear ejecuciones

```sql
-- Confirmar que quedó exactamente un job activo con ese nombre
SELECT jobid, jobname, schedule, command, active
FROM cron.job
WHERE jobname = 'vina-connect-internal-reminders';

-- Revisar historial reciente de ejecuciones y posibles errores
SELECT jobid, runid, status, return_message, start_time, end_time
FROM cron.job_run_details
WHERE jobid IN (
  SELECT jobid FROM cron.job WHERE jobname = 'vina-connect-internal-reminders'
)
ORDER BY start_time DESC
LIMIT 20;
```

También puedes contrastar los contadores agregados desde **Notificaciones -> Administración** en la aplicación web (`vc_get_notification_stats`), teniendo en cuenta que esas cifras reflejan trabajos en cola (`pending`, `processing`, `sent`, `failed`, `cancelled`) y no cantidad de avisos leídos (`notifications.is_read`).

---

## 4. Diseño del Recordatorio de 48 Horas y Tolerancia de Sondeo

- **Umbral configurado:** La iglesia (`Iglesia Viña Los Ángeles`, `d305a995-0e4b-4b09-a095-7d02a2a17f01`, zona `America/Santiago`) mantiene `organizations.settings.reminder_hours = 48` en solo lectura desde `/admin/configuracion`.
- **Tolerancia de ~5 minutos:** Dado que `pg_cron` ejecuta `vc_process_internal_jobs(100)` cada 5 minutos (`*/5 * * * *`), un recordatorio programado puede enviarse a la bandeja interna (`notifications`) con una tolerancia natural de hasta **~5 minutos** respecto al instante exacto de las 48 horas previas.
- **Sin temporizadores en el navegador:** El frontend **no** genera recordatorios ni ejecuta `vc_process_internal_jobs` bajo ninguna circunstancia.

---

## 5. Lista de Protecciones de Backend No Verificadas en el Repositorio

Al no estar presentes los scripts SQL de triggers y `vc_process_internal_jobs` en este repo, **no se puede afirmar desde el código cliente** que los siguientes casos borde ya estén cubiertos por el motor SQL. Un administrador debe auditarlos directamente en Supabase:

- [ ] **Turnos o reuniones cancelados:** Verificar que al cancelar una reunión (`events.status = 'cancelled'`) o retirar/cancelar un turno no se disparen recordatorios obsoletos.
- [ ] **Turnos rechazados:** Verificar que los turnos en estado `rejected` quedan excluidos del recordatorio de 48 h.
- [ ] **Edición de horario de reunión o requerimiento:** Verificar si un cambio de `starts_at` / `arrival_at` reprograma o recalcula el trabajo pendiente en cola.
- [ ] **Reemplazos aprobados o ejecutados:** Verificar que quien fue reemplazado deja de recibir el recordatorio y quien asume el turno sí lo recibe (si aún corresponde dentro de la ventana).
- [ ] **Revisiones reemplazadas (`planning_revisions.status = 'superseded'`):** Verificar que los trabajos asociados a borradores o versiones anteriores quedan cancelados.
- [ ] **Usuarios suspendidos o rechazados (`organization_memberships`):** Verificar que cuentas `suspended` o `rejected` no reciben recordatorios ni nuevos avisos operativos.
- [ ] **Miembros archivados de ministerio (`ministry_memberships.status = 'archived'`):** Verificar exclusión en caso de bajas ministeriales posteriores.
- [ ] **Preferencia personal (`profile_private.notification_preferences.reminders_enabled`):** Verificar que `vc_process_internal_jobs` respeta `reminders_enabled = false` sin silenciar notificaciones críticas de asignación, cambio, cancelación o reemplazo.

> El frontend **no implementa parches ni filtros temporales** para suplir reglas de cola de backend.

---

## 6. Worker de Correos (Resend — Solo Backend) y Segunda Tarea Cron Futura

El código del worker ya está preparado en `supabase/functions/vina-email-worker/index.ts` (deshabilitado inicialmente con `EMAIL_WORKER_MODE=disabled`). La guía completa de secretos, pruebas controladas y programación futura de la segunda tarea `vina-connect-email-worker` mediante **Supabase Vault** (cada 5 minutos sin modificar `vina-connect-internal-reminders`) se encuentra en:

- `docs/RESEND_SETUP.md`
- `docs/EMAIL_WORKER_SECURITY.md`

Funciones SQL exclusivas de backend consumidas por el worker (prohibidas en código cliente):

1. `vc_claim_email_jobs(p_limit integer DEFAULT 25)` — reclamado con límite máximo `10` desde el worker.
2. `vc_check_email_job(p_job_id uuid, p_claim_token uuid)` — valida vigencia y preferencias inmediatamente antes de enviar.
3. `vc_finish_email_job(...)` — registra el resultado final (`sent` / `failed` / reintento).

**Regla estricta de secretos:**

- `RESEND_API_KEY`, `EMAIL_WORKER_SECRET` y `SUPABASE_SERVICE_ROLE_KEY` **jamás** deben declararse con prefijo `VITE_` ni agregarse a las variables de entorno del Static Site en Render.
- Deben residir únicamente como secretos privados en **Supabase Edge Functions Secrets** (y **Supabase Vault** para la futura invocación desde `pg_cron`).

---

## 7. Despliegue en Render (Static Site)

**Viña Connect** (`Andrewsanzmont/Vina`) se despliega en Render como un **Static Site** puro generado por Vite (no utiliza un servidor permanente Node/Express en producción).

| Parámetro en Render | Valor |
| --- | --- |
| **Service Type** | Static Site |
| **Repository** | `Andrewsanzmont/Vina` |
| **Build Command** | `bun install --frozen-lockfile && bun run build` |
| **Publish Directory** | `dist` |
| **HTTPS / TLS** | Habilitado automáticamente por Render (obligatorio para registrar Service Worker PWA) |

### Regla de Rewrite SPA (Obligatoria)

En **Render -> Redirects / Rewrites**, configurar:

- **Source:** `/*`
- **Destination:** `/index.html`
- **Action:** `Rewrite`

Esto permite acceder directamente o recargar rutas protegidas y públicas (`/login`, `/inicio`, `/calendario`, `/planificacion/:eventId`, `/notificaciones`, `/admin/configuracion`, etc.) sin recibir `404`.

### Variables de Entorno en Render (Solo `VITE_*` públicas)

Configurar en Render exactamente las claves públicas definidas en `.env.example`:

- `VITE_APP_MODE=demo`
- `VITE_AUTH_MODE=supabase`
- `VITE_USERS_MODE=supabase`
- `VITE_MINISTRIES_MODE=supabase`
- `VITE_EVENTS_MODE=supabase`
- `VITE_PLANNING_MODE=supabase`
- `VITE_SERVICES_MODE=supabase`
- `VITE_SETTINGS_MODE=supabase`
- `VITE_NOTIFICATIONS_MODE=supabase`
- `VITE_SUPABASE_URL=<URL pública de Supabase>`
- `VITE_SUPABASE_PUBLISHABLE_KEY=<clave publishable pública de Supabase>`

### Verificación Post-Despliegue Recomendada

1. Confirmar que `vite.config.ts` mantiene `NetworkOnly` para `*.supabase.co` y rutas `/rest/v1/*`, `/auth/v1/*`, `/storage/v1/*`, `/functions/v1/*` y `/realtime/v1/*`, junto a `cleanupOutdatedCaches: true` y `navigateFallbackDenylist`.
2. Verificar en Chrome DevTools (`Application -> Cache Storage` y `Application -> Service Workers`) que el Service Worker solo almacena el shell estático y fuentes, **sin cachear JSON de usuarios, turnos, notificaciones ni auditoría**.
3. Probar cierre de sesión (`Cerrar sesión`) en escritorio y móvil verificando limpieza de caché React Query (`supabase-*`), `sb-*` y redirección a `/login` con bloqueo de botón Atrás.
4. Confirmar instalación PWA (`manifest.webmanifest` y pantalla offline sin pérdida de sesión al recargar en red activa).
