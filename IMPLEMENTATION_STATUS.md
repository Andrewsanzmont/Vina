# Estado de Implementación — Viña Connect

Última actualización: **Etapa 2 de Integración Real con Supabase completada** (`VITE_AUTH_MODE=supabase` + `VITE_USERS_MODE=supabase` + `VITE_APP_MODE=demo`).

---

## 1. Funcionalidades Conectadas a Supabase (Producción / Reales)

- **Cliente Centralizado (`src/lib/supabaseClient.ts` y `src/lib/env.ts`):**
  - Configurado con `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (clave pública, nunca `service_role`).
  - Modos independientes (`VITE_AUTH_MODE=supabase` y `VITE_USERS_MODE=supabase`) separados de `VITE_APP_MODE=demo`.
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
    - `pending`: redirige a `/pending-validation` con botón real de recarga de estado (`Verificar estado nuevamente`) que permite entrar automáticamente a `/inicio` al ser validado.
    - `suspended`: redirige a `/suspended`.
    - `rejected`: redirige a `/rejected`.
    - Sin membresía: impide el acceso y redirige a `/no-membership` con mensaje explícito.
  - Cero uso de permisos ficticios o `localStorage` como fuente de autorización cuando `VITE_AUTH_MODE=supabase`.
- **Administración Real de Usuarios y Permisos (`src/services/supabase/supabaseUsersService.ts`, `src/hooks/useSupabaseAdminUsers.ts`):**
  - Disponible exclusivamente para `organization_admin` (`AdminOnlyRoute`) en `/admin/usuarios`, `/admin/validaciones`, `/admin/permisos` y KPIs del panel de administrador (`/admin`) + insignia de pendientes en el menú lateral.
  - Consulta real en Supabase uniendo `organization_memberships`, `profiles`, `profile_private` y `permission_assignments` por UUID del usuario, sin consultar `auth.users` ni mezclar datos demo.
  - Filtros y contadores reales (`Todos`, `Pendientes`, `Activos`, `Suspendidos`, `Rechazados`), búsqueda por nombre o correo y destaque de cuentas pendientes.
  - Aprobación (`active`), rechazo (`rejected`), suspensión (`suspended`) y retorno a pendiente (`pending`) ejecutados **únicamente** mediante `supabase.rpc('vc_validate_user', { p_organization_id, p_user_id, p_status })`, con diálogo de confirmación para rechazar/suspender e informe claro si el correo del usuario no ha sido verificado.
  - `/admin/permisos` opera en **modo lectura** mostrando los permisos reales de `permission_assignments` hasta conectar ministerios y equipos.
- **Gestión de Sesiones y Recuperación:**
  - Persistencia, restauración al recargar y escucha de `onAuthStateChange` sin bucles de redirección ni fugas de suscripción.
  - Menú desplegable de usuario en barra superior (Mi perfil, Preferencias, Apariencia, Cerrar sesión), botón visible en menú lateral y en todas las pantallas de estado bloqueado.
  - Cierre de sesión real (`signOut`) limpiando caché de sesión y usuarios y protegiendo contra botón Atrás.
  - Recuperación de contraseña (`resetPasswordForEmail`) y pantalla dedicada para nueva contraseña (`/reset-password` con `auth.updateUser`).
- **Google OAuth Preparado (Deshabilitado):**
  - Botón visual conservado en `/login` y `/registro` y método `prepareGoogleOAuthSignIn` listo con `signInWithOAuth`, deshabilitado hasta configurar Google OAuth en Supabase.
- **Perfil y Preferencias Personales (`/perfil`):**
  - Edición real de `full_name` y `avatar_url` en `profiles` (sin subida de archivos hasta habilitar Supabase Storage).
  - Edición real de `theme_preference` (`system` | `light` | `dark`) y `notification_preferences` en `profile_private`.
  - Correo electrónico de solo lectura obtenido directamente desde Supabase Auth.

---

## 2. Funcionalidades Activas en Modo Demostración (`VITE_APP_MODE=demo`)

Los módulos operativos continúan funcionando localmente con `demoRepository.ts` (`localStorage`) y están identificados en el encabezado como **Supabase Auth y Usuarios**, sin escribir datos ficticios en Supabase:

- **Identidad Visual Google Stitch, Responsive, PWA y Modos Claro/Oscuro/Sistema.**
- **Ministerios, subáreas, equipos y funciones (`/ministerios`).**
- **Eventos y generación masiva recurrente (`/eventos`, `/eventos/recurrentes`, `/calendario`).**
- **Planificador manual, motor de conflictos, sobrecarga y publicación (`/planificacion`, `/lider`).**
- **Mi calendario personal, confirmaciones, indisponibilidad y reemplazos (`/mi-calendario`, `/disponibilidad`, `/reemplazos`).**
- **Notificaciones internas, recordatorios 48 h, cola de correo, configuración general y auditoría (`/notificaciones`, `/admin/configuracion`, `/admin`).**
- **Pruebas Unitarias (`src/tests/businessRules.test.ts`):** 20 pruebas Vitest (22 reglas) cubriendo motores de negocio, permisos `organization_admin`, validación de URLs de avatar y utilidades de administración real de usuarios (`vc_validate_user`).

---

## 3. Funcionalidades Pendientes de Conexión Real a Supabase

1. Conexión de ministerios, subáreas, equipos, funciones y asignación granular de permisos en `permission_assignments`.
2. Conexión de eventos, series recurrentes, requisitos y planificación de turnos con RLS.
3. Conexión de confirmaciones, disponibilidad transversal, reemplazos y notificaciones.
4. Configuración de Google OAuth en Supabase Auth y habilitación del botón en UI.
5. Configuración de Supabase Storage para subida directa de avatares.
6. Edge Functions / Resend para despacho real de correos y recordatorios 48 h.
