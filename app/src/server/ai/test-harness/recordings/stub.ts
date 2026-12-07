// EZD-1103: the stub image model's recordings (providers/stub.ts). The stub model has no live counterpart, so these
// recordings are what it answers outside tests too (local and Preview, never production). Synthetic.
import type { Recording } from '../recorded-fetch';
import { STUB_PNG_B64 } from './image';

const stubImageEdit = (purpose: string): Recording => ({
  provider: 'stub',
  purpose,
  source: 'synthetic',
  exchanges: [
    {
      match: { method: 'POST', url: 'https://stub-image.invalid/v1/models/*' },
      response: {
        status: 200,
        json: { images: [{ mediaType: 'image/png', data: STUB_PNG_B64 }], requestId: 'stub_img_1' },
      },
    },
  ],
});

export const stubRecordings: Record<string, Recording> = {
  'stub/test.image_edit': stubImageEdit('test.image_edit'),
  'stub/render.generate': stubImageEdit('render.generate'),
};
