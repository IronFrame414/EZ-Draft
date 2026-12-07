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
