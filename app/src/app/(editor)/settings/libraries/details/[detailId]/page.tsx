// EZD-814 (S15h Tab: Details "Open launches the Detail editor (S10)"; S15h Permissions "Manage users and settings to
// edit libraries"; vault/build/assumptions/EZD-814.md Settled "S15h Open and Add"): the detail editor in library mode
// at /settings/libraries/details/[detailId], from Settings > Libraries Open (a library detail's id) and Add (`new`).
// It needs a session and the Libraries switch (otherwise the no-access line, HTTP 200, as the Libraries page); the
// editor reads and saves the row through api/settings/libraries/details/[id], which checks the switch again. In the
// editor route group: the editor is the lazy module lazy/detail-editor; the page sends the detail page's messages.
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import type { ReactElement } from 'react';
import { z } from 'zod';
import { NoAccess } from '../../../../../../components/states/NoAccess';
import { StateHost } from '../../../../../../components/states/StateHost';
import { DetailEditorLoader } from '../../../../../../editor/details/DetailEditorLoader';
import { MessagesProvider } from '../../../../../../lib/messages';
import { requireSession } from '../../../../../../server/auth/session';
import { pageMessages } from '../../../../../../server/messages/page-messages';
import { can } from '../../../../../../server/permissions';
import { settingsPermissionContext } from '../../../../../../server/settings/shell-data';

export default async function LibraryDetailPage({
  params,
}: {
  params: Promise<{ detailId: string }>;
}): Promise<ReactElement> {
  await connection();
  await requireSession();
  const [{ detailId }, ctx] = await Promise.all([params, settingsPermissionContext()]);
  const adding = detailId === 'new';
  if (!adding && !z.uuid().safeParse(detailId).success) notFound();
  const allowed = ctx !== null && ctx !== 'failed' && can(ctx, 'settings_libraries');
  return (
    <MessagesProvider language="en" messages={pageMessages('detail')}>
      <StateHost>
        {allowed ? (
          <DetailEditorLoader
            projectId=""
            detailId={adding ? null : detailId.toLowerCase()}
            libraryMode
            canManageDefaults={can(ctx, 'settings_defaults') ? true : undefined}
          />
        ) : (
          <NoAccess />
        )}
      </StateHost>
    </MessagesProvider>
  );
}
