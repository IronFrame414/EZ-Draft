// EZD-126 (11 Budgets): the phone and no-access notices and the conflict banner load when shown; a ready desktop
// editor with every change saved shows none of them. EZD-1913c: one part for all three, drawn by ProjectEditor (the
// phone and no-access notices) and by features/conflicts.tsx (the banner).
// EZD-1013 (S07 Layout phone; vault/build/assumptions/EZD-1013.md Settled "Where the phone opens the viewer"): the
// phone notice's View in 3D opens the phone 3D viewer, its own lazy module (lazy/phone-3d) with its own messages,
// loaded on that press: `three` reaches a phone only through app/src/lazy/.
import { useState, type ReactNode } from 'react';
import type { EditorPhoneNoticeProps } from '../../components/phone/EditorPhoneNotice';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import type { ConflictBannerProps } from '../conflicts/ConflictBanner';
import type { EditorOpenState } from '../session/use-editor-open';
import { lazyPart } from './lazy-part';

const noticesModule = lazyModule(() => import('../../lazy/editor-notices'));

export const LazyNotice = lazyPart(
  noticesModule,
  (
    mod,
    {
      name,
      ...props
    }: { name: 'NoAccess' | 'EditorPhoneNotice' | 'ConflictBanner' } & Partial<ConflictBannerProps> &
      Partial<EditorPhoneNoticeProps>,
  ) => {
    const Notice = mod[name] as (p: typeof props) => ReactNode;
    return <Notice {...props} />;
  },
);

const phone3dModule = lazyModule(() =>
  withScreenMessages(import('../../lib/messages/screens/phone-3d.messages'), import('../../lazy/phone-3d')),
);

export const LazyPhone3d = lazyPart(phone3dModule, 'PhoneViewer3d');

// EZD-1013 (vault/build/assumptions/EZD-1013.md Settled "Where the phone opens the viewer"): the editor's phone slot.
// The notice as before; once the session is open its View in 3D opens the full-screen 3D viewer over it, read only,
// and the viewer's way back closes it. Kept here so ProjectEditor names no feature (EZD-1913c) and stays small.
// EZD-2144 (Q-0929; AC-EZD-2144-2 "the same rule the field pack route uses"): Open field pack shows once the project
// has opened. The model route answers only with View projects for this project (api/projects/[id]/model), the check
// the field pack page makes, so a member the field pack would turn away never reaches `ready` and never sees the link.
export function phoneFieldPackHref(state: EditorOpenState, projectId: string): string | null {
  return state.kind === 'ready' ? `/projects/${encodeURIComponent(projectId)}/field` : null;
}

export function PhoneNotice({
  state,
  projectId,
  meshUrl,
}: {
  state: EditorOpenState;
  projectId: string;
  meshUrl: string | null;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const ready = state.kind === 'ready' ? state : null;
  const fieldPackHref = phoneFieldPackHref(state, projectId);
  return (
    <>
      <LazyNotice
        name="EditorPhoneNotice"
        {...(ready !== null ? { onView3d: () => setOpen(true) } : {})}
        {...(fieldPackHref === null ? {} : { fieldPackHref })}
      />
      {open && ready !== null ? (
        <LazyPhone3d
          controllers={ready}
          projectId={projectId}
          meshUrl={meshUrl}
          title={ready.session.model.project.name}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
