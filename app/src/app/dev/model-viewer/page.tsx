// EZD-1014 (AC-EZD-1014-1 "... loads in a model-viewer test page"; vault/build/assumptions/EZD-1014.md Settled
// "AC-EZD-1014-1 tools"): the model-viewer test page; not found in production.
import { notFound } from 'next/navigation';
import { ModelViewerProbe } from './ModelViewerProbe';

export default function Page() {
  if (process.env.VERCEL_ENV === 'production') notFound();
  return <ModelViewerProbe />;
}
