// EZD-3057 (AC-EZD-3057-4 "the catalog picker lists the seeded codes and loads in a lazy part, so the editor's
// first-load budget is unchanged"): the Plan Cabinet tool's catalog picker. Its code is a lazy module fetched when the
// tool comes on, so the editor's first download carries only this wrapper (11 rule 7).
import { lazyModule } from '../../../lib/lazy/lazy-module';
import { lazyPart } from '../../shared/lazy-part';
import type { LayerPart, LayerPartProps } from './types';

export const cabinetPickerModule = lazyModule(() => import('./pieces/cabinet-picker'));

export const part: LayerPart = {
  id: 'cabinet',
  order: 45,
  Layer: lazyPart(cabinetPickerModule, 'CabinetPicker', {
    useWanted: (p: LayerPartProps) => p.ui.tool === 'cabinet',
  }),
};
