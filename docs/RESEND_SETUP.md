# Configuración de Resend y Edge Function (`vina-email-worker`) — Viña Connect

Guía paso a paso para configurar el motor de correos electrónicos transaccionales de **Viña Connect** mediante **Supabase Edge Functions** y **Resend**, comenzando por un entorno de pruebas controlado (`EMAIL_WORKER_MODE=test`) antes de autorizar cualquier envío en producción.

> **Estado actual:** El código del worker está preparado en `supabase/functions/vina-email-worker/` y deshabilitado por defecto (`EMAIL_WORKER_MODE=disabled`). No habilita envíos masivos ni requiere acceso al dominio ni DNS de la iglesia en esta etapa.

---

## 1. Arquitectura de Correo Transaccional

```text
Frontend (Render Static Site, público)
   └─► Supabase (PostgreSQL + RLS + RPCs)
          └─► notification_jobs (cola interna gestionada por SQL)
                 └─► Edge Function: vina-email-worker (backend privado)
                        ├─► vc_claim_email_jobs(p_limit => 10)
                        ├─► vc_check_email_job(p_job_id, p_claim_token)
                        ├─► Resend API (HTTPS + Idempotency-Key)
                        └─► vc_finish_email_job(...)
```

---

## 2. Crear Cuenta en Resend y Obtener API Key Limitada

1. Crea una cuenta en [Resend](https://resend.com) usando el correo de pruebas autorizado.
2. En el panel de Resend, ve a **API Keys -> Create API Key**.
3. Configura los permisos estrictamente al mínimo necesario:
   - **Name:** `vina-connect-test` (y más adelante una llave dedicada para producción).
   - **Permission:** **Sending access** (solo envío; nunca `Full access`).
   - **Domain (etapa pruebas):** `All domains` o restringida cuando verifiques el dominio institucional.
4. Copia la API Key generada (`<RESEND_API_KEY>`) una sola vez y guárdala en un gestor seguro. **Nunca** la subas a GitHub, `.env.example` ni variables `VITE_*` de Render o Google AI Studio.

> **Restricción del remitente de pruebas:** Mientras no se verifique un dominio propio en Resend, solo puedes usar `onboarding@resend.dev` y Resend únicamente entrega correos a la dirección registrada en esa cuenta (`EMAIL_TEST_RECIPIENT`).

---

## 3. Configurar Secretos Privados en Supabase Edge Functions

Genera primero un secreto aleatorio robusto para proteger el endpoint del worker (por ejemplo, mínimo 32 bytes aleatorios en hexadecimal o base64url):

```bash
openssl rand -hex 32
```

Configura los secretos exclusivamente en **Supabase Edge Function Secrets** (mediante CLI o el panel *Edge Functions -> Secrets*):

```bash
# 1. Mantener deshabilitado o pasar a 'test' solo durante prueba controlada
supabase secrets set EMAIL_WORKER_MODE="disabled"

# 2. Credencial privada de Resend (Sending access)
supabase secrets set RESEND_API_KEY="<tu-api-key-de-resend>"

# 3. Remitente de pruebas
supabase secrets set EMAIL_FROM="Viña Connect <onboarding@resend.dev>"

# 4. Correo autorizado para pruebas controladas (debe coincidir con la cuenta Resend)
supabase secrets set EMAIL_TEST_RECIPIENT="<correo-autorizado-de-pruebas>"

# 5. Secreto privado exclusivo para invocar la Edge Function
supabase secrets set EMAIL_WORKER_SECRET="<secreto-aleatorio-de-32-bytes>"

# 6. URL pública HTTPS productiva en Render (sin localhost)
supabase secrets set APP_PUBLIC_URL="https://<tu-sitio-en-render>.onrender.com"
```

> **Nota sobre credenciales de Supabase:** `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` son provistas automáticamente por el runtime de Supabase Edge Functions. Nunca las expongas en frontend.

---

## 4. Desplegar la Edge Function `vina-email-worker`

Despliega la función en tu proyecto Supabase habilitando la validación explícita del secreto privado:

```bash
supabase functions deploy vina-email-worker --no-verify-jwt
```

> **¿Por qué `--no-verify-jwt`?** Permite invocar la función desde **Supabase Cron (`pg_cron` + `pg_net`)** sin depender de un JWT de sesión de usuario. La seguridad recae obligatoriamente en el encabezado privado `x-worker-secret` validado en tiempo constante con `EMAIL_WORKER_SECRET`. Consulta `docs/EMAIL_WORKER_SECURITY.md`.

---

## 5. Ejecutar una Prueba Controlada (`EMAIL_WORKER_MODE=test`)

En modo `test`:
- El worker **no** llama a `vc_claim_email_jobs`, `vc_check_email_job` ni `vc_finish_email_job`.
- **No** lee datos de `notification_jobs`, `profiles` ni correos reales de servidores.
- Utiliza datos 100 % sintéticos y envía **exclusivamente** a `EMAIL_TEST_RECIPIENT`.

### Paso 1: Activar temporalmente el modo `test`

```bash
supabase secrets set EMAIL_WORKER_MODE="test"
```

### Paso 2: Probar plantilla de asignación y de recordatorio

```bash
# Prueba 1: Plantilla de nueva asignación
curl -i -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/vina-email-worker" \
  -H "Content-Type: application/json" \
  -H "x-worker-secret: <EMAIL_WORKER_SECRET>" \
  -d '{"template":"assignment"}'

# Prueba 2: Plantilla de recordatorio (destacando hora de llegada en America/Santiago)
curl -i -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/vina-email-worker" \
  -H "Content-Type: application/json" \
  -H "x-worker-secret: <EMAIL_WORKER_SECRET>" \
  -d '{"template":"reminder"}'
```

### Paso 3: Verificar el correo recibido

1. Comprueba la respuesta JSON del endpoint (`"ok": true`, `"mode": "test"`, `"sent": 1`, `"provider_message_id": "..."`).
2. Verifica en tu bandeja de `EMAIL_TEST_RECIPIENT` ambos correos (versión HTML responsive y alternativa en texto plano).
3. Confirma en el panel **Resend -> Emails** que el estado aparece como entregado (`Delivered`) y con su `Idempotency-Key`.
4. Valida que los botones (`Ir a Mis turnos` / `Abrir Mis turnos`) apunten a `https://<tu-sitio-en-render>.onrender.com/mis-turnos` y soliciten inicio de sesión si no hay sesión activa.
5. Al finalizar la prueba, devuelve el worker a `disabled`:

```bash
supabase secrets set EMAIL_WORKER_MODE="disabled"
```

---

## 6. Idempotencia, Reconciliación y Contrato SQL

### Ventana de idempotencia en Resend
- El worker envía el encabezado `Idempotency-Key` utilizando exactamente el `idempotency_key` entregado por `vc_claim_email_jobs` (sin regenerarlo entre reintentos).
- En Resend, las claves de `Idempotency-Key` tienen una vigencia estándar de **24 horas** (las respuestas repetidas dentro de ese plazo devuelven el resultado original sin reenviar el correo).

### Escenario de fallo parcial (aceptado en Resend pero falla `vc_finish_email_job`)
- **Importante:** Ningún sistema distribuido sin transacción 2PC puede garantizar envío único absoluto si ocurre una caída de red o base de datos **justo después** de que Resend aceptó el correo (`HTTP 2xx`) y **antes** de que `vc_finish_email_job` confirme en PostgreSQL.
- **Mitigación implementada:**
  1. Se registra un log técnico seguro (`[vina-email-worker] vc_finish_email_job_failed`) con `job_id`, `attempt_number` y `provider_message_id` (sin correos ni cuerpos HTML).
  2. Si el trabajo vuelve a reclamarse dentro de la ventana de 24 h con el mismo `idempotency_key`, Resend evita el doble envío dentro de esa ventana.
  3. **Estrategia de revisión:** Ante un `finish_errors > 0`, el administrador debe inspeccionar `notification_jobs` en Supabase por `job_id` y contrastar el `provider_message_id` en el panel de Resend antes de reencolar manualmente si ya pasaron 24 h.

### Verificación SQL obligatoria antes de `production`
Dado que las definiciones SQL de backend no están en este repositorio, antes de habilitar producción debes revisar en Supabase SQL Editor:
1. Qué valores exactos de `job_type` y `payload` insertan los triggers en `notification_jobs` (y compararlos con `email-templates.ts`: `new_assignment`, `planning_published`, `assignment_updated`, `assignment_cancelled`, `replacement_requested`, `replacement_resolved`, `service_reminder`).
2. Cómo maneja `vc_check_email_job(p_job_id, p_claim_token)` las cancelaciones, cambios de preferencias (`email_enabled`, `reminders_enabled`) y expiración del *lease* de reclamo.
3. Cómo actualiza `vc_finish_email_job` los estados de reintento (`p_retryable = true` vs `false`) y límites máximos de intentos.

---

## 7. Pasos Futuros: Dominio Institucional, Modo `production` y Cron (`vina-connect-email-worker`)

> **Importante:** No ejecutes ni habilites estos pasos hasta contar con verificación del dominio institucional y autorización expresa.

### A. Verificación futura del dominio institucional en Resend
1. En **Resend -> Domains -> Add Domain**, registrar el dominio autorizado de la iglesia.
2. Configurar los registros DNS (`SPF`, `DKIM` y opcionalmente `DMARC`) con el administrador DNS correspondiente.
3. Esperar estado `Verified` en Resend y crear una nueva API Key restringida a ese dominio.
4. Actualizar `EMAIL_FROM` a una dirección del dominio verificado (ej. `Viña Connect <notificaciones@tudominio.cl>`). El worker bloquea explícitamente `onboarding@resend.dev` si `EMAIL_WORKER_MODE=production`.

### B. Activación futura de `production`
```bash
supabase secrets set \
  EMAIL_FROM="Viña Connect <notificaciones@<dominio-verificado>>" \
  EMAIL_WORKER_MODE="production"
```

### C. Programación futura de Cron (`vina-connect-email-worker`) usando Supabase Vault
No incrustes la URL o `EMAIL_WORKER_SECRET` directamente en `cron.schedule`. Guárdalos en **Supabase Vault** (`vault.secrets`) cuando llegue el momento:

```sql
-- 1. Guardar URL del worker y secreto privado en Supabase Vault (ejecutar una sola vez)
SELECT vault.create_secret(
  'https://<PROJECT_REF>.supabase.co/functions/v1/vina-email-worker',
  'vina_email_worker_url'
);

SELECT vault.create_secret(
  '<EMAIL_WORKER_SECRET>',
  'vina_email_worker_secret'
);

-- 2. Verificar que no existan jobs duplicados antes de programar
SELECT jobid, jobname, schedule, active FROM cron.job;

-- 3. Programar segunda tarea cada 5 minutos (NO ejecutar sin autorización expresa y dominio verificado)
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

La tarea existente `vina-connect-internal-reminders` (`vc_process_internal_jobs(100)`) continúa funcionando de forma completamente independiente.
