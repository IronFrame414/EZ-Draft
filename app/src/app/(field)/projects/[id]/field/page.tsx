// EZD-1404 (S17 Field pack (phone); Permissions "View field pack, all tabs ...: View projects (scoped to assigned
// projects)", "Photo + note: Photo notes", "Controls the user lacks are hidden"; Data shown "Language from the user's
// setting"): the phone field pack at /projects/[id]/field. It requires a session (signed out goes to /sign-in) and
// View projects for this project; a project that is missing or out of scope is not found. Text is the field surface
// in the user's language, with the disclaimer line last (EZD-136). The pack itself loads in the browser
// (FieldPackScreen) so the phone keeps a copy for offline use; the service worker keeps this page.
// EZD-1409 (S17 Task row: checkbox "Hidden without Check off tasks", edit text "Edit field tasks"): the task controls
// follow the person's switches for this project, and their name shows on the tasks they check.
// EZD-1405: the page's messages also carry the 3D tab's view cube and Home labels (field-pack/page-messages.ts).
// EZD-1407 (S17 Permissions "Flag conflict to office: Flag conflict. Send measurement: Send field measurement"): the
// Measure sheet's two buttons follow the person's switches for this project too.
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import type { ReactElement } from 'react';
import { OutboxDrain } from '../../../../../components/outbox/OutboxDrain';
import { FIELD_RELOAD_KEYS, ReloadPrompt } from '../../../../../components/pwa/ReloadPrompt';
import { StateHost } from '../../../../../components/states/StateHost';
import { FieldPackScreen } from '../../../../../field-pack/FieldPackScreen';
import { fieldPackMessages } from '../../../../../field-pack/page-messages';
import { MessagesProvider } from '../../../../../lib/messages';
import type { Language } from '../../../../../lib/messages/types';
import { requireSession } from '../../../../../server/auth/session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { loadOutboxActor } from '../../../../../server/outbox/actor';
import { can, getPermissionContext } from '../../../../../server/permissions';
import { valueOf } from '../../../../../server/settled';
// EZD-2028 (Q-0907): the reload notice (03b Architecture rule 12) shows on the field pack too, in the user's
// language, above the tab bar.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function FieldPackPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactElement> {
  await connection();
  const session = await requireSession();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  // sequential-await: the permission read waits on the same cached session requireSession loaded, so starting it sooner saves nothing (EZD-2000).
  const ctx = await getPermissionContext();
  if (ctx === null || !can(ctx, 'view_projects', { projectId: id })) notFound();
  const client = createSessionClient();
  // Performance audit 2026-11-26: once the permission check has passed, the project, the user's language and the
  // outbox actor do not depend on each other, so the three reads start together and the phone waits for the slowest
  // one, not for their sum. The answers are taken in the old order (server/settled.ts).
  const [projectRead, userRead, actorRead] = await Promise.allSettled([
    client.from('project').select('id').eq('id', id).maybeSingle(),
    client.from('app_user').select('language, name').eq('id', session.appUserId).maybeSingle(),
    loadOutboxActor(),
  ]);
  const project = valueOf(projectRead);
  if (project.error) throw project.error;
  if (project.data === null) notFound();
  const user = valueOf(userRead);
  const language: Language = user.data?.language === 'es' ? 'es' : 'en';
  const actor = valueOf(actorRead);
  return (
    <MessagesProvider language={language} messages={fieldPackMessages(language)}>
      <StateHost>
        <OutboxDrain actor={actor} notice={<ReloadPrompt keys={FIELD_RELOAD_KEYS} />}>
          <FieldPackScreen
            projectId={id}
            language={language}
            canPhoto={can(ctx, 'photo_notes', { projectId: id })}
            canCheck={can(ctx, 'check_off_tasks', { projectId: id })}
            canEdit={can(ctx, 'edit_field_tasks', { projectId: id })}
            sendCan={{
              canSend: can(ctx, 'send_field_measurement', { projectId: id }),
              canFlag: can(ctx, 'flag_conflict', { projectId: id }),
            }}
            userName={user.data?.name?.trim() ? user.data.name.trim() : null}
          />
        </OutboxDrain>
      </StateHost>
    </MessagesProvider>
  );
}
