// EZD-2083 (AC-EZD-2083-2 "The tracer starts and counts passes on the GitHub runner (for example ... a fix in the
// tracer start)"; vault/build/assumptions/EZD-2083.md "Cause": the two shadow rays and two surface evaluations inside
// three-gpu-pathtracer's directLightContribution made its shader compile for over 180 s on the runner's software
// WebGL). The rewrite is checked against the installed library's own function text, so a library update that changes
// that function fails here and is read again by a person. The browser tests (e2e/render-device.spec.ts) prove the
// rewritten shader compiles and traces a non-blank image.
// AC-EZD-2083-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`, which runs this file, the unchanged
// render-device.spec.ts and every other test; the two tests at the end hold AC-EZD-2083-1 and AC-EZD-2083-3.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DIRECT_LIGHT_ONE_SHADOW_RAY, withOneShadowRay } from './direct-light';

const require = createRequire(__filename);
const chunkFile = require.resolve(
  'three-gpu-pathtracer/src/materials/pathtracing/glsl/direct_light_contribution_function.glsl.js',
);
// The library's function, from its source file: the text between the template's back quotes.
const chunk = fs.readFileSync(chunkFile, 'utf8');
const LIBRARY = chunk.slice(chunk.indexOf('`') + 1, chunk.lastIndexOf('`'));
const BEFORE = '#define FEATURE_MIS 1\nbool attenuateHit( RenderState state, Ray ray ) { return false; }\n';
const AFTER =
  '\nvoid main() {\n  gl_FragColor.rgb += directLightContribution( - ray.direction, surf, state, hitPoint );\n}\n';

const count = (text: string, part: string) => text.split(part).length - 1;

describe('EZD-2083 the path tracer samples a light with one shadow ray', () => {
  it('the installed library still has the function this was written for: two shadow rays, two surface evaluations', () => {
    expect(count(LIBRARY, 'vec3 directLightContribution(')).toBe(1);
    expect(count(LIBRARY, 'attenuateHit(')).toBe(2);
    expect(count(LIBRARY, 'bsdfResult(')).toBe(2);
    expect(count(LIBRARY, 'return result;')).toBe(1);
  });

  it('AC-EZD-2083-2 the function is replaced whole, and the shader around it is left as it was', () => {
    const start = LIBRARY.indexOf('vec3 directLightContribution(');
    const end = LIBRARY.indexOf('}', LIBRARY.indexOf('return result;'));
    const out = withOneShadowRay(BEFORE + LIBRARY + AFTER);
    expect(out).toBe(
      BEFORE + LIBRARY.slice(0, start) + DIRECT_LIGHT_ONE_SHADOW_RAY + LIBRARY.slice(end + 1) + AFTER,
    );
    // One definition, and the call in main() is untouched.
    expect(count(out, 'vec3 directLightContribution(')).toBe(1);
    expect(count(out, 'directLightContribution(')).toBe(2);
  });

  it('AC-EZD-2083-2 the replacement casts one shadow ray and evaluates the surface once', () => {
    expect(count(DIRECT_LIGHT_ONE_SHADOW_RAY, 'attenuateHit(')).toBe(1);
    expect(count(DIRECT_LIGHT_ONE_SHADOW_RAY, 'bsdfResult(')).toBe(1);
  });

  it('the replacement keeps the library’s signature, random numbers, light choice and weights', () => {
    // Each of these is a line or call of the library's function that the replacement must still carry.
    const kept = [
      'vec3 directLightContribution( vec3 worldWo, SurfaceRecord surf, RenderState state, vec3 rayOrigin )',
      'if( lightsDenom != 0.0 && rand( 5 ) < float( lights.count ) / lightsDenom )',
      'randomLightSample( lights.tex, iesProfiles, lights.count, rayOrigin, rand3( 6 ) )',
      'else if ( envMapInfo.totalSum != 0.0 && environmentIntensity != 0.0 )',
      'sampleEquirectProbability( rand2( 7 ), envColor, envDirection )',
      'invEnvRotation3x3 * envDirection',
      'lightRec.type == SPOT_LIGHT_TYPE || lightRec.type == DIR_LIGHT_TYPE || lightRec.type == POINT_LIGHT_TYPE',
      'all( greaterThanEqual( sampleColor, vec3( 0.0 ) ) )',
      'return result;',
    ];
    for (const line of kept) {
      expect(LIBRARY, line).toContain(line);
      expect(DIRECT_LIGHT_ONE_SHADOW_RAY, line).toContain(line);
    }
    // The library's weights: a light is "attenuatedColor * lightRec.emission * state.throughputColor * sampleColor *
    // misWeight / lightPdf" with lightPdf = lightRec.pdf / lightsDenom; the sky is the same with
    // environmentIntensity * envColor for the emission and envPdf / lightsDenom for the probability.
    expect(LIBRARY).toContain(
      'result = attenuatedColor * lightRec.emission * state.throughputColor * sampleColor * misWeight / lightPdf;',
    );
    expect(LIBRARY).toContain(
      'result = attenuatedColor * environmentIntensity * envColor * state.throughputColor * sampleColor * misWeight / envPdf;',
    );
    expect(DIRECT_LIGHT_ONE_SHADOW_RAY).toContain('sampleEmission = lightRec.emission;');
    expect(DIRECT_LIGHT_ONE_SHADOW_RAY).toContain('sampleEmission = environmentIntensity * envColor;');
    expect(DIRECT_LIGHT_ONE_SHADOW_RAY).toContain('float lightPdf = samplePdf / lightsDenom;');
    expect(DIRECT_LIGHT_ONE_SHADOW_RAY).toContain(
      'float misWeight = deltaLight ? 1.0 : misHeuristic( lightPdf, materialPdf );',
    );
    expect(DIRECT_LIGHT_ONE_SHADOW_RAY).toContain(
      'result = attenuatedColor * sampleEmission * state.throughputColor * sampleColor * misWeight / lightPdf;',
    );
    // The shadow ray stops at the light (a sky sample has no end).
    expect(DIRECT_LIGHT_ONE_SHADOW_RAY).toContain('float sampleDist = INFINITY;');
    expect(DIRECT_LIGHT_ONE_SHADOW_RAY).toContain('sampleDist = lightRec.dist;');
    expect(DIRECT_LIGHT_ONE_SHADOW_RAY).toContain(
      '! attenuateHit( state, lightRay, sampleDist, attenuatedColor )',
    );
  });

  it('a shader it was not written for is returned unchanged', () => {
    // No such function.
    expect(withOneShadowRay('void main() { gl_FragColor = vec4( 1.0 ); }')).toBe(
      'void main() { gl_FragColor = vec4( 1.0 ); }',
    );
    // Already replaced: one shadow ray, not two.
    const once = withOneShadowRay(BEFORE + LIBRARY + AFTER);
    expect(withOneShadowRay(once)).toBe(once);
    // A different body.
    const other =
      'vec3 directLightContribution( vec3 a ) { vec3 result = a; attenuateHit( a ); return result; }';
    expect(withOneShadowRay(other)).toBe(other);
    // Two definitions, or no end.
    expect(withOneShadowRay(LIBRARY + LIBRARY)).toBe(LIBRARY + LIBRARY);
    const cut = LIBRARY.slice(0, LIBRARY.indexOf('return result;'));
    expect(withOneShadowRay(cut)).toBe(cut);
  });

  it('the tracer applies it to its shader before the scene is set and the first pass is drawn', () => {
    const source = fs.readFileSync(path.join(__dirname, 'index.ts'), 'utf8');
    const applied = source.indexOf('material.fragmentShader = withOneShadowRay(material.fragmentShader);');
    expect(applied).toBeGreaterThan(source.indexOf('new WebGLPathTracer(renderer)'));
    expect(applied).toBeLessThan(source.indexOf('tracer.setScene('));
    expect(source.indexOf('material.needsUpdate = true;')).toBeGreaterThan(applied);
  });

  const REPO = path.join(__dirname, '..', '..', '..', '..');

  it('AC-EZD-2083-1 the cause is written in the ticket’s assumptions file with the lines from the CI run', () => {
    const text = fs.readFileSync(
      path.join(REPO, 'vault', 'build', 'assumptions', 'EZD-2083.md'),
      'utf8',
    );
    const cause = text.split('\n').find((l) => l.startsWith('| EZD-2083 | Cause (AC-EZD-2083-1)'));
    expect(cause).toBeDefined();
    // The run and the stuck status the ticket names, and the console and trace lines that show the cause.
    expect(cause).toContain('CI run 48544121588');
    expect(cause).toContain('Rendering on this device · 0 of 5000 passes');
    expect(cause).toContain('KHR_parallel_shader_compile extension not supported');
    expect(cause).toContain('SwiftShader');
    expect(cause).toContain('directLightContribution');
  });

  it('AC-EZD-2083-3 the browser path tracer tests skip nothing and wait no longer than before', () => {
    const spec = fs.readFileSync(path.join(REPO, 'app', 'e2e', 'render-device.spec.ts'), 'utf8');
    expect(spec).not.toMatch(/\.(skip|fixme|only|fail|slow)\b/);
    expect(spec).not.toMatch(/process\.env\.CI\b/);
    // The values the file had before this ticket (EZD-1105): each test's limit 240 s, the waits for a pass and for
    // the saved line 180 s, the panel and angle waits 30 s and 15 s.
    const limits = [...spec.matchAll(/test\.setTimeout\(([\d_]+)\)/g)].map((m) => m[1]);
    expect(limits).toEqual(['240_000', '240_000', '240_000']);
    const waits = [...spec.matchAll(/timeout: ([\d_]+)/g)].map((m) => m[1]);
    expect(waits).toEqual(['30_000', '30_000', '15_000', '180_000', '180_000', '180_000']);
    expect((spec.match(/^ {2}test\(/gm) ?? []).length).toBe(3);
    // The runner's own limits (app/playwright.config.ts) are as they were: 60 s a test, no retry.
    const config = fs.readFileSync(path.join(REPO, 'app', 'playwright.config.ts'), 'utf8');
    expect(config).toContain('timeout: 60000,');
    expect(config).toContain('retries: 0,');
  });
});
