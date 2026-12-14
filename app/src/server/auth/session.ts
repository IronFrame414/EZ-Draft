// EZD-007c Step 4 (vault/plans/EZD-007c.md): who is signed in. Missing settings, an Auth error, an
// unlinked auth user or an ended session (Q-0052 (c)) count as no session; a database failure rejects
// (Q-0168 (b)). EZD-395: a 42501 from current_app_user_id once the verified token's exp has passed
// also counts as no session (expected cause: a failed refresh sent the call as anon).
// EZD-2156: the read itself is the shared request context (one database call, ../request-context).
import { redirect } from 'next/navigation';
import { accessTokenEnded, getRequestContext } from '../request-context/request-context';

export type Session = { authUserId: string; appUserId: string; email: string };

export { accessTokenEnded };

export async function getSession(): Promise<Session | null> {
  return (await getRequestContext())?.session ?? null;
}

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (session === null) redirect('/sign-in');
  return session;
}

const headers = { 'Cache-Control': 'no-store' };

// EZD-349 (D-016): the 401 carries Cache-Control: no-store, as the 403 and 404 in can.ts do.
export function notSignedInResponse(): Response {
  return Response.json(
    { error: { code: 'not_signed_in', message_key: 'error.not_signed_in' } },
    { status: 401, headers },
  );
}

export async function requireApiSession(): Promise<Session | Response> {
  const session = await getSession();
  return session === null ? notSignedInResponse() : session;
}
