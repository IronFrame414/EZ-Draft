// EZD-1019 (vault/spikes/EZD-1018.md Decision "Viewing"; 11 rule 7): View in AR, a lazy module loaded by import()
// only where the browser opens AR Quick Look (lazy/scene-3d LazyViewInAr). The USDZ exporter it may need is loaded
// by import() again, on the first build.
export { ArIcon, ViewInAr, type ArModel, type ViewInArProps } from './ViewInAr';
export { arHref, arSupported, AR_FIXED_SCALE, prepareArSource, storedUsdzUrl, USDZ_TYPE } from './ar-link';
