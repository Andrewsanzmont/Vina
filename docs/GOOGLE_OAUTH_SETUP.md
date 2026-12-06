# Configuración y Migración de Google OAuth — Viña Connect

Este documento describe la arquitectura implementada para el inicio de sesión y registro con **Google OAuth** mediante **Supabase Auth**, la compatibilidad de base de datos, las consideraciones para PWA y la lista de verificación para migrar desde Render hacia el hosting definitivo en Chile.

---

## 1. Arquitectura Implementada en Frontend

- **Proveedor oficial:** `supabase.auth.signInWithOAuth({ provider: 'google', options })` desde `signInWithGoogleOAuth()` en `src/services/supabase/supabaseAuthService.ts` y expuesto en `PlatformContext` como `loginWithGoogle()`.
- **Redirección dinámica (sin dominios fijos en código):**
  - `redirectTo`: `${window.location.origin}/login`
  - `queryParams`: `{ prompt: 'select_account' }`
  - En producción actual sobre Render genera `https://vina-2.onrender.com/login`; al migrar a un dominio en Chile generará automáticamente `https://<nuevo-dominio>/login` sin modificar código fuente.
- **Control estricto de autorización:**
  - `loadAuthenticatedUserState()` lee únicamente las tablas reales en Supabase usando `user.id`:
    1. `profiles` (`id = user.id`)
    2. `profile_private` (`user_id = user.id`)
    3. `organization_memberships` (`organization_id = 'd305a995-0e4b-4b09-a095-7d02a2a17f01'`, `user_id = user.id`)
    4. `permission_assignments` (**solo** si `organization_memberships.status === 'active'`)
  - `user_metadata` de Google **nunca** otorga permisos, roles administrativos ni membresía activa. Solo `full_name`/`name` se usa como respaldo visual en memoria si `profiles.full_name` llegara vacío.
  - Si el retorno de Google contiene errores (`access_denied`, cuenta no aprobada en pruebas, proveedor deshabilitado, error PKCE/estado, error de red), `/login` los traduce a español claro y limpia los parámetros de la URL con `window.history.replaceState(null, '', '/login')`.
- **Enrutamiento según estado real tras volver a `/login`:**
  - `active` -> `/inicio` (según permisos reales)
  - `pending` -> `/pending-validation`
  - `suspended` -> `/suspended`
  - `rejected` -> `/rejected`
  - `no_membership` -> `/no-membership`
- **Secretos y claves:** `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` únicamente. El **Google Client Secret** reside de forma exclusiva en Supabase Auth y nunca se incluye en el frontend ni en `.env`.

---

## 2. Estado Actual de URLs en Render y Supabase

Configuración externa actualmente operativa:

- **URL pública actual:** `https://vina-2.onrender.com`
- **Callback en Google Cloud hacia Supabase:** `https://gijxteiknjdabjkjbndw.supabase.co/auth/v1/callback`
- **Site URL y Redirect URLs en Supabase:**
  - `https://vina-2.onrender.com`
  - `https://vina-2.onrender.com/`
  - `https://vina-2.onrender.com/login`

> **Verificación de Redirect URLs:** Como `signInWithGoogleOAuth()` apunta a `${window.location.origin}/login`, la ruta `https://vina-2.onrender.com/login` **ya está autorizada** en Supabase para producción. Solo si deseas probar Google OAuth desde un entorno local o dominio temporal distinto (por ejemplo `http://localhost:3000/login`), deberás agregar esa URL exacta a **Authentication -> URL Configuration -> Redirect URLs** en Supabase.

---

## 3. Usuarios Nuevos vs. Usuarios Existentes (Identity Linking)

### A. Usuarios existentes que antes usaban correo y contraseña
- Cuando **Automatic Identity Linking** está activo en Supabase Auth y la cuenta de Google tiene el mismo correo electrónico verificado (`email_verified: true`), Supabase vincula la identidad de Google al mismo registro en `auth.users` preservando su **`user.id` (UUID)**.
- En consecuencia, se mantienen intactos:
  - `profiles` y `profile_private`
  - `organization_memberships` (`active`, `pending`, etc.)
  - `permission_assignments` (`organization_admin`, `ministry_leader`, `team_leader`)
  - Ministerios, equipos, funciones y turnos ya asignados.
- El frontend **no** fusiona cuentas manualmente por correo ni inserta perfiles duplicados.

### B. Usuarios nuevos ingresando por primera vez con Google
- Google OAuth envía metadatos OIDC en `auth.users.raw_user_meta_data` (como `name`, `full_name`, `picture`, `avatar_url`).
- El frontend espera que el **trigger de PostgreSQL en `auth.users`** cree automáticamente:
  1. Fila en `profiles`
  2. Fila en `profile_private`
  3. Fila en `organization_memberships` con `organization_id = 'd305a995-0e4b-4b09-a095-7d02a2a17f01'` y `status = 'pending'`
- Al regresar a `/login`, el usuario nuevo es dirigido automáticamente a `/pending-validation` hasta que un administrador general lo apruebe desde `/admin/validaciones` o `/admin/usuarios`.

---

## 4. Verificación SQL Recomendada del Trigger de Registro (No Ejecutada Automáticamente)

Como las definiciones SQL de triggers residen directamente en tu proyecto de Supabase, ejecuta primero esta consulta de **solo lectura** en **Supabase -> SQL Editor** para verificar cómo se están poblando `profiles`, `profile_private` y `organization_memberships` cuando un usuario se autentica por Google:

```sql
-- 1. Inspeccionar triggers existentes sobre auth.users
SELECT
  t.tgname AS trigger_name,
  p.proname AS function_name,
  pg_get_functiondef(p.oid) AS function_definition
FROM pg_trigger t
JOIN pg_proc p ON t.tgfoid = p.oid
JOIN pg_class c ON t.tgrelid = c.oid
JOIN pg_namespace n ON c.relnamespace = n.oid
WHERE n.nspname = 'auth'
  AND c.relname = 'users'
  AND NOT t.tgisinternal;
```

### Riesgo a revisar en el trigger actual
- En el registro clásico por formulario, Viña Connect envía `options.data.full_name`.
- En **Google OAuth**, algunos flujos entregan `raw_user_meta_data->>'name'` o `full_name` junto a `picture` o `avatar_url`.
- Si tu trigger actual solo lee `raw_user_meta_data->>'full_name'` sin respaldo a `'name'` ni `split_part(NEW.email, '@', 1)`, un usuario nuevo de Google podría quedar con `profiles.full_name` vacío o fallar si la columna tiene restricción `NOT NULL`.

### Propuesta SQL de referencia (solo si el trigger actual requiere ajuste — NO ejecutar sin revisar antes)
```sql
-- Revisar el nombre real de tu función antes de reemplazarla.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name text;
  v_avatar_url text;
BEGIN
  v_full_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Usuario Viña Connect'
  );

  v_avatar_url := NULLIF(
    TRIM(
      COALESCE(
        NEW.raw_user_meta_data ->> 'avatar_url',
        NEW.raw_user_meta_data ->> 'picture'
      )
    ),
    ''
  );

  INSERT INTO public.profiles (id, full_name, avatar_url)
  VALUES (NEW.id, v_full_name, v_avatar_url)
  ON CONFLICT (id) DO UPDATE
  SET
    full_name = COALESCE(NULLIF(TRIM(public.profiles.full_name), ''), EXCLUDED.full_name),
    avatar_url = COALESCE(public.profiles.avatar_url, EXCLUDED.avatar_url);

  INSERT INTO public.profile_private (user_id, email)
  VALUES (NEW.id, NEW.email)
  ON CONFLICT (user_id) DO UPDATE
  SET email = COALESCE(NULLIF(TRIM(public.profile_private.email), ''), EXCLUDED.email);

  INSERT INTO public.organization_memberships (organization_id, user_id, status)
  VALUES ('d305a995-0e4b-4b09-a095-7d02a2a17f01'::uuid, NEW.id, 'pending')
  ON CONFLICT (organization_id, user_id) DO NOTHING;

  RETURN NEW;
END;
$$;
```

---

## 5. Comportamiento en PWA, Móvil y Escritorio

- **Aislamiento de caché PWA (`vite.config.ts`):**
  - El Service Worker aplica estrategia `NetworkOnly` tanto para `*.supabase.co` / `/auth/v1/*` como para `accounts.google.com` y `oauth2.googleapis.com`.
  - `/auth/v1/*` está excluido de `navigateFallback` para evitar que el Service Worker intercepte callbacks de autenticación.
- **Limitación conocida en PWA instalada en modo `standalone` (especialmente iOS):**
  - En dispositivos móviles donde Viña Connect fue instalada como app en pantalla de inicio (`standalone`), iOS Safari y ciertos WebViews aíslan las cookies/`localStorage` de la PWA respecto del navegador externo usado para autenticar en `accounts.google.com`.
  - Si un usuario en iOS instalado no recupera la sesión al volver desde Google, puede iniciar sesión con **correo y contraseña** dentro de la PWA instalada o abrir la URL directamente en Safari.
  - No se utiliza `window.open()` para evitar bloqueos de popups en móviles e iframes.

---

## 6. Checklist para Migrar a Hosting Definitivo en Chile

Cuando Viña Connect pase desde `https://vina-2.onrender.com` a su dominio institucional en Chile (por ejemplo `https://conecta.vinalosangeles.cl`):

1. **Código fuente:** No requiere cambios para OAuth, ya que `redirectTo` usa `${window.location.origin}/login`.
2. **Supabase -> Authentication -> URL Configuration:**
   - Cambiar **Site URL** a `https://<nuevo-dominio-chile>`.
   - Agregar a **Redirect URLs**:
     - `https://<nuevo-dominio-chile>`
     - `https://<nuevo-dominio-chile>/`
     - `https://<nuevo-dominio-chile>/login`
     - `https://<nuevo-dominio-chile>/restablecer-contrasena`
     - `https://<nuevo-dominio-chile>/reset-password`
   - Retirar `https://vina-2.onrender.com*` una vez completado el corte de tráfico.
3. **Google Cloud -> Google Auth Platform:**
   - **No cambies** la URI de redirección autorizada `https://gijxteiknjdabjkjbndw.supabase.co/auth/v1/callback` (Supabase continúa recibiendo el callback de Google).
   - Para la verificación de marca en Google Auth Platform, usa las rutas públicas accesibles sin iniciar sesión:
     - Página principal: `https://<dominio>/`
     - Política de Privacidad: `https://<dominio>/privacidad`
     - Condiciones del Servicio: `https://<dominio>/terminos`
   - Actualiza los enlaces de página principal / privacidad / términos en la pantalla de consentimiento OAuth cuando migres desde Render hacia el dominio definitivo en Chile.
   - Si agregaste orígenes JavaScript autorizados, añade `https://<nuevo-dominio-chile>`.
   - Antes de abrir el acceso a toda la iglesia, cambia el estado de publicación de la app en Google Auth Platform de **En pruebas (Testing)** a **En producción (In production)** para que cualquier cuenta Google pueda autenticarse sin estar en la lista manual de usuarios de prueba.
4. **Supabase Edge Functions Secrets (`vina-email-worker`):**
   - Actualizar `APP_PUBLIC_URL` al nuevo dominio `https://<nuevo-dominio-chile>` para que los enlaces de correos apunten al dominio definitivo.
5. **Servidor web / Hosting en Chile:**
   - Habilitar certificado HTTPS válido.
   - Configurar regla de reescritura SPA (`/*` -> `/index.html` con HTTP 200) para que el retorno directo a `/login` y rutas protegidas funcione al recargar.
