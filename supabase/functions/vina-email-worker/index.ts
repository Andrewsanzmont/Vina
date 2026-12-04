import { createClient } from 'npm:@supabase/supabase-js@2';
import type {
  ClaimedEmailJob,
  EmailQueueRpcClient,
  EmailWorkerRuntimeEnv,
  FinishEmailJobParams,
} from '../_shared/email-types.ts';
import { handleEmailWorkerRequest } from '../_shared/email-worker.ts';

function readRuntimeEnv(): EmailWorkerRuntimeEnv {
  return {
    EMAIL_WORKER_MODE: Deno.env.get('EMAIL_WORKER_MODE'),
    RESEND_API_KEY: Deno.env.get('RESEND_API_KEY'),
    EMAIL_FROM: Deno.env.get('EMAIL_FROM'),
    EMAIL_TEST_RECIPIENT: Deno.env.get('EMAIL_TEST_RECIPIENT'),
    EMAIL_WORKER_SECRET: Deno.env.get('EMAIL_WORKER_SECRET'),
    APP_PUBLIC_URL: Deno.env.get('APP_PUBLIC_URL'),
    SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  };
}

function createSupabaseQueueRpcClient(
  env: EmailWorkerRuntimeEnv
): EmailQueueRpcClient | null {
  const supabaseUrl = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return {
    async claimEmailJobs(limit: number) {
      const { data, error } = await supabase.rpc('vc_claim_email_jobs', {
        p_limit: limit,
      });
      if (error) {
        return { data: [], error: error.message };
      }
      const rows = Array.isArray(data) ? (data as ClaimedEmailJob[]) : [];
      return { data: rows, error: null };
    },

    async checkEmailJob(jobId: string, claimToken: string) {
      const { data, error } = await supabase.rpc('vc_check_email_job', {
        p_job_id: jobId,
        p_claim_token: claimToken,
      });
      if (error) {
        return { valid: false, error: error.message };
      }
      return { valid: Boolean(data), error: null };
    },

    async finishEmailJob(params: FinishEmailJobParams) {
      const { data, error } = await supabase.rpc('vc_finish_email_job', {
        p_job_id: params.p_job_id,
        p_claim_token: params.p_claim_token,
        p_success: params.p_success,
        p_provider_message_id: params.p_provider_message_id,
        p_error: params.p_error,
        p_retryable: params.p_retryable,
      });
      if (error) {
        return { status: null, error: error.message };
      }
      return {
        status: typeof data === 'string' ? data : JSON.stringify(data ?? 'ok'),
        error: null,
      };
    },
  };
}

Deno.serve(async (req: Request) => {
  const env = readRuntimeEnv();
  return handleEmailWorkerRequest(req, {
    env,
    createRpcClient: () => createSupabaseQueueRpcClient(env),
    fetchFn: fetch,
  });
});
