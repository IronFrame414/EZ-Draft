// EZD-1103: the render tiers and the image model registry, split from models.ts so the render job
// (server/jobs/handlers/render-provider.ts) reads the registry without the Settings page's message keys.
// Browser and server. models.ts re-exports everything here.
export const RENDER_TIERS = ['fast', 'standard', 'photoreal'] as const;
export type RenderTier = (typeof RENDER_TIERS)[number];

export const RENDER_PROVIDERS = ['gemini', 'openai', 'bfl', 'stub'] as const;
export type RenderProvider = (typeof RENDER_PROVIDERS)[number];

export const OUTPUT_SIZES = ['1k', '2k', '4k'] as const;
export type OutputSize = (typeof OUTPUT_SIZES)[number];

export type RenderModel = {
  key: string;
  provider: RenderProvider;
  modelId: string;
  outputSize: OutputSize;
  label: string;
  // Only outside production (the stub adapter, EZD-1103).
  devOnly: boolean;
};

export const RENDER_MODELS: readonly RenderModel[] = [
  {
    key: 'gemini-3.1-flash-lite-image-1k',
    provider: 'gemini',
    modelId: 'gemini-3.1-flash-lite-image',
    outputSize: '1k',
    label: 'Gemini 3.1 Flash Lite Image',
    devOnly: false,
  },
  {
    key: 'gemini-3.1-flash-image-1k',
    provider: 'gemini',
    modelId: 'gemini-3.1-flash-image',
    outputSize: '1k',
    label: 'Gemini 3.1 Flash Image 1K',
    devOnly: false,
  },
  {
    key: 'gemini-3.1-flash-image-2k',
    provider: 'gemini',
    modelId: 'gemini-3.1-flash-image',
    outputSize: '2k',
    label: 'Gemini 3.1 Flash Image 2K',
    devOnly: false,
  },
  {
    key: 'gemini-3.1-flash-image-4k',
    provider: 'gemini',
    modelId: 'gemini-3.1-flash-image',
    outputSize: '4k',
    label: 'Gemini 3.1 Flash Image 4K',
    devOnly: false,
  },
  // EZD-1121 (R26 R21; vault/build/assumptions/EZD-1121.md): OpenAI image edits at 1K only; the quality comes from the
  // tier (Fast low, Standard medium, Photoreal high) and the size from the guide image's aspect. The id is the edit
  // reference's default model, read 2026-12-06 (gpt-image-2 itself is marked Deprecated on its model page).
  {
    key: 'gpt-image-2.6-sunburst-1k',
    provider: 'openai',
    modelId: 'gpt-image-2.6-sunburst',
    outputSize: '1k',
    label: 'GPT Image 2.6 Sunburst',
    devOnly: false,
  },
  // EZD-2038 (Q-0917; S15f "Flux Kontext pro" in Standard, "Flux Kontext max" in Photoreal; vault/build/assumptions/
  // EZD-2038.md): Black Forest Labs' Kontext edit endpoints, /v1/flux-kontext-pro and /v1/flux-kontext-max. Kontext
  // outputs are about one megapixel, so 1K only.
  {
    key: 'flux-kontext-pro-1k',
    provider: 'bfl',
    modelId: 'flux-kontext-pro',
    outputSize: '1k',
    label: 'Flux Kontext pro',
    devOnly: false,
  },
  {
    key: 'flux-kontext-max-1k',
    provider: 'bfl',
    modelId: 'flux-kontext-max',
    outputSize: '1k',
    label: 'Flux Kontext max',
    devOnly: false,
  },
  {
    key: 'stub-image-1k',
    provider: 'stub',
    modelId: 'stub-image',
    outputSize: '1k',
    label: 'Stub image (test only)',
    devOnly: true,
  },
];

// The models the page offers: the stub only outside production.
export function availableModels(production: boolean): RenderModel[] {
  return RENDER_MODELS.filter((m) => !production || !m.devOnly);
}

export function modelByKey(
  key: string | null | undefined,
  models: readonly RenderModel[] = RENDER_MODELS,
) {
  return models.find((m) => m.key === key) ?? null;
}

// The registry entry a stored row names; null when the row names a model no longer in the list.
export function modelOfRow(row: {
  provider: string;
  model_id: string;
  output_size: string;
}): RenderModel | null {
  return (
    RENDER_MODELS.find(
      (m) =>
        m.provider === row.provider &&
        m.modelId === row.model_id &&
        m.outputSize === row.output_size,
    ) ?? null
  );
}
