'use client';
// EZD-814 (vault/build/assumptions/EZD-814.md Settled "Which detail the support brackets go to"): what the countertop
// screen needs to make a support detail: the project's next detail number as the server gives it (a deleted detail's
// number is never reused, EZD-801 Settled "Detail number") and the company's "Steel bracket" library part, both from
// api/projects/[id]/details, read once per project and shared by the canvas and the inspector. Until it is read (or
// offline) the numbers in the open model stand and the bracket row has no library link.
import { useCallback, useEffect, useState } from 'react';
import type { DetailsAnswer } from '../../app/api/projects/[id]/details/route';
import { useT } from '../../lib/messages';
import type { Change, Objects } from '../model/patches';
import { withSupportDetails } from './support-detail';

type Source = { serverNext: number; bracketPartId: string | null };

const read = new Map<string, Promise<Source | null>>();

function sourceOf(projectId: string, fetchImpl: typeof fetch): Promise<Source | null> {
  let p = read.get(projectId);
  if (p === undefined) {
    p = fetchImpl(`/api/projects/${projectId}/details`)
      .then((res) => (res.ok ? (res.json() as Promise<DetailsAnswer>) : null))
      .then((a) =>
        a === null
          ? null
          : {
              serverNext: a.nextNumber,
              bracketPartId: a.parts.find((part) => part.name === 'Steel bracket')?.id ?? null,
            },
      )
      .catch(() => null);
    // A failed read is tried again next time.
    void p.then((s) => {
      if (s === null) read.delete(projectId);
    });
    read.set(projectId, p);
  }
  return p;
}

/**
 * The support link for countertop edits: `link(objects, changes)` adds the support detail changes (support-detail.ts).
 * `projectId` null (or editing off) reads nothing.
 */
export function useSupportDetailLink(
  projectId: string | null,
  enabled: boolean,
  fetchImpl: typeof fetch = fetch,
): (objects: Objects, changes: Change[]) => Change[] {
  const t = useT();
  const [source, setSource] = useState<Source | null>(null);
  useEffect(() => {
    if (projectId === null || !enabled) return;
    let live = true;
    void sourceOf(projectId, fetchImpl).then((s) => {
      if (live && s !== null) setSource(s);
    });
    return () => {
      live = false;
    };
  }, [projectId, enabled, fetchImpl]);
  return useCallback(
    (objects: Objects, changes: Change[]) =>
      changes.length === 0
        ? changes
        : withSupportDetails(objects, changes, {
            serverNext: source?.serverNext ?? 1,
            bracketPartId: source?.bracketPartId ?? null,
            title: t('office.countertops.support.detail_title'),
            layerName: t('office.countertops.support.detail_layer'),
            partName: t('office.countertops.support.bracket_part'),
            newId: () => crypto.randomUUID(),
          }),
    [source, t],
  );
}
