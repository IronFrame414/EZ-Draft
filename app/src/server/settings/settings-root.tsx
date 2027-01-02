// EZD-103a Step 9 (vault/plans/EZD-103a.md Decided "Root", "Nav filtering", "Load failure"; Q-0121 (a)):
// the Settings layout's server part. It loads the shell data, filters the nav on the server and renders the
// shell around the page, or the load error (reported with its code only) when the data cannot be read.
// EZD-103b Step 9 (vault/plans/EZD-103b.md Decided "Draft lifetime"): the shell's draft scope is the
// membership, or the user when there is no permission context.
// EZD-108 Step 17 (vault/plans/EZD-108.md Decided "Menu"): the avatar menu's account; Company settings
// shows with at least one Settings section allowed (Q-0210; Q-0403).
// EZD-1711 (AC-EZD-1711-2): Billing is in the nav only for a billed company (shell data `billed`).
// EZD-3149 (AC-EZD-3149-2; server/renders/ai-switch.ts): Render models is not in the nav while AI client renders are off.
// EZD-2240 (AC-EZD-2240-1): by section (aiOnly), so Render worker, under the same switch, stays in the nav.
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { SettingsLoadError, SettingsShell } from '../../components/settings/SettingsShell';
import { StateHost } from '../../components/states/StateHost';
import { MessagesProvider } from '../../lib/messages';
import { allowedSections } from '../../lib/settings/sections';
import { requireSession } from '../auth/session';
import { createSessionClient } from '../auth/supabase-server';
import { reportError } from '../errors/report';
import { pageMessages } from '../messages/page-messages';
import { can } from '../permissions';
import { aiRendersOn } from '../renders/ai-switch';
import { loadSettingsShellData, settingsPermissionContext } from './shell-data';

export async function SettingsRoot({ children }: { children: ReactNode }) {
  await connection();
  const session = await requireSession();
  const ctx = await settingsPermissionContext();
  const data =
    ctx === 'failed' ? null : await loadSettingsShellData(createSessionClient(), session, ctx);
  const allowed =
    ctx === 'failed' || data === null
      ? []
      : allowedSections((p) => can(ctx, p), data.billed === true, aiRendersOn()).map((s) => s.id);
  if (data === null) {
    await reportError(new Error('settings_shell_load_failed'), {
      source: 'function',
      location: 'settings.shell',
    });
  }
  return (
    <MessagesProvider language="en" messages={pageMessages('settings')}>
      <StateHost>
        {data === null || ctx === 'failed' ? (
          <SettingsLoadError />
        ) : (
          <SettingsShell
            companyName={data.companyName}
            initials={data.initials}
            allowed={allowed}
            activeMembers={data.activeMembers}
            catalogItems={data.catalogItems ?? null}
            draftScope={ctx?.membershipId ?? session.appUserId}
            account={{
              name: data.userName,
              email: session.email,
              showCompanySettings: allowed.length > 0,
            }}
          >
            {children}
          </SettingsShell>
        )}
      </StateHost>
    </MessagesProvider>
  );
}
