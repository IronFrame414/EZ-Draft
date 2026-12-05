// EZD-811 (S03 Detail callout; vault/build/assumptions/EZD-811.md Settled "X on the plan both places a callout (S03)
// and opens the editor (S10)": "The hint line has 'Open details' to open Detail mode without placing"): the Detail
// callout tool's hint line in the typed bar's place. Its code is a lazy module fetched when the tool comes on, so the
// editor's first download carries only this wrapper (11 rule 7).
import { lazyModule } from '../../../lib/lazy/lazy-module';
import { lazyPart } from '../../shared/lazy-part';
import type { LayerPart, LayerPartProps } from './types';

export const part: LayerPart = {
  id: 'detail-callout',
  order: 25,
  Layer: lazyPart(
    lazyModule(() => import('./pieces/detail-callout-bar')),
    'DetailCalloutHint',
    { useWanted: (p: LayerPartProps) => p.ui.tool === 'detail-callout' },
  ),
};
