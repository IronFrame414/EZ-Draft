// EZD-2138 (AC-EZD-2138-3; CLAUDE.md rule 11, Q-0814): no module the editor entry loads in the browser with its
// first download imports @sentry/* directly. The walk starts at the page start (instrumentation-client.ts), the root
// layout and every file of the editor entry (src/app/(editor)), follows static value imports only (import() is a
// later download; `import type` ships nothing), and checks every module that runs in the browser: the page start and
// everything at or below a 'use client' file.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CODE = /\.(ts|tsx|mts|js|jsx|mjs)$/;
const TEST = /\.test\.(ts|tsx)$/;

function staticImports(text: string): string[] {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const specs: string[] = [];
  // import x from 's', import { a } from 's', export { a } from 's', export * from 's'; not `import type`/`export type`.
  for (const m of code.matchAll(
    /^\s*(?:import|export)\s+(?!type\s)[^;'"]*?\sfrom\s+['"]([^'"]+)['"]/gm,
  )) {
    specs.push(m[1]!);
  }
  // import 's' (side effect only).
  for (const m of code.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) specs.push(m[1]!);
  return specs;
}

function resolveFile(base: string): string | null {
  const tries = [
    base,
    ...['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs'].map((e) => base + e),
    ...['index.ts', 'index.tsx', 'index.js'].map((f) => path.join(base, f)),
  ];
  for (const t of tries) if (existsSync(t) && statSync(t).isFile()) return t;
  return null;
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(file));
    else if (CODE.test(entry.name) && !TEST.test(entry.name)) out.push(file);
  }
  return out.sort();
}

/** Every `<file> imports <spec>` where a browser module of the editor entry's first download imports @sentry/*. */
function sentryImportsInEditorEntry(src: string): { hits: string[]; browserModules: string[] } {
  const rel = (file: string) => path.relative(src, file).split(path.sep).join('/');
  const start = path.join(src, 'instrumentation-client.ts');
  const roots: { file: string; browser: boolean }[] = [
    ...(existsSync(start) ? [{ file: start, browser: true }] : []),
    ...['layout.tsx', 'not-found.tsx']
      .map((f) => path.join(src, 'app', f))
      .filter((f) => existsSync(f))
      .map((file) => ({ file, browser: false })),
    ...filesUnder(path.join(src, 'app', '(editor)')).map((file) => ({ file, browser: false })),
  ];
  // A module can be reached first from server code and later from browser code: it is walked once per side.
  const seen = new Set<string>();
  const hits = new Set<string>();
  const browserModules = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const { file, browser: fromBrowser } = queue.pop()!;
    if (!CODE.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    // A 'use server' file reached from browser code is a server action: the browser gets a reference to call, not
    // the file, so the walk goes on from it as server code.
    const serverAction = /^\s*['"]use server['"]/m.test(text);
    const browser = !serverAction && (fromBrowser || /^\s*['"]use client['"]/m.test(text));
    const key = `${browser ? 'b' : 's'}:${file}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (browser) browserModules.add(rel(file));
    for (const spec of staticImports(text)) {
      if (spec.startsWith('@sentry/')) {
        if (browser) hits.add(`${rel(file)} imports ${spec}`);
        continue;
      }
      const base = spec.startsWith('@/')
        ? path.join(src, spec.slice(2))
        : spec.startsWith('.')
          ? path.resolve(path.dirname(file), spec)
          : null;
      if (!base) continue;
      const next = resolveFile(base);
      if (next) queue.push({ file: next, browser });
    }
  }
  return { hits: [...hits].sort(), browserModules: [...browserModules].sort() };
}

describe('EZD-2138 no @sentry/* import in the editor entry', () => {
  it('EZD-2138 I1 no browser module of the editor entry imports @sentry/* directly', () => {
    const { hits, browserModules } = sentryImportsInEditorEntry(srcDir);
    expect(hits).toEqual([]);
    // The walk really covers the entry: the page start, its watcher and the editor's own code are in it.
    expect(browserModules).toContain('instrumentation-client.ts');
    expect(browserModules).toContain('lib/errors/browser-start.ts');
    expect(browserModules).toContain('editor/editor-session.ts');
    // The SDK start and the handled-error capture are reached by import() only.
    expect(browserModules).not.toContain('lib/errors/browser-client.ts');
    expect(browserModules).not.toContain('lib/errors/capture.ts');
  });

  it('EZD-2138 I2 the three files that hold the browser SDK are the ones the lazy path loads', () => {
    for (const f of ['browser-client.ts', 'browser-options.ts', 'capture.ts']) {
      expect(
        staticImports(readFileSync(path.join(srcDir, 'lib', 'errors', f), 'utf8')).some((s) =>
          s.startsWith('@sentry/'),
        ),
      ).toBe(true);
    }
    expect(readFileSync(path.join(srcDir, 'lib', 'errors', 'browser-start.ts'), 'utf8')).toContain(
      "import('./browser-client')",
    );
  });

  describe('on a made-up tree', () => {
    function tree(files: Record<string, string>): string {
      const root = mkdtempSync(path.join(os.tmpdir(), 'ezd-2138-'));
      for (const [name, text] of Object.entries(files)) {
        const file = path.join(root, name);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, text);
      }
      return root;
    }
    const check = (files: Record<string, string>) => {
      const root = tree(files);
      try {
        return sentryImportsInEditorEntry(root).hits;
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };
    const page =
      "import { Screen } from '../../../editor/Screen';\nexport default function Page() { return null; }\n";

    it('EZD-2138 I3 a client module two imports below an editor page that imports @sentry/browser is found', () => {
      expect(
        check({
          'app/(editor)/projects/page.tsx': page,
          'editor/Screen.tsx':
            "'use client';\nimport { report } from './report';\nexport const Screen = report;\n",
          'editor/report.ts':
            "import * as Sentry from '@sentry/browser';\nexport const report = Sentry;\n",
        }),
      ).toEqual(['editor/report.ts imports @sentry/browser']);
    });

    it('EZD-2138 I4 a static import of the capture module from editor code is found, through the @/ alias too', () => {
      expect(
        check({
          'app/(editor)/projects/page.tsx': page,
          'editor/Screen.tsx':
            "'use client';\nimport { captureBrowserError } from '@/lib/errors/capture';\nexport const Screen = captureBrowserError;\n",
          'lib/errors/capture.ts':
            "import * as Sentry from '@sentry/browser';\nexport const captureBrowserError = Sentry;\n",
        }),
      ).toEqual(['lib/errors/capture.ts imports @sentry/browser']);
    });

    it('EZD-2138 I5 a static import from the page start is found', () => {
      expect(
        check({
          'instrumentation-client.ts': "import './lib/errors/browser-client';\n",
          'lib/errors/browser-client.ts':
            "import { initAndBind } from '@sentry/core';\nexport const x = initAndBind;\n",
        }),
      ).toEqual(['lib/errors/browser-client.ts imports @sentry/core']);
    });

    it('EZD-2138 I6 import(), import type, server modules and server actions are not hits', () => {
      expect(
        check({
          'app/(editor)/projects/page.tsx':
            "import { reportError } from '../../../server/errors/sentry';\n" +
            page +
            'export const r = reportError;\n',
          'server/errors/sentry.ts':
            "import * as Sentry from '@sentry/nextjs';\nexport const reportError = Sentry;\n",
          'editor/actions.ts':
            "'use server';\nimport { reportError } from '../server/errors/sentry';\nexport async function save() { return reportError; }\n",
          'editor/Screen.tsx':
            "'use client';\nimport type { Event } from '@sentry/core';\nimport { save } from './actions';\nexport const s = save;\n" +
            "export const Screen = async (e: Event) => (await import('../lib/errors/capture')).captureBrowserError(e);\n",
          'lib/errors/capture.ts':
            "import * as Sentry from '@sentry/browser';\nexport const captureBrowserError = Sentry;\n",
        }),
      ).toEqual([]);
    });
  });
});
