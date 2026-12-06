import fs from 'node:fs';
import path from 'node:path';
import type { User } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import * as supabaseClientModule from '../lib/supabaseClient';
import {
  EMAIL_RESEND_COOLDOWN_SECONDS,
  PASSWORD_MIN_LENGTH,
  buildPasswordResetRedirectUrl,
  buildSignupEmailRedirectUrl,
  extractAuthCallbackError,
  getUserPasswordAuthStatus,
  hasAuthCallbackParams,
  isPasswordRecoveryCallbackParams,
  isReauthenticationRequiredError,
  loadAuthenticatedUserState,
  requestPasswordReauthentication,
  resendSignupConfirmation,
  sendSupabasePasswordReset,
  signInWithSupabasePassword,
  signOutSupabase,
  signUpWithSupabase,
  translateSupabaseAuthError,
  updateSupabasePassword,
  validatePasswordRule,
  validatePasswordWithConfirmation,
} from '../services/supabase/supabaseAuthService';

function createMockSupabaseAuthClient(overrides: Partial<Record<string, unknown>> = {}) {
  const signUp = vi.fn().mockResolvedValue({
    data: { user: { id: 'u-1', identities: [{ provider: 'email' }] }, session: null },
    error: null,
  });
  const resend = vi.fn().mockResolvedValue({ data: {}, error: null });
  const signInWithPassword = vi.fn().mockResolvedValue({
    data: {
      user: {
        id: 'u-1',
        email: 'servidor@vinalosangeles.cl',
        email_confirmed_at: '2026-12-01T12:00:00Z',
        app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata: { full_name: 'Servidor Prueba' },
      },
      session: { access_token: 'tok' },
    },
    error: null,
  });
  const resetPasswordForEmail = vi.fn().mockResolvedValue({ data: {}, error: null });
  const reauthenticate = vi.fn().mockResolvedValue({ data: {}, error: null });
  const updateUser = vi.fn().mockResolvedValue({ data: { user: { id: 'u-1' } }, error: null });
  const signOut = vi.fn().mockResolvedValue({ error: null });

  const profileRow = {
    id: 'u-1',
    full_name: 'Servidor Prueba',
    avatar_url: null,
    created_at: '2026-12-01T12:00:00Z',
    updated_at: '2026-12-01T12:00:00Z',
  };
  const privateRow = {
    user_id: 'u-1',
    email: 'servidor@vinalosangeles.cl',
    theme_preference: 'light',
    notification_preferences: { email_enabled: true, reminders_enabled: true },
    updated_at: '2026-12-01T12:00:00Z',
  };
  const membershipRow = {
    organization_id: MAIN_ORGANIZATION_ID,
    user_id: 'u-1',
    status: 'active',
    validated_at: '2026-12-01T13:00:00Z',
    validated_by: 'admin-1',
    created_at: '2026-12-01T12:00:00Z',
  };
  const permissionRows = [
    {
      id: 'perm-1',
      organization_id: MAIN_ORGANIZATION_ID,
      user_id: 'u-1',
      ministry_id: 'min-1',
      team_id: null,
      permission: 'ministry_leader',
      created_at: '2026-12-01T13:00:00Z',
    },
  ];

  const createSelectChain = (tableName: string) => {
    const chain = {
      eq: vi.fn(() => chain),
      maybeSingle: vi.fn(async () => {
        if (tableName === 'profiles') return { data: profileRow, error: null };
        if (tableName === 'profile_private') return { data: privateRow, error: null };
        if (tableName === 'organization_memberships') return { data: membershipRow, error: null };
        return { data: null, error: null };
      }),
      then: (
        resolve: (value: { data: unknown; error: unknown }) => void,
        reject?: (reason: unknown) => void
      ) => {
        if (tableName === 'permission_assignments') {
          return Promise.resolve({ data: permissionRows, error: null }).then(resolve, reject);
        }
        return Promise.resolve({ data: [], error: null }).then(resolve, reject);
      },
    };
    return chain;
  };

  const client = {
    auth: {
      signUp,
      resend,
      signInWithPassword,
      resetPasswordForEmail,
      reauthenticate,
      updateUser,
      signOut,
      ...overrides,
    },
    from: vi.fn((tableName: string) => ({
      select: vi.fn(() => createSelectChain(tableName)),
    })),
  };

  return {
    client,
    signUp,
    resend,
    signInWithPassword,
    resetPasswordForEmail,
    reauthenticate,
    updateUser,
    signOut,
  };
}

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'u-1',
    aud: 'authenticated',
    created_at: '2026-12-01T12:00:00Z',
    email: 'servidor@vinalosangeles.cl',
    app_metadata: {},
    user_metadata: {},
    ...overrides,
  } as User;
}

describe('Viña Connect — Etapa 12H.2C: Confirmación, Recuperación y Seguridad de Contraseña (mocks)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('1. Reglas de contraseña: exige mínimo 8 caracteres sin tope máximo ni complejidad obligatoria', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(EMAIL_RESEND_COOLDOWN_SECONDS).toBe(60);

    // < 8 rechazada
    expect(validatePasswordRule('1234567')).toContain('al menos 8 caracteres');
    expect(validatePasswordWithConfirmation('abc1234', 'abc1234')).toContain(
      'al menos 8 caracteres'
    );

    // = 8 aceptada aunque sea solo minúsculas (sin mayúsculas, números ni símbolos)
    expect(validatePasswordRule('iglesiav')).toBeNull();
    expect(validatePasswordWithConfirmation('iglesiav', 'iglesiav')).toBeNull();

    // > 8 aceptada (frases largas / gestores)
    const longPassphrase = 'mi frase de acceso larga para vina connect 2026 sin limite';
    expect(validatePasswordRule(longPassphrase)).toBeNull();
    expect(validatePasswordWithConfirmation(longPassphrase, longPassphrase)).toBeNull();

    // Desajuste de confirmación
    expect(validatePasswordWithConfirmation('clave1234', 'clave1235')).toBe(
      'Las contraseñas no coinciden.'
    );
  });

  it('2. Registro con signUpWithSupabase valida mínimo 8 caracteres, redirige dinámicamente a /login y detecta duplicados', async () => {
    const mock = createMockSupabaseAuthClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

    await expect(
      signUpWithSupabase({
        fullName: 'Ana Pérez',
        email: 'ana@correo.cl',
        password: 'corta',
        origin: 'https://mi-iglesia.cl',
      })
    ).rejects.toThrow(/al menos 8 caracteres/);
    expect(mock.signUp).not.toHaveBeenCalled();

    const result = await signUpWithSupabase({
      fullName: '  Ana Pérez  ',
      email: ' Ana@Correo.cl ',
      password: 'password8',
      origin: 'https://mi-iglesia.cl/',
    });
    expect(result).toEqual({ needsEmailConfirmation: true });
    expect(mock.signUp).toHaveBeenCalledWith({
      email: 'ana@correo.cl',
      password: 'password8',
      options: {
        data: { full_name: 'Ana Pérez' },
        emailRedirectTo: 'https://mi-iglesia.cl/login',
      },
    });

    // Cuenta duplicada devuelta por Supabase con identities vacías
    mock.signUp.mockResolvedValueOnce({
      data: { user: { id: 'u-dup', identities: [] }, session: null },
      error: null,
    });
    await expect(
      signUpWithSupabase({
        fullName: 'Ana Pérez',
        email: 'ana@correo.cl',
        password: 'password8',
        origin: 'https://mi-iglesia.cl',
      })
    ).rejects.toThrow(/Ya existe una cuenta registrada/);
  });

  it('3. Reenvío de confirmación de registro invoca supabase.auth.resend con type signup y redirect dinámico', async () => {
    const mock = createMockSupabaseAuthClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

    expect(buildSignupEmailRedirectUrl('https://portal.iglesia.cl/')).toBe(
      'https://portal.iglesia.cl/login'
    );

    await expect(resendSignupConfirmation('correo-invalido', 'https://portal.iglesia.cl')).rejects.toThrow(
      /correo electrónico válido/
    );

    await resendSignupConfirmation('  Persona@Correo.cl ', 'https://portal.iglesia.cl/');
    expect(mock.resend).toHaveBeenCalledWith({
      type: 'signup',
      email: 'persona@correo.cl',
      options: {
        emailRedirectTo: 'https://portal.iglesia.cl/login',
      },
    });

    mock.resend.mockResolvedValueOnce({
      data: {},
      error: { message: 'over_email_send_rate_limit' },
    });
    await expect(
      resendSignupConfirmation('persona@correo.cl', 'https://portal.iglesia.cl')
    ).rejects.toThrow(/60 segundos/);
  });

  it('4. Login permite contraseñas legacy menores a 8 caracteres sin bloquear usuarios antiguos', async () => {
    const mock = createMockSupabaseAuthClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

    const payload = await signInWithSupabasePassword({
      email: 'antiguo@vinalosangeles.cl',
      password: '123456',
    });

    expect(mock.signInWithPassword).toHaveBeenCalledWith({
      email: 'antiguo@vinalosangeles.cl',
      password: '123456',
    });
    expect(payload.membershipStatus).toBe('active');
    expect(payload.permissions).toHaveLength(1);

    mock.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Email not confirmed' },
    });
    await expect(
      signInWithSupabasePassword({ email: 'nuevo@correo.cl', password: 'password8' })
    ).rejects.toThrow(/Debes verificar tu correo electrónico/);
  });

  it('5. Solicitud de recuperación redirige dinámicamente a /restablecer-contrasena y oculta existencia de cuenta', async () => {
    const mock = createMockSupabaseAuthClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

    expect(buildPasswordResetRedirectUrl('https://conecta.vinalosangeles.cl/')).toBe(
      'https://conecta.vinalosangeles.cl/restablecer-contrasena'
    );

    await sendSupabasePasswordReset('  Usuario@Correo.cl ', 'https://conecta.vinalosangeles.cl/');
    expect(mock.resetPasswordForEmail).toHaveBeenCalledWith('usuario@correo.cl', {
      redirectTo: 'https://conecta.vinalosangeles.cl/restablecer-contrasena',
    });

    // Si backend responde user_not_found, debe resolverse sin filtrar si existe o no
    mock.resetPasswordForEmail.mockResolvedValueOnce({
      data: {},
      error: { message: 'user_not_found' },
    });
    await expect(
      sendSupabasePasswordReset('inexistente@correo.cl', 'https://conecta.vinalosangeles.cl')
    ).resolves.toBeUndefined();

    // Límite de envíos / SMTP debe informarse claramente
    mock.resetPasswordForEmail.mockResolvedValueOnce({
      data: {},
      error: { message: 'For security purposes, you can only request this after 54 seconds' },
    });
    await expect(
      sendSupabasePasswordReset('usuario@correo.cl', 'https://conecta.vinalosangeles.cl')
    ).rejects.toThrow(/60 segundos/);
  });

  it('6. Detección de callbacks, tipo recovery y errores de enlaces expirados o PKCE inválido', () => {
    expect(hasAuthCallbackParams('?code=pkce-code-123', '')).toBe(true);
    expect(hasAuthCallbackParams('?token_hash=xyz&type=recovery', '')).toBe(true);
    expect(hasAuthCallbackParams('', '#access_token=abc&type=recovery')).toBe(true);
    expect(hasAuthCallbackParams('', '')).toBe(false);

    expect(isPasswordRecoveryCallbackParams('?type=recovery', '')).toBe(true);
    expect(isPasswordRecoveryCallbackParams('', '#access_token=abc&type=recovery')).toBe(true);
    expect(isPasswordRecoveryCallbackParams('?type=signup', '')).toBe(false);

    expect(
      extractAuthCallbackError('?error=access_denied&error_code=otp_expired', '')
    ).toContain('expiró o ya fue utilizado');
    expect(
      extractAuthCallbackError('', '#error=invalid_request&error_description=flow_state_expired')
    ).toContain('mismo navegador');
    expect(translateSupabaseAuthError('bad_code_verifier')).toContain('mismo navegador');
  });

  it('7. Flujo de cambio seguro en perfil: reauthenticate() + código de 8 dígitos (nonce) y errores traducidos', async () => {
    const mock = createMockSupabaseAuthClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

    // Detecta error de reautenticación de Supabase
    const reauthMsg = translateSupabaseAuthError('reauthentication_needed');
    expect(isReauthenticationRequiredError('reauthentication_needed')).toBe(true);
    expect(isReauthenticationRequiredError(reauthMsg)).toBe(true);

    // Solicitud de código de 8 dígitos
    await requestPasswordReauthentication();
    expect(mock.reauthenticate).toHaveBeenCalledTimes(1);

    // Actualización con nonce de 8 dígitos
    await updateSupabasePassword('nueva-clave-segura', ' 12345678 ');
    expect(mock.updateUser).toHaveBeenCalledWith({
      password: 'nueva-clave-segura',
      nonce: '12345678',
    });

    // Actualización directa sin nonce (p.ej. sesión reciente o recuperación)
    await updateSupabasePassword('otra-clave-8');
    expect(mock.updateUser).toHaveBeenLastCalledWith({
      password: 'otra-clave-8',
    });

    // Nonce inválido y contraseña igual a la anterior
    mock.updateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: 'reauthentication_not_valid' },
    });
    await expect(updateSupabasePassword('nueva-clave-segura', '00000000')).rejects.toThrow(
      /código de verificación de 8 dígitos es incorrecto/
    );

    mock.updateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: 'same_password' },
    });
    await expect(updateSupabasePassword('misma-clave-8')).rejects.toThrow(
      /distinta a la contraseña actual/
    );
  });

  it('8. Identidad Google-only vs correo/contraseña desde identities/app_metadata (nunca user_metadata) y preservación de permisos', async () => {
    const googleOnlyUser = makeUser({
      app_metadata: { provider: 'google', providers: ['google'] },
      identities: [{ provider: 'google' } as never],
      user_metadata: { providers: ['email'], password_enabled: true },
    });
    expect(getUserPasswordAuthStatus(googleOnlyUser)).toEqual({
      hasEmailPassword: false,
      hasGoogle: true,
      isGoogleOnly: true,
    });

    const linkedUser = makeUser({
      app_metadata: { provider: 'google', providers: ['google', 'email'] },
      identities: [{ provider: 'google' } as never, { provider: 'email' } as never],
    });
    expect(getUserPasswordAuthStatus(linkedUser)).toEqual({
      hasEmailPassword: true,
      hasGoogle: true,
      isGoogleOnly: false,
    });

    const emailOnlyUser = makeUser({
      app_metadata: { provider: 'email', providers: ['email'] },
      identities: [{ provider: 'email' } as never],
    });
    expect(getUserPasswordAuthStatus(emailOnlyUser)).toEqual({
      hasEmailPassword: true,
      hasGoogle: false,
      isGoogleOnly: false,
    });

    // Membresía activa y permisos reales se mantienen intactos
    const mock = createMockSupabaseAuthClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);
    const loaded = await loadAuthenticatedUserState(linkedUser);
    expect(loaded.membershipStatus).toBe('active');
    expect(loaded.permissions).toHaveLength(1);
    expect(loaded.permissions[0].role).toBe('ministry_leader');
  });

  it('9. Seguridad y arquitectura UI: rutas, aislamiento de recuperación, cierre de sesión, sin secretos ni almacenamiento inseguro', async () => {
    const srcRoot = path.resolve(process.cwd(), 'src');

    const appSrc = fs.readFileSync(path.join(srcRoot, 'App.tsx'), 'utf8');
    expect(appSrc).toContain('/restablecer-contrasena');
    expect(appSrc).toContain('/reset-password');
    expect(appSrc).toContain('/forgot-password');
    expect(appSrc).toContain('/recuperar');
    expect(appSrc).toContain('/verify-email');

    const resetPageSrc = fs.readFileSync(
      path.join(srcRoot, 'features/auth/ResetPasswordPage.tsx'),
      'utf8'
    );
    expect(resetPageSrc).toContain('hasSupabaseAuthSession && isPasswordRecovery');
    expect(resetPageSrc).toContain('window.history.replaceState');
    expect(resetPageSrc).toContain('await logout()');
    expect(resetPageSrc).toContain('autoComplete="new-password"');
    expect(resetPageSrc).not.toContain('onPaste');

    const registerPageSrc = fs.readFileSync(
      path.join(srcRoot, 'features/auth/RegisterPage.tsx'),
      'utf8'
    );
    expect(registerPageSrc).toContain('resendSignupConfirmation');
    expect(registerPageSrc).toContain('spam');
    expect(registerPageSrc).toContain('no aprueba automáticamente');
    expect(registerPageSrc).toContain('EMAIL_RESEND_COOLDOWN_SECONDS');
    expect(registerPageSrc).not.toContain('onPaste');

    const forgotPageSrc = fs.readFileSync(
      path.join(srcRoot, 'features/auth/ForgotPasswordPage.tsx'),
      'utf8'
    );
    expect(forgotPageSrc).toContain('Si existe una cuenta');
    expect(forgotPageSrc).toContain('EMAIL_RESEND_COOLDOWN_SECONDS');

    const profilePageSrc = fs.readFileSync(
      path.join(srcRoot, 'features/settings/ProfilePage.tsx'),
      'utf8'
    );
    expect(profilePageSrc).toContain('id="seguridad"');
    expect(profilePageSrc).toContain('autoComplete="one-time-code"');
    expect(profilePageSrc).toContain('requestPasswordReauthentication');
    expect(profilePageSrc).toContain('Establecer contraseña de acceso');
    expect(profilePageSrc).toContain('Cambiar contraseña');
    expect(profilePageSrc).not.toContain('onPaste');

    const loginPageSrc = fs.readFileSync(
      path.join(srcRoot, 'features/auth/LoginPage.tsx'),
      'utf8'
    );
    expect(loginPageSrc).toContain('Reenviar correo de confirmación');
    expect(loginPageSrc).toContain('autoComplete="current-password"');

    // Ningún archivo fuente guarda contraseñas/nonces en localStorage ni registra secretos en consola
    const collectSourceFiles = (dir: string): string[] => {
      const files: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'tests') continue;
          files.push(...collectSourceFiles(full));
        } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
          files.push(full);
        }
      }
      return files;
    };

    for (const file of collectSourceFiles(srcRoot)) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/localStorage\.setItem\([^)]*(password|nonce|token|otp)/i);
      expect(content).not.toMatch(/console\.(log|info|debug)\([^)]*(password|nonce|otp)/i);
      expect(content).not.toMatch(/from\s+['"][^'"]*(vina-email-worker|supabase\/functions)/);
      expect(content).not.toMatch(/\bservice_role\b/);
    }

    // signOutSupabase limpio sigue operativo
    const mock = createMockSupabaseAuthClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);
    await signOutSupabase();
    expect(mock.signOut).toHaveBeenCalledTimes(1);
  });
});
