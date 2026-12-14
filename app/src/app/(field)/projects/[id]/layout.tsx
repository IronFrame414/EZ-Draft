// EZD-2158: a project the member may not open stays "not found" with HTTP 404 on the field routes. With the
// loading.tsx beside this file the pages below are streamed, and a notFound() from a streamed page arrives after the
// 200 answer has started. This layout sits above the loading screen, so the same first two checks the field pages
// make (a well-formed id, View projects on this project) are answered before anything is sent. They read the shared
// request context (one database call per request, EZD-2156), so they add no read; the pages keep their own checks.
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { requireSession } from '../../../../server/auth/session';
import { can, getPermissionContext } from '../../../../server/permissions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function FieldProjectLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  await connection();
  await requireSession();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const ctx = await getPermissionContext();
  if (ctx === null || !can(ctx, 'view_projects', { projectId: id })) notFound();
  return children;
}
