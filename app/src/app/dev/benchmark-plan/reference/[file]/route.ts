// EZD-901b (AC-EZD-901b-3): the benchmark page's reference files with no database (server/references/
// benchmark-files.ts): `files.json`, then the layer files it names. Not found in production.
import {
  BENCHMARK_FILES_NAME,
  LAYER_FILE_NAME,
  benchmarkFiles,
  benchmarkReference,
} from '../../../../../server/references/benchmark-files';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
): Promise<Response> {
  if (process.env.VERCEL_ENV === 'production') return new Response(null, { status: 404, headers });
  const { file } = await params;
  if (file !== BENCHMARK_FILES_NAME && !LAYER_FILE_NAME.test(file)) {
    return new Response(null, { status: 404, headers });
  }
  const c = await benchmarkReference();
  if (file === BENCHMARK_FILES_NAME)
    return Response.json({ reference: benchmarkFiles(c) }, { headers });
  const bytes = c.files.get(file);
  if (!bytes) return new Response(null, { status: 404, headers });
  return new Response(bytes, {
    headers: { ...headers, 'content-type': 'application/octet-stream' },
  });
}
