// EZD-120c Build step 7 (vault/plans/EZD-120c.md section 3 route; Decided "Page"; Q-0500; ARCH Entry points): the
// editor for one project at /projects/[id]. It requires a session (signed out goes to /sign-in); the browser loads
// the project through the model route, which checks the permission. The test hook is off in production.
// EZD-111 (vault/plans/EZD-111.md D-Can send; Q-0700): Share shows only with Send to client for this project; a
// failed permission load hides it and is reported (the send route decides again).
// EZD-721 (AC-EZD-721-1): the header's Export menu shows only with Export for this project, from the same permission
// read (no read of its own); a failed load hides it (the export route decides again).
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import type { ReactElement } from 'react';
import { StateHost } from '../../../../components/states/StateHost';
import { ProjectEditor } from '../../../../editor/ProjectEditor';
import { parseImported } from '../../../../editor/plan/imported';
import { MessagesProvider } from '../../../../lib/messages';
import { requireSession } from '../../../../server/auth/session';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { loadRailOrder } from '../../../../server/profile/rail-order';
import { projectMeshUrl } from '../../../../server/imports/project-mesh';
import { reportError } from '../../../../server/errors/report';
import { can } from '../../../../server/permissions';
import { settingsPermissionContext } from '../../../../server/settings/shell-data';
import { pageMessages } from '../../../../server/messages/page-messages';
import { fieldMeasureReviewJob } from '../../../../server/field-measure/review-redirect';
import { aiRendersOn } from '../../../../server/renders/ai-switch';

// EZD-299 Build step 10 (vault/plans/EZD-299.md Decided D-Page; C14): `?conflicts=open` opens the conflict list.
// EZD-1991: `?view=sheets` opens the Sheets screen. EZD-1111: `?view=render` opens the Render tab.
export default async function EditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  // Render per request, as the Projects page does (app/src/app/(office)/page.tsx).
  await connection();
  const session = await requireSession();
  const { id } = await params;
  // Performance audit 2026-11-26: the Import review check, the rail order, the mesh link and the permissions do not
  // depend on each other, so the four reads start together and the page waits for the slowest one, not for their sum.
  // EZD-1422 (S01 Input source "the project opens on 02 Import review when the rooms arrive"): a project made with
  // Field measure opens on the Import review of its sent rooms while that review is open.
  // A failed read is reported and the plan opens.
  const reviewJobRead = fieldMeasureReviewJob(createSessionClient(), id).catch(async () => {
    await reportError(new Error('editor_field_measure_review_failed'), {
      source: 'function',
      location: 'editor.field_measure_review',
    });
    return null;
  });
  // EZD-230 (Q-0038, Q-0122): the user's own rail tool order, read with the page so the editor asks for nothing
  // more; a failed read is reported and the rail keeps its default order.
  const railOrderRead = (async (): Promise<string[]> => {
    try {
      return await loadRailOrder(createSessionClient(), session);
    } catch {
      await reportError(new Error('editor_rail_order_load_failed'), {
        source: 'function',
        location: 'editor.rail_order',
      });
      return [];
    }
  })();
  // EZD-503: the project's Polycam GLB link for Read heights from scan; a failed read is reported and hides it.
  const meshUrlRead = (async (): Promise<string | null> => {
    try {
      return await projectMeshUrl(createSessionClient(), id);
    } catch {
      await reportError(new Error('editor_mesh_link_failed'), {
        source: 'function',
        location: 'editor.mesh_link',
      });
      return null;
    }
  })();
  const [reviewJob, railOrder, meshUrl, ctx] = await Promise.all([
    reviewJobRead,
    railOrderRead,
    meshUrlRead,
    settingsPermissionContext(),
  ]);
  if (reviewJob !== null) redirect(`/projects/${id}/import/${reviewJob}`);
  const query = searchParams === undefined ? undefined : await searchParams;
  const open = query?.conflicts === 'open' ? { conflictsOpen: true } : {};
  // EZD-237 (vault/plans/EZD-237.md D-Editor): `?benchmark=run` plays the benchmark (the Benchmark card's frame).
  const bench = query?.benchmark === 'run' ? { benchmark: true } : {};
  // EZD-313 (S02 Decisions): `?imported=walls.windows.doors.rooms` shows the Finish import notice once.
  const imported = parseImported(query?.imported);
  // EZD-3153: `?heights=1` (a layout import's Confirm) opens Plan with the Wall heights step.
  // EZD-2227: one editor component on the page (the step loads inside it), so its lazy parts' loaders come once.
  const wallHeights = query?.heights === '1' ? { wallHeights: true } : {};
  // EZD-3155: `?tool=wall` (Trace by hand from a layout import) opens Plan with the Wall tool on.
  const firstTool = query?.tool === 'wall' ? { initialTool: 'wall' as const } : {};
  // EZD-1991 (Q-0813): `?view=sheets` opens the Sheets screen (Settings > Title block "Open Sheets").
  // EZD-1111 (S08b Controls "New render | Filmstrip, last tile | Opens Render setup (08)"): `?view=render` opens Render.
  // EZD-3043: `?view=elevation` opens the Elevation screen. EZD-3068: `?view=takeoff` opens the Takeoff screen.
  const view =
    query?.view === 'sheets'
      ? { initialView: 'sheets' as const }
      : query?.view === 'render'
        ? { initialView: 'render' as const }
        : query?.view === 'elevation'
          ? { initialView: 'elevation' as const }
          : query?.view === 'takeoff'
            ? { initialView: 'takeoff' as const }
            : {};
  if (ctx === 'failed') {
    await reportError(new Error('editor_permissions_load_failed'), {
      source: 'function',
      location: 'editor.share_button',
    });
  }
  const send =
    ctx !== null && ctx !== 'failed' && can(ctx, 'send_to_client', { projectId: id })
      ? { canSend: true }
      : {};
  const exportMenu =
    ctx !== null && ctx !== 'failed' && can(ctx, 'export', { projectId: id })
      ? { canExport: true }
      : {};
  // EZD-903: Upload references shows the reference Files tab's alignment (S11 Permissions; Decisions 2).
  const references =
    ctx !== null && ctx !== 'failed' && can(ctx, 'upload_references', { projectId: id })
      ? { canUploadReferences: true }
      : {};
  // EZD-1613 (S19 Permissions "Unit costs and totals: See company costs"; 13b R2): the Takeoff screen's cost columns.
  const costs =
    ctx !== null && ctx !== 'failed' && can(ctx, 'see_company_costs') ? { canSeeCosts: true } : {};
  // EZD-416: Settings → Defaults decides the countertop panel's "Change in company settings" link.
  const defaultsLink =
    ctx !== null && ctx !== 'failed' && can(ctx, 'settings_defaults')
      ? { canManageDefaults: true }
      : {};
  return (
    <MessagesProvider language="en" messages={pageMessages('editor')}>
      <StateHost>
        <ProjectEditor
          projectId={id}
          railOrder={railOrder}
          {...(meshUrl === null ? {} : { meshUrl })}
          devHooks={process.env.VERCEL_ENV !== 'production'}
          {...(aiRendersOn() ? { aiRenders: true } : {})}
          {...open}
          {...bench}
          {...references}
          {...send}
          {...exportMenu}
          {...costs}
          {...defaultsLink}
          {...view}
          {...firstTool}
          {...wallHeights}
          {...(imported ? { imported } : {})}
        />
      </StateHost>
    </MessagesProvider>
  );
}
