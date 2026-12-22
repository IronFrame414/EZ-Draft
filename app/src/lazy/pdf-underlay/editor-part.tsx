'use client';
// EZD-3154 (spec "Starting a model" item 2; AC-EZD-3154-3; CLAUDE.md rule 11): the editor's entry to the underlay
// module. It is the module (index.ts) with PdfUnderlayPart given the Detect walls start of a plan image, the Hand
// sketch or Drawn to scale dialog (LayoutDetectDialog), its own lazy module loaded when Detect walls is first pressed.
// Only the editor loads this entry, so the detail page and the new-project screen, which load the module for the
// set-scale step alone, never carry the dialog or its words. The project comes from the editor's route
// (/projects/[id]), so the editor's first-load code passes nothing more (EZD-2080's 480,000-byte room).
import { useParams } from 'next/navigation';
import { useEffect, useState, type ReactElement } from 'react';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { PdfUnderlayPart as BasePart, type PdfUnderlayPartProps } from './PdfUnderlayPart';

export * from './index';

const detectModule = lazyModule(() => import('./LayoutDetectDialog'));

type DetectProps = Parameters<NonNullable<PdfUnderlayPartProps['detect']>>[0] & {
  projectId: string;
};

/** The Detect walls start, once its module has loaded. */
function DetectStart(o: DetectProps): ReactElement | null {
  const [mod, setMod] = useState(() => detectModule.peek());
  useEffect(() => {
    if (mod) return;
    let live = true;
    detectModule.load().then(
      (m) => {
        if (live) setMod(m);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [mod]);
  return mod ? <mod.LayoutDetectDialog {...o} /> : null;
}

/** The underlay part with Detect walls for a plan image of the route's project; none off a project route. */
export function PdfUnderlayPart(props: Omit<PdfUnderlayPartProps, 'detect'>): ReactElement | null {
  const projectId = useParams<{ id?: string }>()?.id;
  return (
    <BasePart
      {...props}
      detect={
        typeof projectId === 'string'
          ? (o) => <DetectStart projectId={projectId} {...o} />
          : undefined
      }
    />
  );
}
