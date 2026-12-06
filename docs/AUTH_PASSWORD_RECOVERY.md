# Confirmación de Correo, Recuperación y Cambio Seguro de Contraseña — Viña Connect

Este documento detalla la implementación real en frontend de la **Etapa 12H.2C** usando **Supabase Auth** con el proveedor de correo integrado por defecto de Supabase (sin SMTP personalizado todavía y sin utilizar el worker ministerial de Resend).

---

## 1. Configuración Base en Supabase Auth (Validada)

- **Email provider:** activado
- **Confirm email:** activado
- **Secure email change:** activado
- **Secure password change:** activado (exige sesión reciente o reautenticación con código OTP de 8 dígitos vía `reauthenticate()`)
- **Require current password when updating:** desactivado
- **Minimum password length:** `8` caracteres (sin obligación de mayúsculas, números ni símbolos, y sin límite máximo rígido)
- **Email OTP expiration:** `3600` segundos (1 hora)
- **Email OTP length:** `8` dígitos
- **Magic links & Email OTP:** activados
- **Allow new users to sign up:** activado
- **Manual linking:** desactivado
- **Anonymous sign-ins:** desactivado

---

## 2. Flujos Implementados

### A. Registro y Confirmación de Correo (`/register`, `/registro`, `/verify-email`)
1. `signUpWithSupabase()` en `src/services/supabase/supabaseAuthService.ts` valida mínimo `8` caracteres y ejecuta `supabase.auth.signUp()` con:
   - `options.data.full_name`
   - `options.emailRedirectTo: '${window.location.origin}/login'`
2. La pantalla posterior al registro y `/verify-email` informan con honestidad:
   - Revisar bandeja de entrada y **carpeta de spam / correo no deseado**.
   - Confirmar el correo verifica únicamente la dirección electrónica y **no otorga acceso interno automático** (un administrador de Iglesia Viña Los Ángeles debe aprobar la membresía en `organization_memberships`).
3. Botón **«Reenviar correo de confirmación»** con espera obligatoria de **60 segundos** (`EMAIL_RESEND_COOLDOWN_SECONDS = 60`), conectado a `supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo } })`.
4. Si en `/login` ocurre error de correo no confirmado o enlace expirado (`otp_expired`), se muestra enlace directo a `/verify-email`.

### B. Solicitud de Recuperación (`/forgot-password`, `/recuperar`)
1. Valida formato de correo en español y previene envíos dobles (`inFlightRef`) con enfriamiento de **60 segundos**.
2. Invoca `supabase.auth.resetPasswordForEmail(email, { redirectTo: '${window.location.origin}/restablecer-contrasena' })`.
3. Respuesta **no enumerativa**: nunca revela si el correo existe o no en la base de usuarios (incluso si el backend respondiera `user_not_found`). Si existe un límite de envíos (`over_email_send_rate_limit`) o fallo del proveedor/red, muestra el mensaje traducido correspondiente.

### C. Restablecimiento Seguro (`/restablecer-contrasena` y alias `/reset-password`)
1. Implementado en `src/features/auth/ResetPasswordPage.tsx` (ruta pública).
2. Espera a que termine `isAuthLoading` para permitir que `@supabase/supabase-js` procese PKCE (`?code=...`) o hash tokens (`#access_token=...`) y emita el evento `PASSWORD_RECOVERY`.
3. Extrae errores del callback (`extractAuthCallbackError`) y limpia los parámetros de la barra de direcciones mediante `window.history.replaceState(null, '', location.pathname)`.
4. **Regla estricta de acceso:** exige `hasSupabaseAuthSession && isPasswordRecovery` en memoria/estado verificado por Supabase (jamás confía en `?type=recovery` u otros parámetros manipulables en URL).
5. Permite nueva contraseña + confirmación (mínimo 8 caracteres, mostrar/ocultar, pegado habilitado, compatible con gestores de contraseñas via `autoComplete="new-password"`).
6. Tras ejecutar `updateSupabasePassword(password)`, cierra la sesión temporal de recuperación mediante `logout()` (`signOut`) para que el usuario ingrese de forma limpia en `/login` con su nueva contraseña.
7. Si un enlace de recuperación llegara por respaldo a `/` o `/login`, la aplicación redirige automáticamente a `/restablecer-contrasena` preservando temporalmente el callback para su intercambio seguro.

### D. Seguridad en Perfil (`/perfil#seguridad`)
1. Detecta mediante `getUserPasswordAuthStatus(user)` (leyendo `user.identities` y `user.app_metadata`, nunca `user_metadata`):
   - **Usuario solo Google OAuth (`isGoogleOnly`):** muestra estado claro y permite **«Establecer contraseña de acceso»** sin perder Google OAuth ni alterar permisos.
   - **Usuario con correo/contraseña (`hasEmailPassword`):** muestra **«Cambiar contraseña»**.
2. Compatible con **Secure password change**:
   - Invoca `updateSupabasePassword(newPassword, nonce?)`.
   - Si Supabase responde `reauthentication_needed` (sesión no reciente), llama automáticamente a `requestPasswordReauthentication()` (`supabase.auth.reauthenticate()`), activa el campo dedicado **«Código de verificación de 8 dígitos»** (`autoComplete="one-time-code"`), aclara explícitamente no escribir la contraseña en ese campo, e incluye botón **«Reenviar código»** con enfriamiento de **60 segundos**.
   - Mantiene la sesión activa, la membresía y los permisos ministeriales intactos tras actualizar la contraseña.

### E. Inicio de Sesión Legacy (`/login`)
- El formulario de inicio de sesión **no bloquea** cuentas existentes que pudieran tener contraseñas anteriores menores a 8 caracteres (`min(1)`), manteniendo compatibilidad total con gestores de contraseñas (`autoComplete="current-password"`) y pegado.

---

## 3. URLs de Redirección Requeridas en Supabase

En **Supabase Dashboard -> Authentication -> URL Configuration -> Redirect URLs**, además de las URLs existentes (`https://vina-2.onrender.com`, `https://vina-2.onrender.com/`, `https://vina-2.onrender.com/login`), agrega explícitamente:

- `https://vina-2.onrender.com/restablecer-contrasena`
- `https://vina-2.onrender.com/reset-password`

*(Opcional para pruebas locales)*:
- `http://localhost:3000/login`
- `http://localhost:3000/restablecer-contrasena`
- `http://localhost:3000/reset-password`

Cuando Viña Connect migre a un dominio institucional definitivo (por ejemplo en cPanel / hosting en Chile):
- Actualiza **Site URL** a `https://<nuevo-dominio>`
- Agrega:
  - `https://<nuevo-dominio>`
  - `https://<nuevo-dominio>/`
  - `https://<nuevo-dominio>/login`
  - `https://<nuevo-dominio>/restablecer-contrasena`
  - `https://<nuevo-dominio>/reset-password`

---

## 4. Limitaciones Conocidas en Etapa Actual (Sin SMTP Personalizado)

- Actualmente se utiliza el **proveedor de correo por defecto de Supabase Auth**, el cual tiene límites estrictos de envíos por hora (rate limits), puede llegar a spam con mayor frecuencia y no usa dominio institucional propio.
- Los correos transaccionales de turnos (Resend Edge Function `vina-email-worker`) permanecen separados y deshabilitados (`disabled`) y **no** se utilizan para correos de autenticación.
- En PWA instalada en modo `standalone` (especialmente iOS), abrir enlaces de confirmación o recuperación desde una app de correo externa puede abrir el navegador del sistema (Safari) en lugar de la PWA instalada. El usuario debe abrir el enlace en el mismo navegador donde solicitó la recuperación o iniciar sesión normalmente en la PWA tras confirmar su correo.

---

## 5. Checklist de Verificación Manual en Entorno Real (Supabase + Render)

Antes de habilitar usuarios reales en producción, verificar manualmente sobre `https://vina-2.onrender.com`:

1. [ ] Agregar `https://vina-2.onrender.com/restablecer-contrasena` y `https://vina-2.onrender.com/reset-password` en **Supabase -> Authentication -> URL Configuration -> Redirect URLs**.
2. [ ] Registrar cuenta nueva con contraseña de 8 caracteres -> verificar bloqueo de login antes de confirmar correo -> probar botón **«Reenviar correo de confirmación»** -> abrir enlace -> confirmar que redirige a `/pending-validation` (sin aprobación automática).
3. [ ] Probar flujo `/forgot-password` con correo existente y con correo inexistente -> confirmar respuesta no enumerativa -> abrir enlace real en el mismo navegador -> verificar `/restablecer-contrasena` -> guardar nueva contraseña -> confirmar cierre de sesión temporal e ingreso limpio en `/login`.
4. [ ] Abrir enlace de recuperación expirado o ya utilizado -> confirmar mensaje claro sin formulario expuesto y limpieza de URL.
5. [ ] En `/perfil#seguridad` con usuario antiguo (sesión no reciente) -> intentar cambiar contraseña -> verificar envío real del código OTP de 8 dígitos -> confirmar actualización ingresando el código -> verificar permanencia de sesión y permisos.
6. [ ] En `/perfil#seguridad` con cuenta iniciada vía **Google OAuth** -> establecer contraseña de acceso -> verificar que Google OAuth y correo/contraseña funcionen sin duplicar usuario ni perder membresía/permisos.
