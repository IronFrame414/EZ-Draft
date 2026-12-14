// EZD-1211 (S18 Approve "Records approval (verified email, signature, printed name, date, IP, chosen options)";
// AC-EZD-1211-1; vault/build/assumptions/EZD-1211.md Settled rows "Approve conditions", "selection_set table",
// "Signature image", "IP and time zone"): the signed-out client's approval of a client send. Only
// approve_selection_set decides: it checks the live link, that the send is the project's newest client send and not
// approved yet, the email again, the printed name and that one offer is chosen, and with a set id writes the
// approval, the event and the notifications in one transaction. The signature arrives as a PNG: the server checks
// the PNG signature bytes, the size and the pixel size, refuses a blank image, and re-encodes it with sharp (no
// metadata). The steps: check (no write), store the signature, approve. The signature file is written with the
// secret key (docs/architecture.md Server-only data access, EZD-1211 exception) only after the check passed as anon,
// and only at `<tenant>/<project>/approvals/<selection_set id>.png` in the exports bucket; it is removed again when
// the approve step refuses. The token and the typed email never leave here and nothing in this file logs.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { toClientApproval, type ClientApproval } from '../../components/client/client-page-model';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { createJobsDbClient } from '../jobs/db';
import { removeObject, uploadObject } from '../storage/objects';
import { MAX_EMAIL } from './client-verify';
import { hashClientToken, isClientToken } from './token';

type Db = SupabaseClient<Database>;

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };

/** The signature image limits (assumptions EZD-1211 Settled "Signature image"). */
export const SIGNATURE_MAX_BYTES = 1_000_000;
export const SIGNATURE_MAX_SIDE = 2000;
export const PRINTED_NAME_MAX = 200;
/** The time zone kept when the device's is missing or not one Intl accepts. */
export const DEFAULT_APPROVAL_TZ = 'America/New_York';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The checked and re-encoded signature, or not ok for anything but a non-blank PNG inside the limits. */
export async function cleanSignature(bytes: Uint8Array): Promise<{ ok: true; png: Uint8Array } | { ok: false }> {
  if (bytes.length < PNG_SIGNATURE.length || bytes.length > SIGNATURE_MAX_BYTES) return { ok: false };
  if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return { ok: false };
  try {
    const image = sharp(bytes, { limitInputPixels: SIGNATURE_MAX_SIDE * SIGNATURE_MAX_SIDE });
    const meta = await image.metadata();
    if (meta.format !== 'png' || !meta.width || !meta.height) return { ok: false };
    if (meta.width > SIGNATURE_MAX_SIDE || meta.height > SIGNATURE_MAX_SIDE) return { ok: false };
    // A pad with no stroke is one flat colour (or fully clear): every channel holds a single value.
    const stats = await image.stats();
    if (stats.channels.every((c) => c.min === c.max)) return { ok: false };
    const out = await sharp(bytes, { limitInputPixels: SIGNATURE_MAX_SIDE * SIGNATURE_MAX_SIDE })
      .png()
      .toBuffer();
    return { ok: true, png: new Uint8Array(out.buffer, out.byteOffset, out.byteLength) };
  } catch {
    return { ok: false };
  }
}

/** The device's IANA time zone when Intl accepts it, else the default. */
export function approvalTimeZone(tz: unknown): string {
  if (typeof tz !== 'string' || tz.length < 1 || tz.length > 64) return DEFAULT_APPROVAL_TZ;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_APPROVAL_TZ;
  }
}

export type ApproveInput = {
  email: string;
  printedName: string;
  signature: Uint8Array;
  timeZone: unknown;
  /** The request IP (eventLogIp), or null. */
  ip: string | null;
  /** EZD-2101: the caller's address key (clientLinkKey), or null: wrong emails are counted per send and per key. */
  ipKey?: string | null;
};

export type ApproveResult =
  | { status: 'approved'; approval: ClientApproval }
  | { status: 'not_found' }
  | { status: 'invalid' }
  | { status: 'mismatch' }
  | { status: 'throttled' }
  | { status: 'locked' }
  | { status: 'superseded' }
  | { status: 'no_choice' };

const REFUSALS = ['invalid', 'mismatch', 'throttled', 'locked', 'superseded', 'no_choice'] as const;

function refusal(status: unknown): ApproveResult {
  const hit = REFUSALS.find((r) => r === status);
  return hit ? { status: hit } : { status: 'not_found' };
}

export async function approveSend(
  token: unknown,
  input: ApproveInput,
  opts: { client?: Db; storage?: Db } = {},
): Promise<ApproveResult> {
  if (!isClientToken(token)) return { status: 'not_found' };
  const name = input.printedName.trim();
  if (name.length < 1 || name.length > PRINTED_NAME_MAX) return { status: 'invalid' };
  const email = input.email.trim();
  if (email === '' || email.length > MAX_EMAIL) return { status: 'invalid' };
  const signature = await cleanSignature(input.signature);
  if (!signature.ok) return { status: 'invalid' };

  const db = opts.client ?? createSessionClient(SIGNED_OUT_JAR);
  const call = (setId: string | null) =>
    db.rpc('approve_selection_set', {
      p_token_hash: hashClientToken(token),
      p_email: email,
      p_printed_name: name,
      p_tz: approvalTimeZone(input.timeZone),
      p_ip: input.ip,
      // A null set id is the check-only call (the generated type has no null).
      p_set_id: setId as string,
      // EZD-2101: a null key is the count of calls with no address (the generated type has no null).
      p_ip_key: (input.ipKey ?? null) as string,
    });

  const check = await call(null);
  if (check.error) throw check.error;
  const ready = (check.data ?? {}) as Record<string, unknown>;
  if (ready.status !== 'ready' || typeof ready.tenantId !== 'string' || typeof ready.projectId !== 'string') {
    return refusal(ready.status);
  }

  const id = randomUUID();
  const target = { bucket: 'exports' as const, path: `${ready.tenantId}/${ready.projectId}/approvals/${id}.png` };
  const storage = opts.storage ?? createJobsDbClient();
  await uploadObject(storage, target, signature.png, 'image/png');
  const drop = () => removeObject(storage, target).catch(() => {});

  let done: Record<string, unknown>;
  try {
    const commit = await call(id);
    if (commit.error) throw commit.error;
    done = (commit.data ?? {}) as Record<string, unknown>;
  } catch (e) {
    await drop();
    throw e;
  }
  const approval = done.status === 'approved' ? toClientApproval(done.approval) : null;
  if (approval === null || done.signaturePath !== target.path) {
    await drop();
    return refusal(done.status);
  }
  return { status: 'approved', approval };
}
