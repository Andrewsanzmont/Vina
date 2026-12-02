# Integración Progresiva con Supabase — Viña Connect

Este documento describe la arquitectura híbrida implementada para conectar **Viña Connect** progresivamente a la base de datos de Supabase sin interrumpir el funcionamiento visual ni los módulos en demostración.

---

## 1. Variables de Entorno

| Variable | Valor Recomendado (Etapa 1) | Propósito |
| --- | --- | --- |
| `VITE_APP_MODE` | `demo` | Mantiene los repositorios operativos (ministerios, eventos, turnos, reemplazos, notificaciones) en `localStorage`. |
| `VITE_AUTH_MODE` | `supabase` | Activa exclusivamente la autenticación, sesión, membresía, permisos reales y perfil/preferencias contra Supabase. |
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
   - `pending` -> `/pending-validation`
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

- **`profiles`:** actualización de `full_name` y `avatar_url` (validando esquema `http://` o `https://`). No se implementa subida de imágenes hasta configurar Supabase Storage.
- **`profile_private`:** actualización de `theme_preference` (`system` | `light` | `dark`) y `notification_preferences` (`in_app`, `email_summary`, `reminder_48h`). El campo `email` nunca se edita en esta tabla y se muestra en modo solo lectura desde Supabase Auth.

---

## 4. Tablas y Funciones RPC Utilizadas en esta Etapa

- **Tablas consultadas/actualizadas:**
  - `profiles` (`id`, `full_name`, `avatar_url`, `created_at`, `updated_at`)
  - `profile_private` (`user_id`, `email`, `theme_preference`, `notification_preferences`, `updated_at`)
  - `organization_memberships` (`organization_id`, `user_id`, `status`, `validated_at`, `validated_by`, `created_at`)
  - `permission_assignments` (`id`, `organization_id`, `user_id`, `ministry_id`, `team_id`, `permission`, `created_at`)
- **Funciones RPC invocadas desde el frontend:** Ninguna en esta etapa (`0`).

---

## 5. Aislamiento entre Datos Reales y Datos Demo

- Cuando `VITE_AUTH_MODE=supabase` y `VITE_APP_MODE=demo`:
  - El selector rápido de personas de prueba (`DEMO_PERSONAS`) queda deshabilitado y oculto.
  - `currentUser` y `currentPermissions` provienen **exclusivamente** de Supabase.
  - Ninguna acción de los módulos demo escribe registros ficticios en Supabase.
