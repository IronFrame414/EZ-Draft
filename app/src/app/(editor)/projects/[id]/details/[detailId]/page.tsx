// EZD-801 (S10 Entry points; S10 Permissions "View: View projects"; vault/build/assumptions/EZD-801.md Settled "How
// the editor is reached"; AC-EZD-801-1): the detail editor at /projects/[id]/details/[detailId]. It requires a session
// (signed out goes to /sign-in); the browser opens the project through the model route, which checks the permission,
// as the plan editor does. `new` (or any id that names no detail of the project) opens the Empty state.
// EZD-809: it also reads whether the viewer holds Settings → Defaults, for the Warnings section's link.
// EZD-814: and whether the viewer holds Edit catalog, for "Save to company library" (S10 Decision 9).
// EZD-815: and whether the viewer holds Export for the project, for the header's Export menu with Detail (PDF)
// (assumptions EZD-815 Settled "hidden without Export"; the exports route checks again).
// It sends its own page list (page-messages.ts `detail`); the editor itself is the lazy module lazy/detail-editor.
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import type { ReactElement } from 'react';
import { z } from 'zod';
import { StateHost } from '../../../../../../components/states/StateHost';
import { DetailEditorLoader } from '../../../../../../editor/details/DetailEditorLoader';
import { MessagesProvider } from '../../../../../../lib/messages';
import { requireSession } from '../../../../../../server/auth/session';
import { pageMessages } from '../../../../../../server/messages/page-messages';
import { can } from '../../../../../../server/permissions';
import { settingsPermissionContext } from '../../../../../../server/settings/shell-data';

export default async function DetailPage({
  params,
}: {
  params: Promise<{ id: string; detailId: string }>;
}): Promise<ReactElement> {
  await connection();
  await requireSession();
  // EZD-809: Settings → Defaults decides the Warnings section's "Set in Defaults" link (a failed read hides it). The
  // read starts with the params; neither waits for the other.
  const [{ id, detailId }, ctx] = await Promise.all([params, settingsPermissionContext()]);
  if (!z.uuid().safeParse(id).success) notFound();
  const detail = z.uuid().safeParse(detailId).success ? detailId.toLowerCase() : null;
  return (
    <MessagesProvider language="en" messages={pageMessages('detail')}>
      <StateHost>
        <DetailEditorLoader
          projectId={id}
          detailId={detail}
          canManageDefaults={
            ctx !== null && ctx !== 'failed' && can(ctx, 'settings_defaults') ? true : undefined
          }
          canSaveToLibrary={
            ctx !== null && ctx !== 'failed' && can(ctx, 'edit_catalog') ? true : undefined
          }
          canExport={
            ctx !== null && ctx !== 'failed' && can(ctx, 'export', { projectId: id }) ? true : undefined
          }
        />
      </StateHost>
    </MessagesProvider>
  );
}
