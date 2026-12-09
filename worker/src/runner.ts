// EZD-1104b (vault/build/assumptions/EZD-1104b.md Settled "Loop"): the pluggable run function. It takes the
// downloaded inputs (guide image, mask, photo display copy, instruction, tier) and returns one image. A runner also
// reports its name, the tiers it can run and its GPU, which every heartbeat carries. EZD-1120 adds the real runner.
export const RENDER_TIERS = ['fast', 'standard', 'photoreal'] as const;
export type RenderTier = (typeof RENDER_TIERS)[number];

export type RunInputs = {
  tier: RenderTier;
  guide: Uint8Array | null;
  mask: Uint8Array | null;
  /** The site photo's display copy; null until the claim carries one (assumptions Open). */
  photo: Uint8Array | null;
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
