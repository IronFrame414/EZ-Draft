'use client';
// EZD-734 (AC-EZD-734-1, -2; vault/build/assumptions/EZD-734.md Settled "Where who signed and when shows": "in the tile
// layout panel (EZD-733)"): the client's sign-off of the tile layout, shown under the room's floor tile fields and the
// elevation's wall tile bar. Read once per project when the fields open (GET /api/projects/[id]/tile-signoff), from the
// saved working copy: "Tile layout signed off by {name} · {date}", or "Tile layout changed since sign-off", or nothing
// before any sign-off, while reading, or when the read fails.
import { useEffect, useState } from 'react';
import { useT } from '../../lib/messages';
import { signoffDate, type TileSignoff } from '../../lib/sheets/tile-signoff';

/** The project's tile layout sign-off; null before any, while reading, or on a failure. */
export function useTileSignoff(projectId: string | undefined, fetchImpl?: typeof fetch): TileSignoff | null {
  const [signoff, setSignoff] = useState<{ projectId: string; value: TileSignoff | null } | null>(null);
  useEffect(() => {
    if (projectId === undefined) return;
    let live = true;
    const f = fetchImpl ?? fetch;
    f(`/api/projects/${encodeURIComponent(projectId)}/tile-signoff`, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<{ tileSignoff?: TileSignoff | null }>) : null))
      .then(
        (body) => {
          if (live) setSignoff({ projectId, value: body?.tileSignoff ?? null });
        },
        () => {},
      );
    return () => {
      live = false;
    };
  }, [projectId, fetchImpl]);
  return signoff !== null && signoff.projectId === projectId ? signoff.value : null;
}

/** The sign-off line; nothing before any sign-off. */
export function TileSignoffNote({
  signoff,
  className,
  testId,
}: {
  signoff: TileSignoff | null;
  className?: string;
  testId: string;
}) {
  const t = useT();
  if (signoff === null) return null;
  return (
    <span className={className} data-testid={testId} data-changed={signoff.changed ? 'true' : 'false'}>
      {signoff.changed
        ? t('office.left_panel.tile_changed')
        : t('office.left_panel.tile_signed', {
            name: signoff.printedName,
            date: signoffDate(signoff.approvedAt, signoff.timeZone),
          })}
    </span>
  );
}
