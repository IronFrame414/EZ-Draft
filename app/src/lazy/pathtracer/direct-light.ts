// EZD-2083 (AC-EZD-2083-2 "The tracer starts and counts passes on the GitHub runner (for example ... a fix in the
// tracer start)"; vault/build/assumptions/EZD-2083.md "Cause"). three-gpu-pathtracer's fragment shader samples one
// light or the sky per bounce in directLightContribution, written as two branches that each cast their own shadow ray
// (attenuateHit, a second walk of the scene) and each evaluate the surface (bsdfResult). A GPU driver inlines every
// call, so the two copies make the shader several times slower to compile: on software WebGL (SwiftShader, which the
// GitHub runner uses) the first pass waited on that compile for over 180 s. This is the same function with the two
// branches choosing the sample (direction, distance, light, probability) and one shared shadow ray and surface
// evaluation after them. Same random numbers (rand 5, 6, 7), same weights, same result; measured compile on SwiftShader
// 32 s before, 6.5 s after. Pure text, no three import: index.ts applies it to the tracer's material before first use.

const START = 'vec3 directLightContribution(';
const END = 'return result;';

/** directLightContribution with one shadow ray and one surface evaluation for whichever sample was picked. */
export const DIRECT_LIGHT_ONE_SHADOW_RAY = `vec3 directLightContribution( vec3 worldWo, SurfaceRecord surf, RenderState state, vec3 rayOrigin ) {
  vec3 result = vec3( 0.0 );
  vec3 sampleDir = vec3( 0.0 );
  vec3 sampleEmission = vec3( 0.0 );
  float samplePdf = 0.0;
  float sampleDist = INFINITY;
  bool deltaLight = false;
  if( lightsDenom != 0.0 && rand( 5 ) < float( lights.count ) / lightsDenom ) {
    LightRecord lightRec = randomLightSample( lights.tex, iesProfiles, lights.count, rayOrigin, rand3( 6 ) );
    sampleDir = lightRec.direction;
    sampleEmission = lightRec.emission;
    samplePdf = lightRec.pdf;
    sampleDist = lightRec.dist;
    deltaLight = lightRec.type == SPOT_LIGHT_TYPE || lightRec.type == DIR_LIGHT_TYPE || lightRec.type == POINT_LIGHT_TYPE;
  } else if ( envMapInfo.totalSum != 0.0 && environmentIntensity != 0.0 ) {
    vec3 envColor, envDirection;
    samplePdf = sampleEquirectProbability( rand2( 7 ), envColor, envDirection );
    sampleDir = invEnvRotation3x3 * envDirection;
    sampleEmission = environmentIntensity * envColor;
  }
  bool isSampleBelowSurface = ! surf.volumeParticle && dot( surf.faceNormal, sampleDir ) < 0.0;
  if ( isSampleBelowSurface ) {
    samplePdf = 0.0;
  }
  Ray lightRay;
  lightRay.origin = rayOrigin;
  lightRay.direction = sampleDir;
  vec3 attenuatedColor;
  if (
    samplePdf > 0.0 &&
    isDirectionValid( sampleDir, surf.normal, surf.faceNormal ) &&
    ! attenuateHit( state, lightRay, sampleDist, attenuatedColor )
  ) {
    vec3 sampleColor;
    float materialPdf = bsdfResult( worldWo, sampleDir, surf, sampleColor );
    bool isValidSampleColor = all( greaterThanEqual( sampleColor, vec3( 0.0 ) ) );
    if ( materialPdf > 0.0 && isValidSampleColor ) {
      float lightPdf = samplePdf / lightsDenom;
      float misWeight = deltaLight ? 1.0 : misHeuristic( lightPdf, materialPdf );
      result = attenuatedColor * sampleEmission * state.throughputColor * sampleColor * misWeight / lightPdf;
    }
  }
  return result;
}`;

/**
 * The fragment shader with directLightContribution replaced by the one-shadow-ray form. A shader without that function
 * in the shape this was written for (three-gpu-pathtracer 0.0.27: two attenuateHit calls and two bsdfResult calls
 * inside it) is returned unchanged, so a library change never breaks the trace; it only compiles slowly again.
 */
export function withOneShadowRay(fragmentShader: string): string {
  const start = fragmentShader.indexOf(START);
  if (start < 0 || fragmentShader.indexOf(START, start + 1) >= 0) return fragmentShader;
  const ret = fragmentShader.indexOf(END, start);
  const end = ret < 0 ? -1 : fragmentShader.indexOf('}', ret);
  if (end < 0) return fragmentShader;
  const original = fragmentShader.slice(start, end + 1);
  const count = (s: string) => original.split(s).length - 1;
  if (count('attenuateHit(') !== 2 || count('bsdfResult(') !== 2) return fragmentShader;
  return fragmentShader.slice(0, start) + DIRECT_LIGHT_ONE_SHADOW_RAY + fragmentShader.slice(end + 1);
}
