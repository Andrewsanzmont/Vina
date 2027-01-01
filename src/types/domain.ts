export type UUID = string;

export type AccountStatus = 'pending' | 'active' | 'suspended' | 'rejected';

export type ThemePreference = 'light' | 'dark' | 'system';

export type PermissionRoleType =
  | 'superadmin'
  | 'general_admin'
  | 'organization_admin'
  | 'ministry_leader'
  | 'area_leader'
  | 'team_leader'
  | 'server';

export type MinistryStatus = 'active' | 'archived';

export type EventStatus = 'scheduled' | 'cancelled';

export type EventType =
  | 'Reunión dominical'
  | 'Ensayo'
  | 'Conferencia'
  | 'Reunión especial';

export type PlanningStatus =
  | 'unplanned'
  | 'draft'
  | 'published'
  | 'draft_with_pending_changes';

export type AssignmentConfirmationStatus =
  | 'pending'
  | 'confirmed'
  | 'rejected'
  | 'replacement_requested'
  | 'cancelled';

export type AvailabilityType = 'single' | 'multiple' | 'range' | 'recurring';

export type ReplacementStatus =
  | 'open'
  | 'pending_leader'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export type NotificationType =
  | 'planning_published'
  | 'shift_changed'
  | 'shift_rejected'
  | 'replacement_requested'
  | 'replacement_approved'
  | 'event_cancelled'
  | 'join_requested'
  | 'join_approved'
  | 'unavailability_conflict'
  | 'service_reminder';

export type RecurrenceFrequency = 'weekly' | 'biweekly' | 'monthly' | 'custom';

export interface NotificationPreferences {
  in_app: boolean;
  email_summary: boolean;
  reminder_48h: boolean;
  email_enabled?: boolean;
  reminders_enabled?: boolean;
  [key: string]: unknown;
}

export interface OrganizationSettings {
  availability_deadline_day: number; // Día límite mensual (ej. 15)
  overload_max_monthly_shifts: number; // Ej. 4
  overload_max_consecutive_weeks: number; // Ej. 3
  primary_color: string; // #DC8541
  secondary_color: string; // #202020
  reminder_hours_before_arrival: number; // 48
}

export interface Organization {
  id: UUID;
  name: string;
  description: string;
  logo_url?: string;
  timezone: string; // America/Santiago
  settings: OrganizationSettings;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: UUID;
  full_name: string;
  email: string;
  phone?: string;
  avatar_url?: string;
  account_status: AccountStatus;
  theme_preference: ThemePreference;
  notification_preferences: NotificationPreferences;
  onboarding_completed: boolean;
  email_verified: boolean;
  created_at: string;
  updated_at: string;
}

export type MembershipCheckStatus = AccountStatus | 'no_membership';

export interface SupabaseProfileRow {
  id: UUID;
  full_name: string;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupabaseProfilePrivateRow {
  user_id: UUID;
  email: string;
  theme_preference: string | null;
  notification_preferences: Partial<NotificationPreferences> | null;
  updated_at: string;
}

export interface SupabaseOrganizationMembershipRow {
  organization_id: UUID;
  user_id: UUID;
  status: AccountStatus;
  validated_at: string | null;
  validated_by: UUID | null;
  created_at: string;
}

export type SupabasePermissionType =
  | 'organization_admin'
  | 'ministry_leader'
  | 'area_leader'
  | 'team_leader';

export interface SupabasePermissionAssignmentRow {
  id: UUID;
  organization_id: UUID;
  user_id: UUID;
  ministry_id: UUID | null;
  area_id?: UUID | null;
  team_id: UUID | null;
  permission: SupabasePermissionType;
  created_at: string;
}

export type SupabaseMinistryStatus = 'active' | 'archived';
export type SupabaseJoinRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface SupabaseMinistryRow {
  id: UUID;
  organization_id: UUID;
  name: string;
  description: string | null;
  icon: string | null;
  color: string | null;
  status: SupabaseMinistryStatus;
  created_at: string;
  updated_at: string;
}

export interface SupabaseMinistryAreaRow {
  id: UUID;
  ministry_id: UUID;
  parent_area_id: UUID | null;
  name: string;
  description: string | null;
  status: SupabaseMinistryStatus;
  created_at: string;
}

export interface SupabaseTeamRow {
  id: UUID;
  ministry_id: UUID;
  area_id: UUID | null;
  name: string;
  description: string | null;
  status: SupabaseMinistryStatus;
  created_at: string;
}

export interface SupabaseServiceRoleRow {
  id: UUID;
  ministry_id: UUID;
  area_id: UUID | null;
  name: string;
  description: string | null;
  status: SupabaseMinistryStatus;
  created_at: string;
}

export interface SupabaseMinistryMembershipRow {
  ministry_id: UUID;
  organization_id: UUID;
  user_id: UUID;
  status: SupabaseMinistryStatus;
  created_at: string;
}

export interface SupabaseMinistryAreaMembershipRow {
  ministry_id: UUID;
  area_id: UUID;
  user_id: UUID;
  status: SupabaseMinistryStatus;
  created_at: string;
  updated_at?: string;
}

export interface SupabaseTeamMembershipRow {
  team_id: UUID;
  ministry_id: UUID;
  user_id: UUID;
  status: SupabaseMinistryStatus;
  created_at: string;
}

export interface SupabaseUserServiceRoleRow {
  service_role_id: UUID;
  ministry_id: UUID;
  user_id: UUID;
  status: SupabaseMinistryStatus;
  created_at: string;
}

export interface SupabaseMinistryJoinRequestRow {
  id: UUID;
  organization_id: UUID;
  ministry_id: UUID;
  user_id: UUID;
  status: SupabaseJoinRequestStatus;
  created_at: string;
  resolved_at: string | null;
  resolved_by: UUID | null;
}

export type SupabaseEventStatus = 'scheduled' | 'cancelled' | 'completed';
export type SupabaseEventSeriesStatus = 'active' | 'archived';
export type SupabaseEventMinistryStatus = 'active' | 'cancelled';
export type SupabaseRecurringFrequency = 'daily' | 'weekly' | 'monthly';
export type SupabaseRecurringScope = 'single' | 'next' | 'following' | 'future';
export type SupabasePlanningRevisionStatus = 'draft' | 'published' | 'superseded' | 'cancelled';
export type SupabasePublicationBatchStatus = 'published' | 'cancelled';
export type SupabaseAssignmentStatus =
  | 'pending'
  | 'confirmed'
  | 'rejected'
  | 'replacement_requested'
  | 'cancelled';
export type SupabasePublishedAssignmentStatus = SupabaseAssignmentStatus;

export interface SupabaseEventRow {
  id: UUID;
  organization_id: UUID;
  series_id: UUID | null;
  recurrence_key: string | null;
  name: string;
  event_type: string | null;
  description: string | null;
  location: string | null;
  instructions: string | null;
  starts_at: string;
  ends_at: string;
  arrival_at: string | null;
  rehearsal_starts_at: string | null;
  rehearsal_ends_at: string | null;
  status: SupabaseEventStatus;
  created_by: UUID;
  created_at: string;
  updated_at: string;
}

export interface SupabaseEventSeriesRow {
  id: UUID;
  organization_id: UUID;
  name: string;
  description: string | null;
  start_date: string;
  end_date: string;
  timezone: string;
  recurrence_rule: string | null;
  meeting_times: string[];
  exceptions: string[];
  duration_minutes: number;
  location: string | null;
  instructions: string | null;
  status: SupabaseEventSeriesStatus;
  created_by: UUID;
  created_at: string;
  updated_at: string;
}

export interface SupabaseEventMinistryRow {
  id: UUID;
  organization_id: UUID;
  event_id: UUID;
  ministry_id: UUID;
  arrival_at: string | null;
  preparation_starts_at: string | null;
  rehearsal_starts_at: string | null;
  rehearsal_ends_at: string | null;
  instructions: string | null;
  status: SupabaseEventMinistryStatus;
  created_at: string;
  updated_at: string;
}

export interface SupabasePlanningRevisionRow {
  id: UUID;
  organization_id: UUID;
  event_id: UUID;
  ministry_id: UUID;
  area_id?: UUID | null;
  version: number;
  status: SupabasePlanningRevisionStatus;
  publication_batch_id: UUID | null;
  created_by: UUID;
  published_by: UUID | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupabaseEventRequirementRow {
  id: UUID;
  planning_revision_id: UUID;
  event_id: UUID;
  ministry_id: UUID;
  service_role_id: UUID;
  team_id: UUID | null;
  required_count: number;
  arrival_at: string | null;
  starts_at: string | null;
  ends_at: string | null;
  instructions: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupabasePublicAssignmentRow {
  id: UUID;
  logical_assignment_id: UUID | null;
  planning_revision_id: UUID;
  event_requirement_id: UUID | null;
  event_id: UUID;
  ministry_id: UUID;
  service_role_id: UUID;
  user_id: UUID | null;
  slot_number: number;
  arrival_at: string | null;
  starts_at: string;
  ends_at: string;
  status: SupabaseAssignmentStatus;
  version: number;
  assigned_by: UUID | null;
  published_at: string | null;
  confirmed_at: string | null;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupabasePublicationBatchRow {
  id: UUID;
  organization_id: UUID;
  ministry_id: UUID;
  period_start: string;
  period_end: string;
  published_by: UUID;
  published_at: string;
  status: SupabasePublicationBatchStatus;
}

export interface SupabaseAvailableServerRow {
  user_id: UUID;
  full_name: string;
  avatar_url: string | null;
}

export type SupabaseAssignmentWarningCode =
  | 'monthly_overload'
  | 'consecutive_weeks'
  | 'multiple_meetings'
  | string;

export interface SupabaseAssignmentWarningsResult {
  user_id: UUID;
  event_id: UUID;
  monthly_turns: number;
  consecutive_weeks: number;
  same_day_meetings: number;
  warnings: SupabaseAssignmentWarningCode[];
}

export interface SupabaseMyCalendarRow {
  assignment_id: UUID;
  assignment_version: number;
  event_id: UUID;
  event_name: string;
  event_type: string | null;
  event_status: SupabaseEventStatus;
  event_date: string;
  ministry_id: UUID;
  ministry_name: string;
  ministry_color: string | null;
  role_id: UUID;
  role_name: string;
  team_id: UUID | null;
  team_name: string | null;
  location: string | null;
  event_instructions: string | null;
  role_instructions: string | null;
  arrival_at: string | null;
  starts_at: string;
  ends_at: string;
  assignment_status: SupabaseAssignmentStatus;
  confirmed_at: string | null;
  responded_at: string | null;
}

export type SupabaseAvailabilityStatus = 'active' | 'cancelled';

export interface SupabaseAvailabilityRow {
  id: UUID;
  organization_id: UUID;
  user_id: UUID;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  timezone: string;
  is_recurring: boolean;
  recurrence_rule: string | null;
  recurrence_until: string | null;
  recurrence_group_id: UUID | null;
  recurrence_pattern: string | null;
  status: SupabaseAvailabilityStatus;
  created_at: string;
  updated_at: string;
}

export interface SupabaseRecurringAvailabilityResult {
  success: boolean;
  group_id: UUID;
  occurrences_created: number;
  pattern: string | null;
}

export interface SupabaseOrganizationSettings {
  availability_deadline_day?: number;
  monthly_turn_warning?: number;
  consecutive_weeks_warning?: number;
  reminder_hours?: number;
  warn_double_meeting?: boolean;
  [key: string]: unknown;
}

export type SupabaseReplacementStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'completed';

export interface SupabaseReplacementRequestRow {
  id: UUID;
  assignment_id: UUID;
  requested_by: UUID;
  proposed_user_id: UUID | null;
  replacement_assignment_id: UUID | null;
  reason: string | null;
  status: SupabaseReplacementStatus;
  resolved_by: UUID | null;
  resolution_notes: string | null;
  created_at: string;
  resolved_at: string | null;
  updated_at: string;
}

export interface SupabaseOrganizationRow {
  id: UUID;
  name: string;
  description: string | null;
  logo_url: string | null;
  timezone: string;
  settings: SupabaseOrganizationSettings | null;
  created_at: string;
  updated_at: string;
}

export interface SupabaseRoleCompatibilityRow {
  id: UUID;
  organization_id: UUID;
  ministry_a_id: UUID;
  ministry_b_id: UUID;
  role_a_id: UUID;
  role_b_id: UUID;
  is_compatible: boolean;
  description: string | null;
  created_by: UUID | null;
  created_at: string;
  updated_at: string;
}

export interface SupabaseNotificationRow {
  id: UUID;
  organization_id: UUID;
  user_id: UUID;
  type: string;
  title: string;
  message: string;
  action_url: string | null;
  event_id: UUID | null;
  assignment_id: UUID | null;
  ministry_id: UUID | null;
  metadata: Record<string, unknown> | null;
  is_read: boolean;
  read_at: string | null;
  deduplication_key: string | null;
  created_at: string;
}

export interface SupabaseNotificationStatsResult {
  pending: number;
  processing: number;
  sent: number;
  failed: number;
  cancelled: number;
  emails_sent: number;
  internal_sent: number;
}

export interface SupabaseAuditLogRow {
  id: UUID;
  organization_id: UUID;
  actor_user_id: UUID | null;
  ministry_id: UUID | null;
  action: string;
  entity_type: string;
  entity_id: UUID | null;
  description: string | null;
  created_at: string;
}

export interface OrganizationMembership {
  id: UUID;
  organization_id: UUID;
  profile_id: UUID;
  status: AccountStatus;
  validated_by?: UUID;
  validated_at?: string;
  created_at: string;
  updated_at: string;
}

export interface Ministry {
  id: UUID;
  organization_id: UUID;
  name: string;
  description: string;
  icon: string; // Lucide icon key
  color: string;
  status: MinistryStatus;
  created_at: string;
  updated_at: string;
}

export interface MinistryArea {
  id: UUID;
  ministry_id: UUID;
  parent_area_id?: UUID | null;
  name: string;
  description?: string;
  created_at: string;
}

export interface Team {
  id: UUID;
  ministry_id: UUID;
  area_id?: UUID | null;
  name: string;
  description?: string;
  leader_profile_id?: UUID | null;
  created_at: string;
}

export interface ServiceRole {
  id: UUID;
  ministry_id: UUID;
  area_id?: UUID | null;
  team_id?: UUID | null;
  name: string;
  description?: string;
  default_arrival_minutes_before: number;
  created_at: string;
}

export interface MinistryMembership {
  id: UUID;
  ministry_id: UUID;
  profile_id: UUID;
  status: 'active' | 'inactive';
  joined_at: string;
}

export interface TeamMembership {
  id: UUID;
  team_id: UUID;
  profile_id: UUID;
  joined_at: string;
}

export interface UserServiceRole {
  id: UUID;
  profile_id: UUID;
  ministry_id: UUID;
  service_role_id: UUID;
  enabled: boolean;
  created_at: string;
}

export interface PermissionAssignment {
  id: UUID;
  organization_id: UUID;
  profile_id: UUID;
  role: PermissionRoleType;
  ministry_id?: UUID | null;
  area_id?: UUID | null;
  team_id?: UUID | null;
  can_publish?: boolean; // Delegación explícita para Jefes de equipo
  granted_by?: UUID | null;
  created_at: string;
}

export interface MinistryJoinRequest {
  id: UUID;
  ministry_id: UUID;
  profile_id: UUID;
  message?: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by?: UUID | null;
  reviewed_at?: string | null;
  created_at: string;
}

export interface EventSeries {
  id: UUID;
  organization_id: UUID;
  title: string;
  event_type: EventType;
  location: string;
  description?: string;
  instructions?: string;
  start_date_local: string; // YYYY-MM-DD
  end_date_local: string; // YYYY-MM-DD
  frequency: RecurrenceFrequency;
  interval_days?: number; // Para frecuencia personalizada
  weekdays: number[]; // 0 = Domingo ... 6 = Sábado
  start_times_local: string[]; // ['09:30', '12:30']
  duration_minutes: number; // 105
  exception_dates_local: string[];
  participating_ministry_ids: UUID[];
  created_by: UUID;
  created_at: string;
}

export interface Event {
  id: UUID;
  organization_id: UUID;
  series_id?: UUID | null;
  title: string;
  event_type: EventType;
  date_local: string; // YYYY-MM-DD en America/Santiago
  start_time_local: string; // HH:mm
  end_time_local: string; // HH:mm
  starts_at_utc: string; // timestamptz ISO
  ends_at_utc: string; // timestamptz ISO
  location: string;
  description?: string;
  instructions?: string;
  status: EventStatus;
  created_by: UUID;
  created_at: string;
  updated_at: string;
}

export interface EventMinistry {
  id: UUID;
  event_id: UUID;
  ministry_id: UUID;
  arrival_time_local: string;
  rehearsal_time_local?: string | null;
  preparation_time_local?: string | null;
  arrival_at_utc: string;
  rehearsal_at_utc?: string | null;
  preparation_at_utc?: string | null;
  notes?: string;
}

export interface EventRequirement {
  id: UUID;
  event_id: UUID;
  ministry_id: UUID;
  service_role_id: UUID;
  team_id?: UUID | null;
  required_count: number;
}

export interface PublishedAssignmentSnapshot {
  profile_id: UUID | null;
  service_role_id: UUID;
  arrival_time_local: string;
  start_time_local: string;
  end_time_local: string;
  arrival_at_utc: string;
  starts_at_utc: string;
  ends_at_utc: string;
  location: string;
  version: number;
  published_at: string;
}

export interface Assignment {
  id: UUID;
  event_id: UUID;
  ministry_id: UUID;
  service_role_id: UUID;
  team_id?: UUID | null;
  slot_index: number; // 1-based cupo para funciones con múltiples servidores
  profile_id: UUID | null;
  arrival_time_local: string;
  start_time_local: string;
  end_time_local: string;
  arrival_at_utc: string;
  starts_at_utc: string;
  ends_at_utc: string;
  confirmation_status: AssignmentConfirmationStatus;
  version: number;
  is_draft: boolean;
  has_unpublished_changes: boolean;
  published_at?: string | null;
  confirmed_at?: string | null;
  rejected_at?: string | null;
  rejection_note?: string | null;
  published_snapshot?: PublishedAssignmentSnapshot | null;
  updated_at: string;
}

export interface PlanningRevision {
  id: UUID;
  event_id: UUID;
  ministry_id: UUID;
  status: PlanningStatus;
  revision_number: number;
  published_by?: UUID | null;
  published_at?: string | null;
  updated_at: string;
}

export interface Availability {
  id: UUID;
  profile_id: UUID;
  type: AvailabilityType;
  dates_local: string[]; // Para 'single' o 'multiple'
  start_date_local?: string | null; // Para 'range' o 'recurring'
  end_date_local?: string | null;
  weekdays?: number[] | null; // 0-6 para 'recurring'
  is_full_day: boolean;
  start_time_local?: string | null; // HH:mm
  end_time_local?: string | null; // HH:mm
  submitted_after_deadline: boolean;
  created_at: string;
  updated_at: string;
}

export interface RoleCompatibility {
  id: UUID;
  organization_id: UUID;
  role_a_id: UUID;
  role_b_id: UUID;
  authorized: boolean;
  notes?: string;
  created_by: UUID;
  created_at: string;
}

export interface ReplacementRequest {
  id: UUID;
  assignment_id: UUID;
  event_id: UUID;
  ministry_id: UUID;
  service_role_id: UUID;
  original_profile_id: UUID;
  proposed_profile_id?: UUID | null;
  replacement_profile_id?: UUID | null;
  replacement_assignment_id?: UUID | null;
  status: ReplacementStatus;
  notes?: string;
  reviewed_by?: UUID | null;
  reviewed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Notification {
  id: UUID;
  organization_id: UUID;
  recipient_profile_id: UUID;
  type: NotificationType;
  title: string;
  body: string;
  link_path?: string;
  related_entity_id?: UUID;
  read_at?: string | null;
  email_queued: boolean;
  created_at: string;
}

export interface PublicationBatch {
  id: UUID;
  organization_id: UUID;
  ministry_ids: UUID[];
  event_ids: UUID[];
  assignment_ids: UUID[];
  published_by: UUID;
  idempotency_key: string;
  notified_profile_ids: UUID[];
  created_at: string;
}

export interface AuditLog {
  id: UUID;
  organization_id: UUID;
  actor_profile_id: UUID;
  action: string;
  entity_type: string;
  entity_id?: UUID;
  summary: string;
  created_at: string;
}

export interface ScheduledReminderJob {
  id: UUID;
  assignment_id: UUID;
  event_id: UUID;
  recipient_profile_id: UUID;
  scheduled_for_utc: string; // 48h antes del horario de llegada
  status: 'scheduled' | 'sent' | 'cancelled';
  created_at: string;
}

export interface EmailQueueItem {
  id: UUID;
  to_email: string;
  subject: string;
  summary: string;
  status: 'queued_for_resend_backend' | 'cancelled';
  created_at: string;
}

export interface AppDatabaseState {
  schema_version: number;
  organization: Organization;
  profiles: Profile[];
  organizationMemberships: OrganizationMembership[];
  ministries: Ministry[];
  ministryAreas: MinistryArea[];
  teams: Team[];
  serviceRoles: ServiceRole[];
  ministryMemberships: MinistryMembership[];
  teamMemberships: TeamMembership[];
  userServiceRoles: UserServiceRole[];
  permissionAssignments: PermissionAssignment[];
  ministryJoinRequests: MinistryJoinRequest[];
  eventSeries: EventSeries[];
  events: Event[];
  eventMinistries: EventMinistry[];
  eventRequirements: EventRequirement[];
  assignments: Assignment[];
  planningRevisions: PlanningRevision[];
  availabilities: Availability[];
  roleCompatibilities: RoleCompatibility[];
  replacementRequests: ReplacementRequest[];
  notifications: Notification[];
  publicationBatches: PublicationBatch[];
  auditLogs: AuditLog[];
  scheduledReminders: ScheduledReminderJob[];
  emailQueue: EmailQueueItem[];
}
