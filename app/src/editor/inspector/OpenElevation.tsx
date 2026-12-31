// EZD-3055 (2.5D build spec "UI requirements > Behavior": "one click from any selected item to its elevation";
// "Inspector fields", Wall: "open elevation"; AC-EZD-3055-1 to -4): the inspector's Open elevation button for one
// selected item that has an elevation (elevationTargetOf). One click shows the Elevation screen on its face
// (openElevationAt, here in the lazy inspector so the editor's first download only passes the page); the selection is left as it is, so the item stays selected there. No
// button when the item has none. 44 px tall on a touch screen (11 Accessibility). The label is the spec's field name
// (vault/build/assumptions/EZD-3055.md).
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { InspectorKindContext } from './kinds/types';
import type { ElevationFaceRef, FeaturePage } from '../shared/feature-page';
import { elevationTargetOf, parsedModel, type FaceLists } from './elevation-target';
import touch from '../../styles/touch.module.css';
import styles from './InspectorPanel.module.css';

export type OpenElevationProps = {
  /** The inspector's selection (rooms left out: a room alone has no elevation) and model. */
  readonly ctx: Pick<InspectorKindContext, 'objects' | 'ids' | 'islandBaseHeight'>;
  /** The open floor; null, no button. */
  readonly level: string | null;
  /** The page whose Elevation screen opens; absent (a screen that gives no way to open it), no button. */
  readonly page: ElevationPage | undefined;
};

// The face lists, loaded once on the first selection that wants the button (see elevation-target.ts), then kept.
let faceLists: FaceLists | null = null;
/** Loads @ezdraft/geometry/elevations' face lists once. */
export async function loadFaceLists(): Promise<FaceLists> {
  if (faceLists === null) {
    const m = await import('@ezdraft/geometry/elevations');
    faceLists = { elevationFaces: m.elevationFaces, runSideFaces: m.runSideFaces };
  }
  return faceLists;
}

type ElevationPage = Pick<FeaturePage, 'elevationFace' | 'viewPressed' | 'view'>;

/** Shows the Elevation screen on one face (a press of its tab, then the tab chosen), as openElevation; the selection stays. */
export function openElevationAt(page: ElevationPage, face: ElevationFaceRef): void {
  page.elevationFace.set(face);
  page.viewPressed.notify('elevation');
  page.view.set('elevation');
}

export function OpenElevation({ ctx, level, page }: OpenElevationProps): ReactElement | null {
  const t = useT();
  const { objects, ids, islandBaseHeight } = ctx;
  const id = ids.length === 1 ? ids[0]! : null;
  const wanted = page !== undefined && id !== null;
  const [geo, setGeo] = useState<FaceLists | null>(faceLists);
  useEffect(() => {
    if (!wanted || geo !== null) return;
    let live = true;
    void loadFaceLists().then((g) => {
      if (live) setGeo(g);
    });
    return () => {
      live = false;
    };
  }, [wanted, geo]);
  const face = useMemo(
    () =>
      id === null || level === null || !wanted || geo === null
        ? null
        : elevationTargetOf(geo, parsedModel(objects), level, id, islandBaseHeight),
    [objects, level, id, islandBaseHeight, wanted, geo],
  );
  if (face === null || page === undefined) return null;
  return (
    <div className={styles.section} data-testid="inspector-open-elevation-section">
      <div>
        <button
          type="button"
          className={`${styles.small} ${touch.target}`}
          data-testid="inspector-open-elevation"
          onClick={() => openElevationAt(page, face)}
        >
          {t('office.inspector.open_elevation')}
        </button>
      </div>
    </div>
  );
}
