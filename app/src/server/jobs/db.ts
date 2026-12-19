// EZD-009 Step 5 (vault/plans/EZD-009.md): the job runner's database client, with the secret key (job
// handlers only; docs/architecture.md Server-only data access). One of the two files in app/src that read
// SUPABASE_SECRET_KEY (the other is server/auth/admin-auth.ts, EZD-105). Both values are read per call; a missing key throws a fixed code, never the value.
// EZD-1932 (audit S8): a client import of this file fails the build (server-only) and lint (ezdraft/no-client-server-only).
import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { readPublicDbEnv } from '../db/env';
import { JOB_REQUEST_TIMEOUT_MS } from './config';

// EZD-2199: every request of the runner's client ends after JOB_REQUEST_TIMEOUT_MS (config.ts): one that gets no
// answer fails as a network error, so the runner retries or fails the job instead of leaving it running.
export function fetchWithTimeout(timeoutMs: number = JOB_REQUEST_TIMEOUT_MS): typeof fetch {
  return (input, init) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetch(input, { ...init, signal });
  };
}

export function createJobsDbClient(): SupabaseClient<Database> {
  const { url } = readPublicDbEnv();
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!secretKey) throw new Error('supabase_secret_key_not_set');
  return createClient<Database>(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchWithTimeout() },
  });
}
