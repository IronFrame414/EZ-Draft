// EZD-1018 spike (vault/spikes/EZD-1018.md): the pure decisions behind ar-probe.html, kept apart so node:test can run
// them. Never imported by the app, packages or worker.

/** Inches to metres, as EZD-1014's exporter writes the USDZ (metersPerUnit 1; app/src/lazy/exporters/model-export.ts). */
export const METRES_PER_INCH = 0.0254;

/** A plan length in inches as the metres AR Quick Look shows at true scale. */
export function metresOf(inches) {
  return inches * METRES_PER_INCH;
}

/**
 * The AR Quick Look link for a USDZ, with pinch-to-scale turned off so the model stays at true scale
 * (`allowsContentScaling=0`, Apple "Previewing a model with AR Quick Look"). Extra Quick Look parameters join the same
 * fragment with `&`. A fragment already on the URL is kept.
 */
export function quickLookHref(usdzUrl, extra = {}) {
  const params = new URLSearchParams({ allowsContentScaling: '0', ...extra });
  const joiner = usdzUrl.includes('#') ? '&' : '#';
  return `${usdzUrl}${joiner}${params.toString()}`;
}

/**
 * What the device can do, from the two feature tests the probe page runs:
 * relAr: `document.createElement('a').relList.supports('ar')` (AR Quick Look from a web link);
 * immersiveAr: `await navigator.xr?.isSessionSupported('immersive-ar')` (WebXR AR session in the page).
 * viewing: 'quick-look' when the link works, else 'none' (the View in AR entry is hidden).
 * editing: 'webxr' only when the page itself can run an AR session; AR Quick Look gives the page no pose back.
 */
export function arCapabilities({ relAr, immersiveAr }) {
  return {
    viewing: relAr === true ? 'quick-look' : 'none',
    editing: immersiveAr === true ? 'webxr' : 'none',
  };
}

/** The only data AR Quick Look sends back to the page: a tap on its custom action banner (no position or transform). */
export const QUICK_LOOK_BANNER_TAPPED = '_apple_ar_quicklook_button_tapped';

/**
 * A moved pose read from an AR Quick Look message event, if one could be read. The event's data is the fixed string
 * above, so there is never a pose: this returns null for every message, which is the editing no-go.
 */
export function poseFromQuickLookMessage(data) {
  if (data && typeof data === 'object' && 'position' in data) return data.position;
  return null;
}
