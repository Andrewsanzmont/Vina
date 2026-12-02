# Estado de Implementación — Viña Connect

Última actualización: **Etapa 1 de Integración Real con Supabase completada** (`VITE_AUTH_MODE=supabase` + `VITE_APP_MODE=demo`).

---

## 1. Funcionalidades Conectadas a Supabase (Producción / Reales)

- **Cliente Centralizado (`src/lib/supabaseClient.ts` y `src/lib/env.ts`):**
  - Configurado con `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (clave pública, nunca `service_role`).
  - Modo de autenticación independiente (`VITE_AUTH_MODE=supabase`) separado de `VITE_APP_MODE=demo`.
  - Validación de variables requeridas en tiempo de ejecución sin simulación silenciosa ante errores.
- **Registro Real (`src/features/auth/RegisterPage.tsx`):**
  - Registro con nombre completo, correo electrónico, contraseña y confirmación de contraseña mediante `supabase.auth.signUp`, enviando `options.data.full_name`.
  - Sin inserciones manuales desde frontend; el trigger de Supabase crea automáticamente `profiles`, `profile_private` y `organization_memberships` (`pending`).
  - Mensaje posterior informando verificación de correo y espera de validación administrativa.
- **Inicio de Sesión, Membresía y Permisos Reales (`src/services/supabase/supabaseAuthService.ts` y `src/contexts/PlatformContext.tsx`):**
  - Inicio de sesión real con `signInWithPassword` y mensajes de error traducidos al español.
  - Consulta real encadenada tras autenticar:
    1. Usuario autenticado (`auth.getSession` / `onAuthStateChange`).
    2. Perfil en `profiles`.
    3. Preferencias privadas en `profile_private`.
    4. Membresía en `organization_memberships` para `d305a995-0e4b-4b09-a095-7d02a2a17f01` (*Iglesia Viña Los Ángeles*).
    5. Permisos en `permission_assignments` (`organization_admin`, `ministry_leader`, `team_leader`) **solo si** `status === 'active'`.
  - Flujos estrictos por estado:
    - `active`: acceso permitido según permisos reales (o servidor común si no posee permisos administrativos).
    - `pending`: redirige a `/pending-validation` con botón real de recarga de estado (`Verificar estado nuevamente`).
    - `suspended`: redirige a `/suspended`.
    - `rejected`: redirige a `/rejected`.
    - Sin membresía: impide el acceso y redirige a `/no-membership` con mensaje explícito.
  - Cero uso de permisos ficticios o `localStorage` como fuente de autorización cuando `VITE_AUTH_MODE=supabase`.
- **Gestión de Sesiones y Recuperación:**
  - Persistencia, restauración al recargar y escucha de `onAuthStateChange` sin bucles de redirección ni fugas de suscripción.
  - Cierre de sesión real (`signOut`) desde `/perfil` y pantallas de estado bloqueado.
  - Recuperación de contraseña (`resetPasswordForEmail`) y pantalla dedicada para nueva contraseña (`/reset-password` con `auth.updateUser`).
- **Google OAuth Preparado (Deshabilitado):**
  - Botón visual conservado en `/login` y `/registro` y método `prepareGoogleOAuthSignIn` listo con `signInWithOAuth`, deshabilitado hasta configurar Google OAuth en Supabase.
- **Perfil y Preferencias Personales (`/perfil`):**
  - Edición real de `full_name` y `avatar_url` en `profiles` (sin subida de archivos hasta habilitar Supabase Storage).
  - Edición real de `theme_preference` (`system` | `light` | `dark`) y `notification_preferences` en `profile_private`.
  - Correo electrónico de solo lectura obtenido directamente desde Supabase Auth.

---

## 2. Funcionalidades Activas en Modo Demostración (`VITE_APP_MODE=demo`)

Los módulos operativos continúan funcionando localmente con `demoRepository.ts` (`localStorage`) y están identificados en el encabezado como **Módulos en demostración**, sin escribir datos ficticios en Supabase:

- **Identidad Visual Google Stitch, Responsive, PWA y Modos Claro/Oscuro/Sistema.**
- **Validación de cuentas y matriz de usuarios/permisos (`/admin/usuarios`, `/admin/permisos`):** interfaz demo pendiente de conectar a acciones reales de administración en Supabase.
- **Ministerios, subáreas, equipos y funciones (`/ministerios`).**
- **Eventos y generación masiva recurrente (`/eventos`, `/eventos/recurrentes`, `/calendario`).**
- **Planificador manual, motor de conflictos, sobrecarga y publicación (`/planificacion`, `/lider`).**
- **Mi calendario personal, confirmaciones, indisponibilidad y reemplazos (`/mi-calendario`, `/disponibilidad`, `/reemplazos`).**
- **Notificaciones internas, recordatorios 48 h, cola de correo, configuración general y auditoría (`/notificaciones`, `/admin/configuracion`, `/admin`).**
- **Pruebas Unitarias (`src/tests/businessRules.test.ts`):** 21 pruebas Vitest cubriendo motores de negocio, permisos `organization_admin` y validación de URLs de avatar.

---

## 3. Funcionalidades Pendientes de Conexión Real a Supabase

1. Conexión de administración de usuarios y permisos (`organization_memberships` y `permission_assignments`) para validar cuentas y asignar responsabilidades desde la UI.
2. Conexión de ministerios, subáreas, equipos, funciones y solicitudes de ingreso.
3. Conexión de eventos, series recurrentes, requisitos y planificación de turnos con RLS.
4. Conexión de confirmaciones, disponibilidad transversal, reemplazos y notificaciones.
5. Configuración de Google OAuth en Supabase Auth y habilitación del botón en UI.
6. Configuración de Supabase Storage para subida directa de avatares.
7. Edge Functions / Resend para despacho real de correos y recordatorios 48 h.
