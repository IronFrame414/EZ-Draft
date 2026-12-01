'use client';
// EZD-620: the Code section, loaded with its own messages (screens/code-fields.messages.ts) when the wizard or Project
// settings draws it, so the pages that open those dialogs never carry the code field words. Nothing shows while it
// loads; a failed load is tried again the next time the section is drawn.
import { useEffect, useState, type ReactElement } from 'react';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import type { CodeFieldsProps } from './CodeFields';

export const codeFieldsModule = lazyModule(() =>
  withScreenMessages(import('../../lib/messages/screens/code-fields.messages'), import('../../lazy/code-fields')),
);

export function LazyCodeFields(props: CodeFieldsProps): ReactElement | null {
  const [mod, setMod] = useState(() => codeFieldsModule.peek());
  useEffect(() => {
    if (mod) return;
    let live = true;
    codeFieldsModule.load().then(
      (m) => {
        if (live) setMod(m);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [mod]);
  if (!mod) return null;
  return <mod.CodeFields {...props} />;
}
