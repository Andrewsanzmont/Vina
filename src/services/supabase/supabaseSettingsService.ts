import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type {
  SupabaseOrganizationRow,
  SupabaseOrganizationSettings,
  SupabaseRoleCompatibilityRow,
  UUID,
} from '../../types/domain';
import { translateSupabaseServiceError } from './supabasePersonalCalendarService';

export const DEFAULT_ORGANIZATION_SETTINGS: Required<
  Pick<
    SupabaseOrganizationSettings,
    | 'availability_deadline_day'
    | 'monthly_turn_warning'
    | 'consecutive_weeks_warning'
    | 'reminder_hours'
    | 'warn_double_meeting'
  >
> = {
  availability_deadline_day: 25,
  monthly_turn_warning: 6,
  consecutive_weeks_warning: 3,
  reminder_hours: 48,
  warn_double_meeting: false,
};

export const ORGANIZATION_FULL_SELECT_COLUMNS =
  'id, name, description, logo_url, timezone, settings, created_at, updated_at';

export const ROLE_COMPATIBILITY_SELECT_COLUMNS =
  'id, organization_id, ministry_a_id, ministry_b_id, role_a_id, role_b_id, is_compatible, description, created_by, created_at, updated_at';

export interface NormalizedOrganizationSettings {
  availability_deadline_day: number;
  monthly_turn_warning: number;
  consecutive_weeks_warning: number;
  reminder_hours: number;
  warn_double_meeting: boolean;
}

export function normalizeSupabaseOrganizationSettings(
  raw: SupabaseOrganizationSettings | null | undefined
): NormalizedOrganizationSettings {
  const deadline = Number(raw?.availability_deadline_day);
  const monthly = Number(raw?.monthly_turn_warning);
  const consecutive = Number(raw?.consecutive_weeks_warning);
  const reminder = Number(raw?.reminder_hours);

  return {
    availability_deadline_day:
      Number.isInteger(deadline) && deadline >= 1 && deadline <= 31
        ? deadline
        : DEFAULT_ORGANIZATION_SETTINGS.availability_deadline_day,
    monthly_turn_warning:
      Number.isInteger(monthly) && monthly >= 1 && monthly <= 100
        ? monthly
        : DEFAULT_ORGANIZATION_SETTINGS.monthly_turn_warning,
    consecutive_weeks_warning:
      Number.isInteger(consecutive) && consecutive >= 1 && consecutive <= 52
        ? consecutive
        : DEFAULT_ORGANIZATION_SETTINGS.consecutive_weeks_warning,
    reminder_hours:
      Number.isFinite(reminder) && reminder > 0
        ? reminder
        : DEFAULT_ORGANIZATION_SETTINGS.reminder_hours,
    warn_double_meeting:
      typeof raw?.warn_double_meeting === 'boolean'
        ? raw.warn_double_meeting
        : DEFAULT_ORGANIZATION_SETTINGS.warn_double_meeting,
  };
}

export interface UpdateOrganizationSettingsInput {
  organizationId?: UUID;
  availabilityDeadlineDay: number;
  monthlyTurnWarning: number;
  consecutiveWeeksWarning: number;
  warnDoubleMeeting: boolean;
}

export function validateOrganizationSettingsInput(
  input: UpdateOrganizationSettingsInput
): string | null {
  if (
    !Number.isInteger(input.availabilityDeadlineDay) ||
    input.availabilityDeadlineDay < 1 ||
    input.availabilityDeadlineDay > 31
  ) {
    return 'El día límite de disponibilidad debe ser un número entero entre 1 y 31.';
  }
  if (
    !Number.isInteger(input.monthlyTurnWarning) ||
    input.monthlyTurnWarning < 1 ||
    input.monthlyTurnWarning > 100
  ) {
    return 'La advertencia mensual debe estar entre 1 y 100 reuniones.';
  }
  if (
    !Number.isInteger(input.consecutiveWeeksWarning) ||
    input.consecutiveWeeksWarning < 1 ||
    input.consecutiveWeeksWarning > 52
  ) {
    return 'Las semanas consecutivas deben estar entre 1 y 52.';
  }
  if (typeof input.warnDoubleMeeting !== 'boolean') {
    return 'El indicador de advertencia por doble reunión debe ser verdadero o falso.';
  }
  return null;
}

export function buildUpdateSettingsRpcParams(input: UpdateOrganizationSettingsInput) {
  const validationError = validateOrganizationSettingsInput(input);
  if (validationError) {
    throw new Error(validationError);
  }
  return {
    p_organization_id: input.organizationId ?? MAIN_ORGANIZATION_ID,
    p_availability_deadline_day: input.availabilityDeadlineDay,
    p_monthly_turn_warning: input.monthlyTurnWarning,
    p_consecutive_weeks_warning: input.consecutiveWeeksWarning,
    p_warn_double_meeting: input.warnDoubleMeeting,
  };
}

export interface SetRoleCompatibilityInput {
  organizationId?: UUID;
  firstRoleId: UUID;
  secondRoleId: UUID;
  isCompatible: boolean;
  description?: string | null;
}

export function validateRoleCompatibilityInput(
  input: SetRoleCompatibilityInput
): string | null {
  if (!input.firstRoleId || !input.secondRoleId) {
    return 'Debes seleccionar ambas funciones para configurar la regla de compatibilidad.';
  }
  if (input.firstRoleId === input.secondRoleId) {
    return 'No puedes seleccionar la misma función en ambos campos.';
  }
  return null;
}

export function buildSetRoleCompatibilityRpcParams(input: SetRoleCompatibilityInput) {
  const validationError = validateRoleCompatibilityInput(input);
  if (validationError) {
    throw new Error(validationError);
  }
  const cleanDescription = input.description?.trim() ?? '';
  return {
    p_organization_id: input.organizationId ?? MAIN_ORGANIZATION_ID,
    p_role_a_id: input.firstRoleId,
    p_role_b_id: input.secondRoleId,
    p_is_compatible: input.isCompatible,
    p_description: cleanDescription.length > 0 ? cleanDescription : null,
  };
}

export function findExistingCompatibilityRule(
  rules: SupabaseRoleCompatibilityRow[],
  roleAId: UUID,
  roleBId: UUID
): SupabaseRoleCompatibilityRow | null {
  if (!roleAId || !roleBId || roleAId === roleBId) return null;
  return (
    rules.find(
      (r) =>
        (r.role_a_id === roleAId && r.role_b_id === roleBId) ||
        (r.role_a_id === roleBId && r.role_b_id === roleAId)
    ) ?? null
  );
}

export async function fetchSupabaseOrganization(
  organizationId = MAIN_ORGANIZATION_ID
): Promise<SupabaseOrganizationRow> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('organizations')
    .select(ORGANIZATION_FULL_SELECT_COLUMNS)
    .eq('id', organizationId)
    .maybeSingle<SupabaseOrganizationRow>();

  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  if (!data) {
    throw new Error('No se encontró la organización principal en Supabase.');
  }
  return data;
}

export async function updateSupabaseOrganizationSettings(
  input: UpdateOrganizationSettingsInput
): Promise<unknown> {
  const client = getSupabaseClient();
  const params = buildUpdateSettingsRpcParams(input);
  const { data, error } = await client.rpc('vc_update_settings', params);
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return data;
}

export async function fetchSupabaseRoleCompatibilities(
  organizationId = MAIN_ORGANIZATION_ID
): Promise<SupabaseRoleCompatibilityRow[]> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('role_compatibility')
    .select(ROLE_COMPATIBILITY_SELECT_COLUMNS)
    .eq('organization_id', organizationId)
    .order('updated_at', { ascending: false });

  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return (data ?? []) as SupabaseRoleCompatibilityRow[];
}

export async function setSupabaseRoleCompatibility(
  input: SetRoleCompatibilityInput
): Promise<unknown> {
  const client = getSupabaseClient();
  const params = buildSetRoleCompatibilityRpcParams(input);
  const { data, error } = await client.rpc('vc_set_role_compatibility', params);
  if (error) {
    // Mostrar el mensaje real devuelto por Supabase (ej. cuando una planificación publicada depende de la regla)
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return data;
}
