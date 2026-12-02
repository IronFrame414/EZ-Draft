// EZD-801 (S10 Entry points; S10 Permissions "View: View projects"; vault/build/assumptions/EZD-801.md Settled "How
// the editor is reached"; AC-EZD-801-1): the detail editor at /projects/[id]/details/[detailId]. It requires a session
// (signed out goes to /sign-in); the browser opens the project through the model route, which checks the permission,
// as the plan editor does. `new` (or any id that names no detail of the project) opens the Empty state.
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

export default async function DetailPage({
  params,
}: {
  params: Promise<{ id: string; detailId: string }>;
}): Promise<ReactElement> {
  await connection();
  await requireSession();
  const { id, detailId } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const detail = z.uuid().safeParse(detailId).success ? detailId.toLowerCase() : null;
  return (
    <MessagesProvider language="en" messages={pageMessages('detail')}>
      <StateHost>
        <DetailEditorLoader projectId={id} detailId={detail} />
      </StateHost>
    </MessagesProvider>
  );
}
