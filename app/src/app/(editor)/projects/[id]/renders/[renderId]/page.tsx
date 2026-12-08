// EZD-1111 (S08b Entry points "Renders list row on Render setup (08)", "Filmstrip thumbnail on this screen"; S08b
// Permissions "View render, metadata, comments: View projects", "Cost value: See company costs", "Controls a user lacks
// permission for are hidden"; S08b Layout "Standard editor shell header only"; vault/build/assumptions/EZD-1111.md
// Settled "Where the view lives"; CLAUDE.md rule 11): the Render view of one render at
// /projects/[id]/renders/[renderId]. It requires a session (signed out goes to /sign-in). The permissions, the project's
// name and client for the header, and the render itself are read together; without View projects on this project, for
// another company's render or a malformed id, the page is not found. The render's cost leaves the server only with See
// company costs. The image the page sends is the 1600 px preview; the full file is asked for by the screen only above
// 100% zoom (AC-EZD-1111-2).
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import type { ReactElement } from 'react';
import { z } from 'zod';
import { Disclaimer } from '../../../../../../components/disclaimer/Disclaimer';
import { StateHost } from '../../../../../../components/states/StateHost';
import { MessagesProvider } from '../../../../../../lib/messages';
import { requireSession } from '../../../../../../server/auth/session';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { reportError } from '../../../../../../server/errors/report';
import { pageMessages } from '../../../../../../server/messages/page-messages';
import { can } from '../../../../../../server/permissions';
import { forViewer } from '../../../../../../server/renders/comments';
import { readRenderView, type RenderView } from '../../../../../../server/renders/view';
import { settingsPermissionContext } from '../../../../../../server/settings/shell-data';
import { RenderViewScreen } from './RenderViewScreen';

const RUN_KEY = {
  fast: 'run_fast_renders',
  standard: 'run_standard_renders',
  photoreal: 'run_photoreal_renders',
} as const;

export default async function RenderViewPage({
  params,
}: {
  params: Promise<{ id: string; renderId: string }>;
}): Promise<ReactElement> {
  await connection();
  await requireSession();
  const { id, renderId } = await params;
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(renderId).success) notFound();
  const client = createSessionClient();
  // The three reads do not depend on each other (CLAUDE.md rule 11). The render is read with its cost, which is dropped
  // below without See company costs, so the cost read does not wait for the permissions.
  const [ctx, read, view] = await Promise.all([
    settingsPermissionContext(),
    client.from('project').select('name, customer!project_customer_fk(name)').eq('id', id).maybeSingle(),
    readRenderView(client, id, renderId, { canSeeCosts: true }),
  ]);
  if (ctx === 'failed') {
    await reportError(new Error('render_view_permissions_load_failed'), {
      source: 'function',
      location: 'render_view.page',
    });
  }
  const known = ctx !== null && ctx !== 'failed';
  if (view === null || (known && !can(ctx, 'view_projects', { projectId: id }))) notFound();
  // EZD-1112: who may resolve or delete each pin (its author, or Edit model); no user ids leave the server.
  const shown: RenderView = {
    ...view,
    comments: forViewer(view.comments, {
      appUserId: known ? ctx.appUserId : null,
      editModel: known && can(ctx, 'edit_model', { projectId: id }),
    }),
  };
  if (!known || !can(ctx, 'see_company_costs', { projectId: id })) delete shown.costUsd;
  const canEdit = known && can(ctx, RUN_KEY[view.tier], { projectId: id });
  const canRender = known && Object.values(RUN_KEY).some((k) => can(ctx, k, { projectId: id }));

  let project: { name: string; clientName: string | null } | null = null;
  if (read.error) {
    await reportError(new Error('render_view_project_load_failed'), {
      source: 'function',
      location: 'render_view.header',
    });
  } else if (read.data !== null) {
    project = { name: read.data.name, clientName: read.data.customer?.name ?? null };
  }
  return (
    <MessagesProvider language="en" messages={pageMessages('render_view')}>
      <StateHost>
        <RenderViewScreen view={shown} project={project} canEdit={canEdit} canRender={canRender} />
        {/* EZD-136 (Q-0208): the disclaimer line; with no status bar on this screen it is the page's last line. */}
        <Disclaimer placement="page" />
      </StateHost>
    </MessagesProvider>
  );
}
