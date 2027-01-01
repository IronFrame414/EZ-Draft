// EZD-3145 AC-EZD-3145-1 (spec "Rendering pipeline > Image rules": "Quality levels: Preview (low samples, small size)
// and Final (full samples, 1920 wide or larger)"): a Final render's scene.json is at least 1920 wide; a Preview's is
// under 1920 with fewer samples than Final's, at every camera aspect.
import { describe, expect, it } from 'vitest';
import {
  outputMatchesQuality,
  QUALITY_MAX_SIDE_PX,
  QUALITY_SETTINGS,
  qualityOutput,
  RENDER_QUALITIES,
} from './quality';
import { renderSceneFile, sceneFileJson } from './scene';
import { SCENE_OUTPUT_MAX_PX, sceneFileValid } from './scene-schema';

const CAMERA = { position: [10, 20, 60], target: [100, 50, 48], fov: 50 } as const;
// 4:3 (the default), 16:9, square, portrait 3:4 and 9:16, a very tall 1:10, and a missing aspect.
const ASPECTS = [4 / 3, 16 / 9, 1, 3 / 4, 9 / 16, 0.1, Number.NaN, 0];

describe('EZD-3145 AC-EZD-3145-1 Preview and Final in scene.json', () => {
  it('the two levels are exactly Preview and Final', () => {
    expect(RENDER_QUALITIES).toEqual(['preview', 'final']);
  });

  it('Final is 1920 wide or more; Preview is under 1920 wide with fewer samples than Final', () => {
    expect(QUALITY_SETTINGS.final.width).toBeGreaterThanOrEqual(1920);
    expect(QUALITY_SETTINGS.preview.width).toBeLessThan(1920);
    expect(QUALITY_SETTINGS.preview.samples).toBeLessThan(QUALITY_SETTINGS.final.samples);
  });

  for (const aspect of ASPECTS) {
    it(`at aspect ${aspect} the built scene.json keeps each level's width and samples`, () => {
      const final = renderSceneFile([], CAMERA, qualityOutput('final', aspect));
      const preview = renderSceneFile([], CAMERA, qualityOutput('preview', aspect));
      expect(final.output.width).toBeGreaterThanOrEqual(1920);
      expect(preview.output.width).toBeLessThan(1920);
      expect(preview.output.samples).toBeLessThan(final.output.samples ?? 0);
      expect(preview.output.height).toBeLessThanOrEqual(final.output.height);
      for (const f of [final, preview]) {
        expect(f.output.height).toBeGreaterThanOrEqual(1);
        expect(f.output.height).toBeLessThanOrEqual(SCENE_OUTPUT_MAX_PX);
        expect(sceneFileValid(new TextEncoder().encode(sceneFileJson(f)))).toBe(true);
      }
    });
  }

  it('the height keeps the camera aspect: 16:9 Final is 1920 x 1080, 4:3 Final is 1920 x 1440', () => {
    expect(qualityOutput('final', 16 / 9)).toMatchObject({ width: 1920, height: 1080 });
    expect(qualityOutput('final', 4 / 3)).toMatchObject({ width: 1920, height: 1440 });
    // No aspect: 4:3, as Render on this device.
    expect(qualityOutput('final', Number.NaN)).toMatchObject({ width: 1920, height: 1440 });
  });

  it("the height limit is the schema's", () => {
    expect(QUALITY_MAX_SIDE_PX).toBe(SCENE_OUTPUT_MAX_PX);
  });

  it("a scene.json's output matches only its own level", () => {
    const f = qualityOutput('final', 4 / 3);
    const p = qualityOutput('preview', 4 / 3);
    expect(outputMatchesQuality(f, 'final')).toBe(true);
    expect(outputMatchesQuality(p, 'preview')).toBe(true);
    expect(outputMatchesQuality(f, 'preview')).toBe(false);
    expect(outputMatchesQuality(p, 'final')).toBe(false);
    expect(outputMatchesQuality({ width: 1920 }, 'final')).toBe(false);
  });
});
