import type { User } from '@supabase/supabase-js';
import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type {
  MembershipCheckStatus,
  NotificationPreferences,
  PermissionAssignment,
  Profile,
  SupabaseOrganizationMembershipRow,
  SupabasePermissionAssignmentRow,
  SupabaseProfilePrivateRow,
  SupabaseProfileRow,
  ThemePreference,
} from '../../types/domain';

export interface SupabaseAuthSessionPayload {
  user: User;
  profile: Profile;
  membershipStatus: MembershipCheckStatus;
  permissions: PermissionAssignment[];
}

export const PASSWORD_MIN_LENGTH = 8;
export const EMAIL_RESEND_COOLDOWN_SECONDS = 60;

export interface UserPasswordAuthStatus {
  hasEmailPassword: boolean;
  hasGoogle: boolean;
  isGoogleOnly: boolean;
}

export function validatePasswordRule(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  }
  return null;
}

export function validatePasswordWithConfirmation(
  password: string,
  confirmPassword: string
): string | null {
  const ruleError = validatePasswordRule(password);
  if (ruleError) return ruleError;
  if (password !== confirmPassword) {
    return 'Las contraseñas no coinciden.';
  }
  return null;
}

export function isReauthenticationRequiredError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('reauthentication_needed') ||
    lower.includes('requires reauthentication') ||
    lower.includes('reauth_nonce_missing') ||
    lower.includes('código de 8 dígitos')
  );
}

export function getUserPasswordAuthStatus(
  user: User | null | undefined
): UserPasswordAuthStatus {
  if (!user) {
    return { hasEmailPassword: false, hasGoogle: false, isGoogleOnly: false };
  }
  const identityProviders = Array.isArray(user.identities)
    ? user.identities
        .map((id) => (typeof id.provider === 'string' ? id.provider.toLowerCase() : ''))
        .filter(Boolean)
    : [];
  const rawAppProviders = (user.app_metadata as Record<string, unknown> | undefined)?.providers;
  const appProviders = Array.isArray(rawAppProviders)
    ? rawAppProviders
        .map((p) => (typeof p === 'string' ? p.toLowerCase() : ''))
        .filter(Boolean)
    : [];
  const singleProvider =
    typeof (user.app_metadata as Record<string, unknown> | undefined)?.provider === 'string'
      ? String((user.app_metadata as Record<string, unknown>).provider).toLowerCase()
      : '';

  const allProviders = new Set<string>([
    ...identityProviders,
    ...appProviders,
    ...(singleProvider ? [singleProvider] : []),
  ]);

  const hasEmailPassword = allProviders.has('email');
  const hasGoogle = allProviders.has('google');
  return {
    hasEmailPassword,
    hasGoogle,
    isGoogleOnly: hasGoogle && !hasEmailPassword,
  };
}

export function translateSupabaseAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return 'Correo o contraseña incorrectos.';
  }
  if (lower.includes('email not confirmed') || lower.includes('email_not_confirmed')) {
    return 'Debes verificar tu correo electrónico antes de iniciar sesión.';
  }
  if (
    lower.includes('user already registered') ||
    lower.includes('already been registered') ||
    lower.includes('user_already_exists') ||
    lower.includes('email_exists')
  ) {
    return 'Ya existe una cuenta registrada con este correo electrónico.';
  }
  if (lower.includes('password should be at least') || lower.includes('weak_password')) {
    return `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  }
  if (
    lower.includes('new password should be different') ||
    lower.includes('same_password') ||
    lower.includes('different from the old password')
  ) {
    return 'La nueva contraseña debe ser distinta a la contraseña actual.';
  }
  if (
    lower.includes('reauthentication_needed') ||
    lower.includes('requires reauthentication')
  ) {
    return 'Por seguridad, debes verificar tu identidad con el código de 8 dígitos enviado a tu correo antes de actualizar tu contraseña.';
  }
  if (
    lower.includes('reauthentication_not_valid') ||
    lower.includes('reauth_nonce_missing') ||
    lower.includes('invalid nonce')
  ) {
    return 'El código de verificación de 8 dígitos es incorrecto o expiró. Solicita un nuevo código e intenta nuevamente.';
  }
  if (
    lower.includes('otp_expired') ||
    lower.includes('email link is invalid or has expired') ||
    lower.includes('token has expired')
  ) {
    return 'El enlace o código de verificación expiró o ya fue utilizado. Solicita uno nuevo.';
  }
  if (
    lower.includes('access_denied') ||
    lower.includes('user denied') ||
    lower.includes('user_cancelled') ||
    lower.includes('popup_closed') ||
    lower.includes('cancelled') ||
    lower.includes('canceled')
  ) {
    return 'Cancelaste el inicio de sesión con Google. Puedes volver a intentarlo cuando quieras.';
  }
  if (
    lower.includes('provider is not enabled') ||
    lower.includes('unsupported provider') ||
    lower.includes('provider_disabled') ||
    lower.includes('email_provider_disabled')
  ) {
    return 'Este método de autenticación aún no está habilitado en el servidor.';
  }
  if (
    lower.includes('org_internal') ||
    lower.includes('access_blocked') ||
    lower.includes('unverified') ||
    lower.includes('test user') ||
    lower.includes('unauthorized_client') ||
    lower.includes('redirect_uri_mismatch') ||
    lower.includes('disallowed_useragent')
  ) {
    return 'Tu cuenta de Google no está autorizada para acceder en este entorno o la aplicación se encuentra en modo de pruebas. Comunícate con la administración.';
  }
  if (
    lower.includes('auth session missing') ||
    lower.includes('session_not_found') ||
    lower.includes('session_expired') ||
    lower.includes('refresh_token_not_found') ||
    lower.includes('jwt expired') ||
    lower.includes('bad_jwt') ||
    lower.includes('invalid_grant') ||
    lower.includes('flow_state_not_found') ||
    lower.includes('flow_state_expired') ||
    lower.includes('bad_code_verifier') ||
    lower.includes('code verifier') ||
    lower.includes('pkce')
  ) {
    return 'Tu sesión o enlace de autenticación expiró, ya fue utilizado o debe abrirse en el mismo navegador donde lo solicitaste.';
  }
  if (
    lower.includes('unable to exchange external code') ||
    lower.includes('bad_oauth_state') ||
    lower.includes('oauth state') ||
    lower.includes('invalid_request') ||
    lower.includes('server_error') ||
    lower.includes('temporarily_unavailable') ||
    lower.includes('unspecified_code') ||
    lower.includes('implicit grant') ||
    lower.includes('not a valid pkce')
  ) {
    return 'Ocurrió un problema durante el retorno desde Google. Por favor intenta nuevamente.';
  }
  if (
    lower.includes('over_email_send_rate_limit') ||
    lower.includes('over_request_rate_limit') ||
    lower.includes('email rate limit') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('for security purposes, you can only request this after')
  ) {
    return 'Se alcanzó temporalmente el límite de envíos o intentos. Espera al menos 60 segundos antes de volver a intentarlo.';
  }
  if (
    lower.includes('email_address_not_authorized') ||
    lower.includes('email_address_invalid') ||
    lower.includes('error sending') ||
    lower.includes('smtp') ||
    lower.includes('unexpected_failure')
  ) {
    return 'El proveedor de correo no pudo procesar este envío en este momento. Revisa la dirección ingresada, espera unos minutos o contacta a la administración.';
  }
  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('load failed') ||
    lower.includes('timeout')
  ) {
    return 'No se pudo conectar con el servicio de autenticación. Revisa tu conexión a internet.';
  }
  if (lower.includes('no fue posible consultar') || lower.includes('no fue posible verificar')) {
    return message;
  }
  return 'No fue posible completar la autenticación. Intenta nuevamente en unos momentos.';
}

function resolveCleanOrigin(origin?: string): string {
  const rawOrigin =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  const cleanOrigin = rawOrigin.trim().replace(/\/+$/, '');
  if (!cleanOrigin) {
    throw new Error('No fue posible determinar el origen actual de la aplicación.');
  }
  return cleanOrigin;
}

export function buildSignupEmailRedirectUrl(origin?: string): string {
  return `${resolveCleanOrigin(origin)}/login`;
}

export function buildPasswordResetRedirectUrl(origin?: string): string {
  return `${resolveCleanOrigin(origin)}/restablecer-contrasena`;
}

export function buildGoogleOAuthRedirectUrl(origin?: string): string {
  return `${resolveCleanOrigin(origin)}/login`;
}

export function buildGoogleOAuthOptions(origin?: string): {
  redirectTo: string;
  queryParams: {
    prompt: string;
  };
} {
  return {
    redirectTo: buildGoogleOAuthRedirectUrl(origin),
    queryParams: {
      prompt: 'select_account',
    },
  };
}

export function hasAuthCallbackParams(search: string, hash: string): boolean {
  const searchParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const callbackKeys = [
    'code',
    'error',
    'error_code',
    'error_description',
    'access_token',
    'refresh_token',
    'token_hash',
    'type',
  ];
  return callbackKeys.some((k) => searchParams.has(k) || hashParams.has(k));
}

export const hasOAuthCallbackParams = hasAuthCallbackParams;

export function isPasswordRecoveryCallbackParams(search: string, hash: string): boolean {
  const searchParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  return (
    searchParams.get('type') === 'recovery' || hashParams.get('type') === 'recovery'
  );
}

export function extractAuthCallbackError(search: string, hash: string): string | null {
  const searchParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const rawParts = [
    searchParams.get('error_description'),
    hashParams.get('error_description'),
    searchParams.get('error_code'),
    hashParams.get('error_code'),
    searchParams.get('error'),
    hashParams.get('error'),
  ].filter((part): part is string => Boolean(part && part.trim()));

  if (rawParts.length === 0) return null;
  return translateSupabaseAuthError(rawParts.join(' '));
}

export const extractOAuthCallbackError = extractAuthCallbackError;

function readDisplayNameFallback(user: User): string {
  const meta = user.user_metadata as Record<string, unknown> | undefined;
  const fromFullName =
    typeof meta?.full_name === 'string' && meta.full_name.trim()
      ? meta.full_name.trim()
      : null;
  if (fromFullName) return fromFullName;
  const fromName =
    typeof meta?.name === 'string' && meta.name.trim() ? meta.name.trim() : null;
  if (fromName) return fromName;
  if (user.email?.trim()) return user.email.trim();
  return 'Usuario';
}

export function isValidHttpUrlOrEmpty(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isValidThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

function normalizeThemePreference(value: string | null | undefined): ThemePreference {
  if (isValidThemePreference(value)) return value;
  return 'system';
}

export function normalizeNotificationPreferences(
  raw: Record<string, unknown> | Partial<NotificationPreferences> | null | undefined
): NotificationPreferences {
  const source = raw && typeof raw === 'object' ? { ...raw } : {};
  const emailEnabled =
    typeof source.email_enabled === 'boolean'
      ? source.email_enabled
      : typeof source.email_summary === 'boolean'
      ? source.email_summary
      : true;
  const remindersEnabled =
    typeof source.reminders_enabled === 'boolean'
      ? source.reminders_enabled
      : typeof source.reminder_48h === 'boolean'
      ? source.reminder_48h
      : true;
  const inApp = typeof source.in_app === 'boolean' ? source.in_app : true;

  return {
    ...source,
    in_app: inApp,
    email_summary: emailEnabled,
    reminder_48h: remindersEnabled,
    email_enabled: emailEnabled,
    reminders_enabled: remindersEnabled,
  };
}

export function mergeNotificationPreferencesJson(
  existingRaw: Record<string, unknown> | null | undefined,
  updates: Partial<NotificationPreferences>
): Record<string, unknown> {
  const base = existingRaw && typeof existingRaw === 'object' ? { ...existingRaw } : {};
  const merged: Record<string, unknown> = { ...base };

  if (typeof updates.email_enabled === 'boolean') {
    merged.email_enabled = updates.email_enabled;
    if ('email_summary' in base) {
      merged.email_summary = updates.email_enabled;
    }
  } else if (typeof updates.email_summary === 'boolean') {
    merged.email_enabled = updates.email_summary;
    merged.email_summary = updates.email_summary;
  }

  if (typeof updates.reminders_enabled === 'boolean') {
    merged.reminders_enabled = updates.reminders_enabled;
    if ('reminder_48h' in base) {
      merged.reminder_48h = updates.reminders_enabled;
    }
  } else if (typeof updates.reminder_48h === 'boolean') {
    merged.reminders_enabled = updates.reminder_48h;
    merged.reminder_48h = updates.reminder_48h;
  }

  if (typeof updates.in_app === 'boolean') {
    merged.in_app = updates.in_app;
  }

  return merged;
}

function wrapLoadStateError(
  friendlyMessage: string,
  error: { message?: string; code?: string; status?: number }
): Error {
  return Object.assign(new Error(friendlyMessage), {
    originalCode: error.code,
    originalMessage: error.message,
    status: error.status,
  });
}

/**
 * Carga perfil, preferencias privadas, membresía en Iglesia Viña Los Ángeles
 * y permisos reales (solo si la membresía está activa).
 */
export async function loadAuthenticatedUserState(
  user: User
): Promise<SupabaseAuthSessionPayload> {
  const client = getSupabaseClient();

  const { data: profileRow, error: profileError } = await client
    .from('profiles')
    .select('id, full_name, avatar_url, created_at, updated_at')
    .eq('id', user.id)
    .maybeSingle<SupabaseProfileRow>();

  if (profileError) {
    throw wrapLoadStateError(
      'No fue posible consultar tu perfil en este momento. Intenta nuevamente.',
      profileError
    );
  }
  if (!profileRow) {
    throw new Error(
      'Tu usuario autenticó correctamente, pero aún no tiene perfil creado en la organización. Comunícate con la administración.'
    );
  }

  const { data: privateRow, error: privateError } = await client
    .from('profile_private')
    .select('user_id, email, theme_preference, notification_preferences, updated_at')
    .eq('user_id', user.id)
    .maybeSingle<SupabaseProfilePrivateRow>();

  if (privateError) {
    throw wrapLoadStateError(
      'No fue posible consultar tus preferencias privadas. Intenta nuevamente.',
      privateError
    );
  }

  const { data: membershipRow, error: membershipError } = await client
    .from('organization_memberships')
    .select('organization_id, user_id, status, validated_at, validated_by, created_at')
    .eq('organization_id', MAIN_ORGANIZATION_ID)
    .eq('user_id', user.id)
    .maybeSingle<SupabaseOrganizationMembershipRow>();

  if (membershipError) {
    throw wrapLoadStateError(
      'No fue posible verificar tu membresía en la iglesia. Por seguridad, el acceso permanece restringido.',
      membershipError
    );
  }

  const membershipStatus: MembershipCheckStatus = membershipRow
    ? membershipRow.status
    : 'no_membership';

  let permissions: PermissionAssignment[] = [];
  if (membershipStatus === 'active') {
    const { data: permRows, error: permError } = await client
      .from('permission_assignments')
      .select('id, organization_id, user_id, ministry_id, area_id, team_id, permission, created_at')
      .eq('organization_id', MAIN_ORGANIZATION_ID)
      .eq('user_id', user.id);

    if (permError) {
      throw wrapLoadStateError(
        'No fue posible consultar tus permisos ministeriales. Intenta nuevamente.',
        permError
      );
    }

    const typedRows = (permRows ?? []) as SupabasePermissionAssignmentRow[];
    permissions = typedRows.map((row) => ({
      id: row.id,
      organization_id: row.organization_id,
      profile_id: row.user_id,
      role: row.permission,
      ministry_id: row.ministry_id,
      area_id: row.area_id ?? null,
      team_id: row.team_id,
      created_at: row.created_at,
    }));
  }

  const effectiveStatus =
    membershipStatus === 'no_membership' ? 'rejected' : membershipStatus;

  const profile: Profile = {
    id: profileRow.id,
    full_name: profileRow.full_name?.trim() || readDisplayNameFallback(user),
    email: user.email ?? privateRow?.email ?? '',
    avatar_url: profileRow.avatar_url ?? undefined,
    account_status: effectiveStatus,
    theme_preference: normalizeThemePreference(privateRow?.theme_preference),
    notification_preferences: normalizeNotificationPreferences(
      privateRow?.notification_preferences
    ),
    onboarding_completed: true,
    email_verified: Boolean(user.email_confirmed_at),
    created_at: profileRow.created_at,
    updated_at: profileRow.updated_at,
  };

  return {
    user,
    profile,
    membershipStatus,
    permissions,
  };
}

export async function signUpWithSupabase(params: {
  fullName: string;
  email: string;
  password: string;
  origin?: string;
}): Promise<{ needsEmailConfirmation: boolean }> {
  const ruleError = validatePasswordRule(params.password);
  if (ruleError) {
    throw new Error(ruleError);
  }
  const client = getSupabaseClient();
  const { data, error } = await client.auth.signUp({
    email: params.email.trim().toLowerCase(),
    password: params.password,
    options: {
      data: {
        full_name: params.fullName.trim(),
      },
      emailRedirectTo: buildSignupEmailRedirectUrl(params.origin),
    },
  });

  if (error) {
    throw new Error(translateSupabaseAuthError(error.message));
  }

  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    throw new Error('Ya existe una cuenta registrada con este correo electrónico.');
  }

  return {
    needsEmailConfirmation: !data.session,
  };
}

export async function resendSignupConfirmation(
  email: string,
  origin?: string
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Ingresa un correo electrónico válido para reenviar la confirmación.');
  }
  const client = getSupabaseClient();
  const { error } = await client.auth.resend({
    type: 'signup',
    email: cleanEmail,
    options: {
      emailRedirectTo: buildSignupEmailRedirectUrl(origin),
    },
  });
  if (error) {
    throw new Error(translateSupabaseAuthError(error.message));
  }
}

export async function signInWithSupabasePassword(params: {
  email: string;
  password: string;
}): Promise<SupabaseAuthSessionPayload> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: params.email.trim().toLowerCase(),
    password: params.password,
  });

  if (error) {
    throw new Error(translateSupabaseAuthError(error.message));
  }
  if (!data.user) {
    throw new Error('No se recibió un usuario autenticado desde Supabase.');
  }

  return loadAuthenticatedUserState(data.user);
}

export type SignOutScope = 'local' | 'global';

export interface SignOutSupabaseResult {
  requestedScope: SignOutScope;
  remoteConfirmed: boolean;
  localSessionCleared: boolean;
  warning?: string;
}

function isLikelyTransientSignOutError(message: string): boolean {
  return /failed to fetch|network|timeout|load failed|fetch|offline|\b50[0234]\b/i.test(
    message
  );
}

export async function signOutSupabase(scope: SignOutScope = 'local'): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.auth.signOut({ scope });
  if (error) {
    const translated = translateSupabaseAuthError(error.message);
    if (translated === error.message) {
      throw new Error(`No se pudo cerrar sesión en Supabase: ${error.message}`);
    }
    throw new Error(translated);
  }
}

export async function performSupabaseSignOut(
  scope: SignOutScope = 'local'
): Promise<SignOutSupabaseResult> {
  const client = getSupabaseClient();

  if (scope === 'local') {
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (!error) {
        return {
          requestedScope: 'local',
          remoteConfirmed: true,
          localSessionCleared: true,
        };
      }
      const localSessionCleared = isLikelyTransientSignOutError(error.message);
      return {
        requestedScope: 'local',
        remoteConfirmed: false,
        localSessionCleared,
        warning: localSessionCleared
          ? 'Se cerró tu sesión en este dispositivo, pero no fue posible confirmar la revocación remota por un problema de conexión.'
          : 'Se limpiaron los datos locales de la interfaz, pero no fue posible confirmar el cierre de la sesión en este dispositivo ni su revocación remota.',
      };
    } catch {
      return {
        requestedScope: 'local',
        remoteConfirmed: false,
        localSessionCleared: false,
        warning:
          'Se limpiaron los datos locales de la interfaz, pero ocurrió un error inesperado al cerrar la sesión en este dispositivo.',
      };
    }
  }

  // scope === 'global': intentar revocación global; ante cualquier fallo, ejecutar
  // cierre local mediante el SDK para evitar restaurar la sesión al recargar.
  let globalErrorMessage: string | null = null;
  try {
    const { error } = await client.auth.signOut({ scope: 'global' });
    if (!error) {
      return {
        requestedScope: 'global',
        remoteConfirmed: true,
        localSessionCleared: true,
      };
    }
    globalErrorMessage = error.message;
  } catch (err) {
    globalErrorMessage = err instanceof Error ? err.message : 'Error inesperado';
  }

  let localSessionCleared = false;
  try {
    const { error: localError } = await client.auth.signOut({ scope: 'local' });
    localSessionCleared = !localError || isLikelyTransientSignOutError(localError.message);
  } catch {
    localSessionCleared = false;
  }

  void globalErrorMessage;
  return {
    requestedScope: 'global',
    remoteConfirmed: false,
    localSessionCleared,
    warning: localSessionCleared
      ? 'Se cerró tu sesión en este dispositivo, pero no fue posible confirmar la revocación de tus demás sesiones por un problema de conexión o respuesta del servidor. Inténtalo nuevamente cuando tengas conexión.'
      : 'Se limpiaron los datos locales de la interfaz, pero no fue posible confirmar la revocación de tus demás sesiones ni el retiro completo de la sesión persistida en este dispositivo.',
  };
}

export async function sendSupabasePasswordReset(
  email: string,
  origin?: string
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Ingresa un correo electrónico válido.');
  }
  const client = getSupabaseClient();
  const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: buildPasswordResetRedirectUrl(origin),
  });
  if (error) {
    const lower = error.message.toLowerCase();
    // Nunca revelar si el correo existe o no en la base de usuarios
    if (lower.includes('user_not_found') || lower.includes('user not found')) {
      return;
    }
    throw new Error(translateSupabaseAuthError(error.message));
  }
}

export async function requestPasswordReauthentication(): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.auth.reauthenticate();
  if (error) {
    throw new Error(translateSupabaseAuthError(error.message));
  }
}

export async function updateSupabasePassword(
  newPassword: string,
  nonce?: string
): Promise<void> {
  const ruleError = validatePasswordRule(newPassword);
  if (ruleError) {
    throw new Error(ruleError);
  }
  const client = getSupabaseClient();
  const cleanNonce = nonce?.trim();
  const payload = cleanNonce
    ? { password: newPassword, nonce: cleanNonce }
    : { password: newPassword };
  const { error } = await client.auth.updateUser(payload);
  if (error) {
    throw new Error(translateSupabaseAuthError(error.message));
  }
}

/**
 * Inicia el flujo oficial de Google OAuth mediante Supabase Auth.
 * Redirige dinámicamente a `${window.location.origin}/login` para procesar el retorno
 * antes de enrutar según membresía real en organization_memberships.
 */
export async function signInWithGoogleOAuth(origin?: string): Promise<void> {
  const client = getSupabaseClient();
  const options = buildGoogleOAuthOptions(origin);
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options,
  });
  if (error) {
    throw new Error(translateSupabaseAuthError(error.message));
  }
}

export const prepareGoogleOAuthSignIn = signInWithGoogleOAuth;

type AllowedPublicProfileUpdatePayload = {
  full_name?: string;
  avatar_url?: string | null;
};

export async function updateOwnSupabaseProfile(params: {
  userId: string;
  fullName?: string;
  avatarUrl?: string | null;
}): Promise<{ full_name: string; avatar_url: string | null; updated_at: string }> {
  const userId = params.userId?.trim();
  if (!userId) {
    throw new Error('No se pudo identificar al usuario para actualizar su perfil.');
  }

  // En public.profiles el rol authenticated solo tiene UPDATE sobre
  // full_name y avatar_url (no sobre id, created_at ni updated_at).
  // updated_at lo administra automáticamente el trigger BEFORE UPDATE en Supabase.
  const payload: AllowedPublicProfileUpdatePayload = {};

  if (params.fullName !== undefined) {
    const cleanFullName = params.fullName.trim();
    if (!cleanFullName) {
      throw new Error('El nombre completo es obligatorio.');
    }
    payload.full_name = cleanFullName;
  }

  if (params.avatarUrl !== undefined) {
    const rawAvatar = params.avatarUrl ?? '';
    if (!isValidHttpUrlOrEmpty(rawAvatar)) {
      throw new Error('La URL del avatar debe comenzar con https:// o http://.');
    }
    payload.avatar_url = rawAvatar.trim() || null;
  }

  if (Object.keys(payload).length === 0) {
    throw new Error('No hay campos válidos del perfil para actualizar.');
  }

  const client = getSupabaseClient();
  const { data, error } = await client
    .from('profiles')
    .update(payload)
    .eq('id', userId)
    .select('full_name, avatar_url, updated_at')
    .single<{ full_name: string; avatar_url: string | null; updated_at: string }>();

  if (error) {
    if (error.code === 'PGRST116') {
      throw new Error('No se encontró tu perfil para actualizar.');
    }
    throw new Error(`No se pudo actualizar el perfil: ${error.message}`);
  }

  if (!data) {
    throw new Error('No se actualizó ninguna fila del perfil.');
  }

  return data;
}

type AllowedPrivatePreferencesUpdatePayload = {
  theme_preference?: ThemePreference;
  notification_preferences?: Record<string, unknown>;
};

export interface UpdatedPrivatePreferencesResult {
  themePreference?: ThemePreference;
  notificationPreferences?: NotificationPreferences;
}

export async function updateOwnSupabasePrivatePreferences(params: {
  userId: string;
  themePreference?: ThemePreference;
  notificationPreferences?: Partial<NotificationPreferences>;
}): Promise<UpdatedPrivatePreferencesResult> {
  const userId = params.userId?.trim();
  if (!userId) {
    throw new Error('No se pudo identificar al usuario para guardar sus preferencias.');
  }

  // En public.profile_private el rol authenticated solo tiene UPDATE sobre
  // theme_preference y notification_preferences (no sobre updated_at, email ni user_id).
  const payload: AllowedPrivatePreferencesUpdatePayload = {};

  if (params.themePreference !== undefined) {
    if (!isValidThemePreference(params.themePreference)) {
      throw new Error('La preferencia de apariencia seleccionada no es válida.');
    }
    payload.theme_preference = params.themePreference;
  }

  if (params.themePreference === undefined && params.notificationPreferences === undefined) {
    throw new Error('No hay preferencias válidas para actualizar.');
  }

  const client = getSupabaseClient();

  if (params.notificationPreferences !== undefined) {
    // Leemos el JSON vigente para conservar cualquier propiedad adicional o desconocida existente en BD
    const { data: currentRow, error: readErr } = await client
      .from('profile_private')
      .select('notification_preferences')
      .eq('user_id', userId)
      .maybeSingle<{ notification_preferences: Record<string, unknown> | null }>();

    if (readErr) {
      throw new Error(`No se pudieron leer tus preferencias actuales: ${readErr.message}`);
    }

    const mergedJson = mergeNotificationPreferencesJson(
      currentRow?.notification_preferences ?? null,
      params.notificationPreferences
    );
    payload.notification_preferences = mergedJson;
  }

  if (Object.keys(payload).length === 0) {
    throw new Error('No hay preferencias válidas para actualizar.');
  }

  const { data, error } = await client
    .from('profile_private')
    .update(payload)
    .eq('user_id', userId)
    .select('theme_preference, notification_preferences')
    .single<{
      theme_preference: string | null;
      notification_preferences: Record<string, unknown> | null;
    }>();

  if (error) {
    if (error.code === 'PGRST116') {
      throw new Error('No se encontró tu registro de preferencias para actualizar.');
    }
    throw new Error(`No se pudieron guardar tus preferencias: ${error.message}`);
  }

  if (!data) {
    throw new Error('No se actualizó ninguna fila de preferencias.');
  }

  return {
    themePreference:
      params.themePreference !== undefined
        ? normalizeThemePreference(data.theme_preference)
        : undefined,
    notificationPreferences:
      params.notificationPreferences !== undefined
        ? normalizeNotificationPreferences(data.notification_preferences)
        : undefined,
  };
}
