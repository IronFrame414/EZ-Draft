// EZD-1018 spike checks. Run: node --test spikes/EZD-1018-ar/detect.test.mjs
// Expected values: 120" × 0.0254 = 3.048 m (EZD-1014's sample wall, app/src/app/dev/model-viewer/ModelViewerProbe.tsx);
// fragment form and banner string from Apple's AR Quick Look pages cited in vault/spikes/EZD-1018.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arCapabilities, metresOf, poseFromQuickLookMessage, quickLookHref, QUICK_LOOK_BANNER_TAPPED } from './detect.mjs';

test('a 120 inch wall is 3.048 m in AR', () => {
  assert.ok(Math.abs(metresOf(120) - 3.048) < 1e-9);
});

test('the Quick Look link turns scaling off', () => {
  assert.equal(quickLookHref('https://x.test/m.usdz'), 'https://x.test/m.usdz#allowsContentScaling=0');
  assert.equal(quickLookHref('https://x.test/m.usdz#a=1'), 'https://x.test/m.usdz#a=1&allowsContentScaling=0');
});

test('iPhone or iPad Safari: viewing by Quick Look, no editing', () => {
  assert.deepEqual(arCapabilities({ relAr: true, immersiveAr: false }), { viewing: 'quick-look', editing: 'none' });
});

test('desktop browser: no AR entry', () => {
  assert.deepEqual(arCapabilities({ relAr: false, immersiveAr: undefined }), { viewing: 'none', editing: 'none' });
});

test('Quick Look banner tap carries no pose', () => {
  assert.equal(poseFromQuickLookMessage(QUICK_LOOK_BANNER_TAPPED), null);
});
