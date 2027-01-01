// EZD-1104b: the worker package's surface. The version every heartbeat carries is package.json's (a test holds
// them equal).
export const WORKER_VERSION = '1.0.0';

export { createWorkerClient, WorkerHttpError, type Claim, type ClaimBundle, type WorkerClient } from './client.ts';
export { appOrigin, blenderPath, configPath, loadConfig, saveConfig, type WorkerConfig } from './config.ts';
export { BLENDER_DEVICE, BLENDER_VERSION, checkBlender, metalGpuLabel, type BlenderCheck } from './blender-version.ts';
export { createWorkerLoop, HEARTBEAT_MS, WorkerJobError, type WorkerLoop } from './loop.ts';
export { JOB_FILES, RENDER_TIERS, type RenderTier, type Runner, type RunInputs } from './runner.ts';
export { createStubRunner } from './stub-runner.ts';
export {
  BLENDER_LOG_TAIL_CHARS,
  BLENDER_OUTPUT,
  BLENDER_SCRIPT,
  BlenderRunError,
  createBlenderRunner,
  type BlenderFailure,
  type BlenderRunnerOptions,
} from './blender-runner.ts';
export {
  decodePng,
  SCENES,
  SCENES_DIR,
  verifyBlender,
  type SceneResult,
  type VerifyOptions,
  type VerifyReport,
} from './verify-blender.ts';
