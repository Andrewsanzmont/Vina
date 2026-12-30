export type EmailWorkerMode = 'disabled' | 'test' | 'production';

export type EmailTemplateKind =
  | 'new_assignment'
  | 'planning_published'
  | 'service_reminder'
  | 'assignment_updated'
  | 'reconfirmation_required'
  | 'assignment_cancelled'
  | 'replacement_requested'
  | 'replacement_approved'
  | 'replacement_rejected'
  | 'replacement_assigned'
  | 'assignment_rejected'
  | 'generic';

export type TestEmailTemplateChoice =
  | 'assignment'
  | 'planning_published'
  | 'reminder'
  | 'assignment_updated'
  | 'reconfirmation_required'
  | 'assignment_cancelled'
  | 'replacement_requested'
  | 'replacement_approved'
  | 'replacement_rejected'
  | 'replacement_assigned'
  | 'assignment_rejected'
  | 'generic';

export interface ClaimedEmailJob {
  job_id: string;
  claim_token: string;
  recipient_email: string;
  subject: string | null;
  job_type: string;
  payload: Record<string, unknown> | null;
  idempotency_key: string;
  attempt_number: number;
}

export interface FinishEmailJobParams {
  p_job_id: string;
  p_claim_token: string;
  p_success: boolean;
  p_provider_message_id: string | null;
  p_error: string | null;
  p_retryable: boolean;
}

export interface EmailQueueRpcClient {
  claimEmailJobs(limit: number): Promise<{
    data: ClaimedEmailJob[];
    error: string | null;
  }>;
  checkEmailJob(
    jobId: string,
    claimToken: string
  ): Promise<{
    valid: boolean;
    error: string | null;
  }>;
  finishEmailJob(params: FinishEmailJobParams): Promise<{
    status: string | null;
    error: string | null;
  }>;
}

export interface RenderedEmailContent {
  templateKind: EmailTemplateKind;
  subject: string;
  preheader: string;
  html: string;
  text: string;
}

export type ResendErrorCategory =
  | 'network_timeout'
  | 'rate_limited'
  | 'provider_temporary'
  | 'invalid_recipient'
  | 'invalid_credentials'
  | 'unauthorized_domain'
  | 'permanent_provider_error'
  | 'unconfirmed_acceptance'
  | 'unknown_error';

export interface ResendSendRequest {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
}

export interface ResendSendOutcome {
  ok: boolean;
  providerMessageId: string | null;
  category: ResendErrorCategory | null;
  retryable: boolean;
  globalConfigAbort: boolean;
  safeErrorMessage: string | null;
  httpStatus: number | null;
}

export interface EmailWorkerRuntimeEnv {
  EMAIL_WORKER_MODE?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_TEST_RECIPIENT?: string;
  EMAIL_WORKER_SECRET?: string;
  APP_PUBLIC_URL?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export interface EmailWorkerSummary {
  ok: boolean;
  mode: EmailWorkerMode | 'invalid';
  status: string;
  claimed?: number;
  sent?: number;
  skipped_invalidated?: number;
  failed_retryable?: number;
  failed_permanent?: number;
  finish_errors?: number;
  aborted_on_config_error?: boolean;
  provider_message_id?: string | null;
  template?: TestEmailTemplateChoice;
  error_code?: string;
  message: string;
}
