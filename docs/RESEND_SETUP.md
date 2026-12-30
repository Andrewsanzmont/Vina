# Configuración de Resend y Edge Function (`vina-email-worker`) — Viña Connect

Guía paso a paso para configurar el motor de correos electrónicos transaccionales de **Viña Connect** mediante **Supabase Edge Functions** y **Resend**, comenzando por un entorno de pruebas controlado (`EMAIL_WORKER_MODE=test`) antes de autorizar cualquier envío en producción.

> **Estado actual (ETAPA 13G.12):**
> - Plataforma publicada en `https://vinaconnect.cl` (**cPanelHost Chile**, despliegue automático vía GitHub Actions + FTPS).
> - Dominio verificado en Resend según configuración documentada: `notificaciones.vinaconnect.cl`.
> - Remitente institucional configurado: `Viña Connect <turnos@notificaciones.vinaconnect.cl>`.
> - Edge Function `vina-email-worker` desplegada en Supabase.
> - **Modo actual:** `EMAIL_WORKER_MODE=disabled` (no hay envíos automáticos reales activados).
> - **Plantillas:** 12 plantillas transaccionales institucionales implementadas.

---

## 1. Arquitectura de Correo Transaccional

```text
Frontend (https://vinaconnect.cl — cPanelHost Chile, público)
   └─► Supabase (PostgreSQL + RLS + RPCs)
          └─► notification_jobs (cola interna gestionada por SQL)
                 └─► Edge Function: vina-email-worker (backend privado)
                        ├─► vc_claim_email_jobs(p_limit => 10)  [enriquece payloads reales]
                        ├─► vc_check_email_job(p_job_id, p_claim_token)  [usa vc_private.can_deliver_job]
                        ├─► Resend API (HTTPS + Idempotency-Key)
                        └─► vc_finish_email_job(...)
```

---

## 2. Cuenta en Resend y API Key Limitada

1. En el panel de [Resend](https://resend.com), verifica el estado `Verified` del dominio institucional `notificaciones.vinaconnect.cl`.
2. Crea o revisa la API Key en **API Keys -> Create API Key** con permisos mínimos:
   - **Permission:** **Sending access** (solo envío; nunca `Full access`).
   - **Domain:** restringida a `notificaciones.vinaconnect.cl` para operación controlada.
3. Guarda la API Key exclusivamente en **Supabase Edge Function Secrets**. **Nunca** la subas a GitHub, `.env.example`, `vite.config.ts` ni variables `VITE_*`.

---

## 3. Secretos Privados en Supabase Edge Functions

Configura los secretos exclusivamente en **Supabase Edge Function Secrets** (mediante CLI o el panel *Edge Functions -> Secrets*):

```bash
# 1. Mantener deshabilitado hasta autorizar pruebas o producción
supabase secrets set EMAIL_WORKER_MODE="disabled"

# 2. Credencial privada de Resend (Sending access)
supabase secrets set RESEND_API_KEY="<tu-api-key-de-resend>"

# 3. Remitente institucional del dominio verificado
supabase secrets set EMAIL_FROM="Viña Connect <turnos@notificaciones.vinaconnect.cl>"

# 4. Correo autorizado para pruebas controladas (EMAIL_WORKER_MODE=test)
supabase secrets set EMAIL_TEST_RECIPIENT="<correo-autorizado-de-pruebas>"

# 5. Secreto privado exclusivo para invocar la Edge Function
supabase secrets set EMAIL_WORKER_SECRET="<secreto-aleatorio-de-32-bytes>"

# 6. URL pública HTTPS de producción (sin localhost)
supabase secrets set APP_PUBLIC_URL="https://vinaconnect.cl"
```

> **Nota sobre credenciales de Supabase:** `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` son provistas automáticamente por el runtime de Supabase Edge Functions. Nunca las expongas en frontend.

---

## 4. Desplegar / Actualizar la Edge Function `vina-email-worker`

Cuando necesites subir cambios en `supabase/functions/`:

```bash
supabase functions deploy vina-email-worker --no-verify-jwt
```

> **¿Por qué `--no-verify-jwt`?** Permite invocar la función desde **Supabase Cron (`pg_cron` + `pg_net`)** sin depender de un JWT de sesión de usuario. La seguridad recae obligatoriamente en el encabezado privado `x-worker-secret` validado en tiempo constante con `EMAIL_WORKER_SECRET`. Consulta `docs/EMAIL_WORKER_SECURITY.md`.

---

## 5. Pruebas Controladas (`EMAIL_WORKER_MODE=test`)

En modo `test`:
- El worker **no** llama a `vc_claim_email_jobs`, `vc_check_email_job` ni `vc_finish_email_job`.
- **No** lee datos de `notification_jobs`, `profiles` ni correos reales de servidores.
- Utiliza datos 100 % sintéticos y envía **exclusivamente** a `EMAIL_TEST_RECIPIENT`.

Las **12 opciones de `template`** soportadas son:
`assignment`, `planning_published`, `reminder`, `assignment_updated`, `reconfirmation_required`, `assignment_cancelled`, `replacement_requested`, `replacement_approved`, `replacement_rejected`, `replacement_assigned`, `assignment_rejected`, `generic`.

```bash
# Activar temporalmente modo test
supabase secrets set EMAIL_WORKER_MODE="test"

# Ejemplo: probar cada una de las 12 plantillas hacia EMAIL_TEST_RECIPIENT
for TPL in assignment planning_published reminder assignment_updated reconfirmation_required assignment_cancelled replacement_requested replacement_approved replacement_rejected replacement_assigned assignment_rejected generic; do
  curl -sS -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/vina-email-worker" \
    -H "Content-Type: application/json" \
    -H "x-worker-secret: <EMAIL_WORKER_SECRET>" \
    -d "{\"template\":\"$TPL\"}"
  echo ""
done

# Volver a deshabilitar al terminar
supabase secrets set EMAIL_WORKER_MODE="disabled"
```

Para inspeccionar el diseño localmente sin enviar correos:

```bash
npm run email:preview
# Abrir .email-previews/index.html (excluido del bundle y de Git)
```

---

## 6. Idempotencia y Contratos SQL Actualizados (ETAPA 13G.12)

### Ventana de idempotencia en Resend
- El worker envía `Idempotency-Key` utilizando exactamente el `idempotency_key` entregado por `vc_claim_email_jobs`.
- En Resend, las claves de `Idempotency-Key` tienen una vigencia estándar de **24 horas**.

### Escenario de fallo parcial (aceptado en Resend pero falla `vc_finish_email_job`)
- Se registra un log técnico seguro (`[vina-email-worker] vc_finish_email_job_failed`) con `job_id`, `attempt_number` y `provider_message_id` (sin correos ni cuerpos HTML).
- Ante un `finish_errors > 0`, el administrador debe inspeccionar `notification_jobs` por `job_id` y contrastar el `provider_message_id` en Resend antes de reencolar manualmente.

### Contratos SQL auditados e integrados
Las siguientes funciones SQL fueron actualizadas y comprobadas en Supabase (`pg_proc`):
- `public.vc_update_event`: incorpora `requires_reconfirmation=true` en correos de cambios relevantes (`assignment_updated` → plantilla `reconfirmation_required`).
- `public.vc_cancel_event`: genera correos `event_cancelled` (plantilla `assignment_cancelled`).
- `public.vc_request_replacement`: genera correos `replacement_requested` para administradores y líderes ministeriales.
- `vc_private.resolve_replacement`: genera correos `replacement_rejected`, cancela avisos pendientes de solicitudes rechazadas y recupera recordatorios vigentes cuando corresponde.
- `public.vc_respond_assignments`: genera correos `assignment_rejected` para administradores y líderes ministeriales (plantilla de gestión de vacantes, enlace validado `/planificacion/{event_id}` o `/planificacion`, sin notas privadas).
- `public.vc_claim_email_jobs`: enriquece los payloads con información real de los turnos (`recipient_name`, `server_name`, `event_id`, `event_name`, `ministry_name`, `subarea_name`, `team_name`, `role_name`, `arrival_at`, `starts_at`, `ends_at`, `location`, `timezone`, `period_start`, `period_end`, `requires_reconfirmation`, `action_url`, `message`, `version`).
- `vc_private.can_deliver_job`: valida pertenencia a equipos, vigencia de funciones ministeriales, permisos de liderazgo, solicitudes de reemplazo pendientes, vacantes aún disponibles y vigencia de publicaciones/reemplazos.

### Verificación pendiente antes de `production`
1. Comprobar en pruebas reales los strings exactos emitidos para `replacement_approved` y `replacement_assigned` (versus `replacement_resolved` con `resolution_status`/`status`).
2. Confirmar que el payload de `vc_claim_email_jobs` separa correctamente `recipient_name` (destinatario) y `server_name` (servidor vinculado al turno) en avisos al liderazgo.
3. Confirmar comportamiento real de `email_enabled` y `reminders_enabled` en `vc_private.can_deliver_job`.

---

## 7. Activación Futura de `production` y Cron (`vina-connect-email-worker`)

> **Importante:** No ejecutes estos pasos hasta completar las pruebas de integración real y contar con autorización expresa.

```bash
supabase secrets set \
  EMAIL_FROM="Viña Connect <turnos@notificaciones.vinaconnect.cl>" \
  APP_PUBLIC_URL="https://vinaconnect.cl" \
  EMAIL_WORKER_MODE="production"
```

Para la programación futura en Supabase Cron usando **Supabase Vault** (`vault.secrets`):

```sql
SELECT vault.create_secret(
  'https://<PROJECT_REF>.supabase.co/functions/v1/vina-email-worker',
  'vina_email_worker_url'
);

SELECT vault.create_secret(
  '<EMAIL_WORKER_SECRET>',
  'vina_email_worker_secret'
);

SELECT cron.schedule(
  'vina-connect-email-worker',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'vina_email_worker_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-worker-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'vina_email_worker_secret')
    ),
    body := '{"limit":10}'::jsonb
  );
  $$
);
```

La tarea existente `vina-connect-internal-reminders` (`vc_process_internal_jobs(100)`) continúa funcionando de forma independiente.

