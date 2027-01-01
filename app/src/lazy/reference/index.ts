// EZD-901b (11 rule 7 "Load code on first use"; AC-EZD-901b-2): the reference drawing, loaded through lazyModule only
// when the project has a ready or converting reference (editor/plan/ReferenceDrawing.tsx), so the worker pool, the
// job watch and the realtime client stay out of the editor's first load.
import { createReferenceSnapIndex } from '@ezdraft/geometry';
import { provideReferenceIndex } from '../../editor/plan/reference-index-slot';

export {
  REFERENCE_CHUNK_MARK,
  ReferencePart,
  routeSource,
  type ReferenceListing,
  type ReferencePartPlan,
  type ReferencePartProps,
  type ReferenceSource,
} from './ReferencePart';
export { loadReference, layerColor, layersToLoad, type ReferenceFilesBody } from './load-reference';
export { ReferenceStatusItems } from './ReferenceStatusItems';
// EZD-902: the Overlays section's Architect DXF row.
export { ReferenceOverlayRow } from './ReferenceOverlayRow';
// EZD-904: the reference mode's view state and left panel.
export { createReferenceView, type ReferenceView } from './reference-view';
export { ReferencePanel } from './ReferencePanel';
// EZD-907: the markup layer (store, the plan layer with its tool bar, the Markup tab).
export { createMarkupStore, type MarkupStore } from './markup-store';
export { MarkupLayer, type MarkupLock } from './MarkupLayer';
// EZD-909b: the reference diff view (inspector, canvas chip and tags, and the store they share).
export { ReferenceDiff, DiffTags } from './ReferenceDiff';
export { createDiffStore, type DiffStore } from './diff';
// EZD-911: what reference mode puts in the inspector's place (the diff view, or Send markup back alone).
export { referenceInspector } from './ReferenceInspector';
// EZD-906: converting reference layers and picked entities through Import review.
export { referenceConvert } from './convert';
// EZD-922a: what the editor's reference hook builds once the module is in (its stores and the mode's parts).
export {
  referenceMode,
  referenceStores,
  type ReferenceModePlan,
  type ReferenceStores,
} from './reference-mode';

// EZD-2227 (CLAUDE.md rule 11): the plan's reference snap index is made by this module (it is the only code that
// draws a reference into the plan), so the index's code stays out of the editor's first download.

provideReferenceIndex(createReferenceSnapIndex);
