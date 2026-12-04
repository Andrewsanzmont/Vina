# Seguridad del Worker de Correos (`vina-email-worker`) — Viña Connect

Documento de controles de seguridad implementados para la Supabase Edge Function `supabase/functions/vina-email-worker/index.ts` y sus módulos compartidos en `supabase/functions/_shared/`.

---

## 1. Frontera entre Frontend Público y Backend Privado

| Superficie | Credenciales permitidas | Acceso a correos / cola |
| --- | --- | --- |
| **Frontend React (Render Static Site)** | Solo `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` | **Ninguno.** No consulta `notification_jobs`, no invoca `vc_claim_email_jobs`, `vc_check_email_job`, `vc_finish_email_job` ni `vina-email-worker`, ni almacena `RESEND_API_KEY` o `EMAIL_WORKER_SECRET`. |
| **Edge Function `vina-email-worker`** | `EMAIL_WORKER_SECRET`, `RESEND_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` en Supabase Secrets | Único componente autorizado para comunicarse con Resend y ejecutar los RPCs de cola. |

---

## 2. Autenticación del Endpoint y Protección contra Acceso No Autorizado

1. **Método HTTP restringido:** Solo acepta peticiones `POST`. Cualquier otro método (`GET`, `OPTIONS`, `PUT`, `DELETE`) responde `405 Method Not Allowed`.
2. **Sin CORS innecesario:** La respuesta no incluye `Access-Control-Allow-Origin` ni cabeceras CORS abiertas, impidiendo llamadas directas desde navegadores de terceros o desde el cliente SPA.
3. **Secreto exclusivo del backend (`EMAIL_WORKER_SECRET`):**
   - El worker exige el encabezado privado `x-worker-secret`.
   - Si `EMAIL_WORKER_SECRET` no está configurado o tiene menos de 16 caracteres, el endpoint falla cerrado (*fail-closed*) con `503 Service Unavailable`.
   - La comparación se realiza en **tiempo constante** comparando digests `SHA-256` byte a byte mediante Web Crypto (`crypto.subtle.digest`) para prevenir ataques de temporización (*timing attacks*).
   - Nunca se utiliza la clave pública `anon`/`publishable` de Supabase como mecanismo de autorización del worker.
4. **Invocación con `--no-verify-jwt`:** Si se despliega con `--no-verify-jwt` para permitir invocación programada desde `pg_cron`/`pg_net`, la verificación de `x-worker-secret` es obligatoria antes de leer el cuerpo de la solicitud, consultar Supabase o invocar Resend.
5. **Protección de secretos en Cron:** Las futuras tareas programadas (`vina-connect-email-worker`) deben leer URL y secreto desde **Supabase Vault** (`vault.decrypted_secrets`), jamás en texto plano dentro de `cron.job`.

---

## 3. Controles por Modo de Operación

- **`disabled` (predeterminado):** No lee base de datos ni envía correos. Retorna resumen neutro `200 OK`.
- **`test`:**
  - Exige `EMAIL_TEST_RECIPIENT` configurado en secretos privados del backend.
  - Rechaza con `400 Bad Request` cualquier campo de destinatario enviado en el cuerpo HTTP (`to`, `recipient`, `recipient_email`, `recipients`, `cc`, `bcc`, `email`).
  - Utiliza únicamente datos sintéticos (`buildSyntheticTestJob`) para las plantillas `assignment` y `reminder`.
  - Jamás consulta ni modifica `notification_jobs`, `profiles` ni datos reales de servidores.
- **`production`:**
  - Bloqueado salvo configuración explícita en `EMAIL_WORKER_MODE=production`.
  - Impide usar el remitente sandbox `@resend.dev` / `onboarding@resend.dev`.
  - Reclama máximo **10 trabajos por invocación** vía `vc_claim_email_jobs(p_limit => 10)` (sin `SELECT`/`UPDATE` directo sobre `notification_jobs`).

---

## 4. Validación de Vigencia, Preferencias y Cancelaciones

- Inmediatamente antes de enviar cada correo en producción, el worker invoca `vc_check_email_job(p_job_id, p_claim_token)`.
- Si devuelve `false` (trabajo cancelado, turno rechazado, reunión cancelada, revisión reemplazada o preferencias `email_enabled` / `reminders_enabled` desactivadas según la lógica SQL), **se omite el envío a Resend** y no se sobrescribe el estado de cancelación.
- Nunca se marca un trabajo como exitoso (`vc_finish_email_job(p_success => true)`) si Resend no respondió `HTTP 2xx` con un `id` de mensaje confirmado.

---

## 5. Seguridad de Plantillas, Enlaces e Información Personal (PII)

1. **Escape HTML obligatorio:** Toda cadena dinámica derivada del `payload` o `subject` pasa por `escapeHtml()` (`&`, `<`, `>`, `"`, `'`, `/`) antes de insertarse en HTML.
2. **Validación estricta de `APP_PUBLIC_URL`:**
   - Debe usar protocolo `https:`.
   - Bloquea `localhost`, `127.0.0.1`, `::1`, IPs privadas y URLs con credenciales embebidas.
   - Los enlaces de los correos apuntan únicamente a rutas internas permitidas (`/mis-turnos`, `/mi-calendario`, `/reemplazos`, `/calendario`) y no contienen tokens de confirmación automática en un clic; el servidor siempre debe iniciar sesión en Viña Connect para confirmar, rechazar o editar turnos.
3. **Higiene de logs y respuestas HTTP:**
   - Ni los logs de la función ni las respuestas JSON devuelven `RESEND_API_KEY`, `EMAIL_WORKER_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, direcciones de correo completas ni contenido HTML de mensajes.
   - Las respuestas de error del proveedor se clasifican y sanitizan (`invalid_credentials`, `unauthorized_domain`, `rate_limited`, `provider_temporary`, `invalid_recipient`, `permanent_provider_error`, `network_timeout`).
4. **Corte ante errores globales de configuración:** Ante `invalid_credentials` (`401`) o `unauthorized_domain` (`403`), el worker detiene inmediatamente los envíos a Resend y libera los trabajos restantes del lote como reintentables (`p_retryable: true`) sin agotar la cola.
