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

export function translateSupabaseAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Correo o contraseña incorrectos.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Debes verificar tu correo electrónico antes de iniciar sesión.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'Ya existe una cuenta registrada con este correo electrónico.';
  }
  if (lower.includes('password should be at least')) {
    return 'La contraseña debe tener al menos 8 caracteres.';
  }
  if (lower.includes('new password should be different')) {
    return 'La nueva contraseña debe ser distinta a la contraseña actual.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Demasiados intentos en poco tiempo. Espera unos minutos antes de volver a intentar.';
  }
  if (lower.includes('network') || lower.includes('failed to fetch')) {
    return 'No se pudo conectar con Supabase. Revisa tu conexión a internet.';
  }
  if (lower.includes('auth session missing')) {
    return 'No hay una sesión de recuperación activa. Solicita un nuevo enlace.';
  }
  return message;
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

function normalizeThemePreference(value: string | null | undefined): ThemePreference {
  if (value === 'light' || value === 'dark' || value === 'system') return value;
  return 'system';
}

function normalizeNotificationPreferences(
  raw: Partial<NotificationPreferences> | null | undefined
): NotificationPreferences {
  return {
    in_app: typeof raw?.in_app === 'boolean' ? raw.in_app : true,
    email_summary: typeof raw?.email_summary === 'boolean' ? raw.email_summary : true,
    reminder_48h: typeof raw?.reminder_48h === 'boolean' ? raw.reminder_48h : true,
  };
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
    throw new Error(`No fue posible consultar tu perfil: ${profileError.message}`);
  }
  if (!profileRow) {
    throw new Error(
      'Tu usuario existe en autenticación, pero aún no tiene perfil creado en la base de datos.'
    );
  }

  const { data: privateRow, error: privateError } = await client
    .from('profile_private')
    .select('user_id, email, theme_preference, notification_preferences, updated_at')
    .eq('user_id', user.id)
    .maybeSingle<SupabaseProfilePrivateRow>();

  if (privateError) {
    throw new Error(
      `No fue posible consultar tus preferencias privadas: ${privateError.message}`
    );
  }

  const { data: membershipRow, error: membershipError } = await client
    .from('organization_memberships')
    .select('organization_id, user_id, status, validated_at, validated_by, created_at')
    .eq('organization_id', MAIN_ORGANIZATION_ID)
    .eq('user_id', user.id)
    .maybeSingle<SupabaseOrganizationMembershipRow>();

  if (membershipError) {
    throw new Error(
      `No fue posible verificar tu membresía en la iglesia: ${membershipError.message}`
    );
  }

  const membershipStatus: MembershipCheckStatus = membershipRow
    ? membershipRow.status
    : 'no_membership';

  let permissions: PermissionAssignment[] = [];
  if (membershipStatus === 'active') {
    const { data: permRows, error: permError } = await client
      .from('permission_assignments')
      .select('id, organization_id, user_id, ministry_id, team_id, permission, created_at')
      .eq('organization_id', MAIN_ORGANIZATION_ID)
      .eq('user_id', user.id);

    if (permError) {
      throw new Error(`No fue posible consultar tus permisos: ${permError.message}`);
    }

    const typedRows = (permRows ?? []) as SupabasePermissionAssignmentRow[];
    permissions = typedRows.map((row) => ({
      id: row.id,
      organization_id: row.organization_id,
      profile_id: row.user_id,
      role: row.permission,
      ministry_id: row.ministry_id,
      team_id: row.team_id,
      created_at: row.created_at,
    }));
  }

  const effectiveStatus =
    membershipStatus === 'no_membership' ? 'rejected' : membershipStatus;

  const profile: Profile = {
    id: profileRow.id,
    full_name: profileRow.full_name,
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
}): Promise<{ needsEmailConfirmation: boolean }> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.signUp({
    email: params.email.trim().toLowerCase(),
    password: params.password,
    options: {
      data: {
        full_name: params.fullName.trim(),
      },
      emailRedirectTo: `${window.location.origin}/login`,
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

export async function signOutSupabase(): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.auth.signOut();
  if (error) {
    const translated = translateSupabaseAuthError(error.message);
    if (translated === error.message) {
      throw new Error(`No se pudo cerrar sesión en Supabase: ${error.message}`);
    }
    throw new Error(translated);
  }
}

export async function sendSupabasePasswordReset(email: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${window.location.origin}/reset-password`,
  });
  if (error) {
    throw new Error(translateSupabaseAuthError(error.message));
  }
}

export async function updateSupabasePassword(newPassword: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.auth.updateUser({
    password: newPassword,
  });
  if (error) {
    throw new Error(translateSupabaseAuthError(error.message));
  }
}

/**
 * Integración preparada para Google OAuth en Supabase Auth.
 * Debe permanecer deshabilitada en la UI hasta configurar el proveedor Google en el proyecto Supabase.
 */
export async function prepareGoogleOAuthSignIn(): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/inicio`,
    },
  });
  if (error) {
    throw new Error(translateSupabaseAuthError(error.message));
  }
}

export async function updateOwnSupabaseProfile(params: {
  userId: string;
  fullName: string;
  avatarUrl: string;
}): Promise<{ full_name: string; avatar_url: string | null; updated_at: string }> {
  if (!isValidHttpUrlOrEmpty(params.avatarUrl)) {
    throw new Error('La URL del avatar debe comenzar con https:// o http://.');
  }
  const client = getSupabaseClient();
  const nowIso = new Date().toISOString();
  const cleanAvatar = params.avatarUrl.trim() || null;

  const { data, error } = await client
    .from('profiles')
    .update({
      full_name: params.fullName.trim(),
      avatar_url: cleanAvatar,
      updated_at: nowIso,
    })
    .eq('id', params.userId)
    .select('full_name, avatar_url, updated_at')
    .single();

  if (error) {
    throw new Error(`No se pudo actualizar el perfil: ${error.message}`);
  }

  return data as { full_name: string; avatar_url: string | null; updated_at: string };
}

export async function updateOwnSupabasePrivatePreferences(params: {
  userId: string;
  themePreference?: ThemePreference;
  notificationPreferences?: NotificationPreferences;
}): Promise<void> {
  const client = getSupabaseClient();
  const nowIso = new Date().toISOString();
  const payload: {
    theme_preference?: ThemePreference;
    notification_preferences?: NotificationPreferences;
    updated_at: string;
  } = {
    updated_at: nowIso,
  };

  if (params.themePreference !== undefined) {
    payload.theme_preference = params.themePreference;
  }
  if (params.notificationPreferences !== undefined) {
    payload.notification_preferences = params.notificationPreferences;
  }

  const { error } = await client
    .from('profile_private')
    .update(payload)
    .eq('user_id', params.userId);

  if (error) {
    throw new Error(`No se pudieron guardar tus preferencias: ${error.message}`);
  }
}
