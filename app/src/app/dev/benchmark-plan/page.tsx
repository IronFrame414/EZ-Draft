import { notFound } from 'next/navigation';
import { MessagesProvider } from '../../../lib/messages';
import { pageMessages } from '../../../server/messages/page-messages';
import { PanCommitProbe } from '../perf-probe/PanCommitProbe';
import { BenchmarkPlan } from './BenchmarkPlan';

// EZD-207c Build step 7 (vault/plans/EZD-207c.md D-Page): the plan canvas on the generated benchmark model, with
// the pan-commit probe on ?inject=pan-commit. Not found in production. EZD-901b (AC-EZD-901b-3): ?reference=benchmark
// draws the 150,000-entity benchmark reference DXF under the model.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ inject?: string | string[]; reference?: string | string[] }>;
}) {
  if (process.env.VERCEL_ENV === 'production') notFound();
  const { inject, reference } = await searchParams;
  return (
    <MessagesProvider language="en" messages={pageMessages('editor')}>
      <div
        data-perf-wait-plan=""
        {...(reference === 'benchmark' ? { 'data-perf-wait-reference': '' } : {})}
      >
        <BenchmarkPlan reference={reference === 'benchmark'} />
      </div>
      {inject === 'pan-commit' ? <PanCommitProbe /> : null}
    </MessagesProvider>
  );
}
