// EZD-1104b (vault/build/assumptions/EZD-1104b.md Settled "Loop"): the pluggable run function. It returns one image. A
// runner also reports its name, the tiers it can run and its GPU, which every heartbeat carries.
// EZD-3139 (2.5D build spec "Rendering pipeline > Flow of one render" step 4): it takes a job folder. The loop makes a
// fresh temporary folder per job, downloads the claim's files into it under JOB_FILES' names, and deletes it after.
export const RENDER_TIERS = ['fast', 'standard', 'photoreal'] as const;
export type RenderTier = (typeof RENDER_TIERS)[number];

/** The names of a job folder's files. A selection image sits at `images/<its stored media path>`. */
export const JOB_FILES = {
  gltf: 'model.glb',
  materials: 'materials.json',
  scene: 'scene.json',
  images: 'images',
  guide: 'guide.png',
  mask: 'mask.png',
} as const;

export type RunInputs = {
  tier: RenderTier;
  /** The job folder's absolute path, holding the files the claim named (JOB_FILES). */
  folder: string;
  instruction: string | null;
  style: string | null;
};

export type RunResult = { bytes: Uint8Array; contentType: 'image/png' };

export type Runner = {
  name: string;
  tiers: readonly RenderTier[];
  gpu: { label: string; memoryGb: number | null } | null;
  run(inputs: RunInputs): Promise<RunResult>;
};
