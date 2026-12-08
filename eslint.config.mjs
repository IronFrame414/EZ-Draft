// EZD-001 · one flat ESLint config for the workspace (vault/plans/EZD-001.md Step 3).
// Ignores every folder the tools must never scan (PROCESS-EZDRAFT.md section 5; PROCESS.md section 14).
// All TS/JS: @eslint/js recommended + typescript-eslint recommended (not type-checked).
// app/** only: the flat configs of eslint-config-next (core-web-vitals, typescript); packages/geometry gets no Next or React config.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import ezdraft from './eslint-rules/index.mjs';
import { pinnedReactVersion } from './eslint-rules/react-version.mjs';
import {
  EDITOR_CODE,
  EDITOR_CODE_IMPORTERS,
  HEAVY_PACKAGES,
  LAZY_ROOT,
  PATH_ALIASES,
} from './eslint-rules/boundaries.mjs';

const APP = ['app/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'];
// Absolute so the Next plugin finds app/ whether ESLint runs from the root (T7, T8) or from app/ (the app lint script).
const APP_DIR = path.join(import.meta.dirname, 'app');
const NO_POLLING =
  'No polling (11 Performance rule 11; EZD-018). Push over Realtime. A display-only timer needs an eslint-disable comment with the reason.';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/.next/**',
      '**/dist/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      'app/next-env.d.ts',
      '.claude/**',
      'vault/**',
      'spikes/**',
      'app/src/server/db/database.types.ts',
      // EZD-1014: three's Draco decoder, copied unchanged for model-viewer (a test checks the copy).
      'app/public/draco/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...[...nextCoreWebVitals, ...nextTypescript].map((cfg) => ({ ...cfg, files: APP })),
  {
    files: APP,
    settings: {
      next: { rootDir: APP_DIR },
      // EZD-186 (Q-0324): an exact react version, not 'detect', so a root lint never warns about react.
      react: { version: pinnedReactVersion(APP_DIR) },
    },
  },
  // EZD-026a · phone screens never carry literal interface text (vault/plans/EZD-026a.md Step 4; R26 R17). EZD-015a adds the states folder.
  {
    files: [
      'app/src/app/(field)/**/*.{tsx,jsx}',
      'app/src/components/field/**/*.{tsx,jsx}',
      'app/src/components/phone/**/*.{tsx,jsx}',
      'app/src/components/states/**/*.{tsx,jsx}',
      'app/src/components/disclaimer/**/*.{tsx,jsx}',
    ],
    ignores: ['**/*.test.*', '**/*.spec.*'],
    plugins: { ezdraft },
    rules: {
      'ezdraft/no-literal-ui-string': [
        'error',
        { allowedKeyPrefixes: ['common.', 'field.', 'error.'] },
      ],
    },
  },
  {
    files: ['app/src/app/(client)/**/*.{tsx,jsx}', 'app/src/components/client/**/*.{tsx,jsx}'],
    ignores: ['**/*.test.*', '**/*.spec.*'],
    plugins: { ezdraft },
    rules: {
      'ezdraft/no-literal-ui-string': [
        'error',
        { allowedKeyPrefixes: ['common.', 'client.', 'error.'] },
      ],
    },
  },
  {
    files: ['app/src/app/dev/messages/**/*.{tsx,jsx}'],
    ignores: ['**/*.test.*', '**/*.spec.*'],
    plugins: { ezdraft },
    rules: {
      'ezdraft/no-literal-ui-string': [
        'error',
        { allowedKeyPrefixes: ['common.', 'field.', 'error.', 'dev.'] },
      ],
    },
  },
  // EZD-007e: the sign-in pages have a Spanish mode, so a literal would show English to a Spanish user (R26 R17; R24 #40).
  {
    files: [
      'app/src/app/sign-in/**/*.{tsx,jsx}',
      'app/src/app/auth/confirm/**/*.{tsx,jsx}',
      'app/src/components/auth/**/*.{tsx,jsx}',
      'app/src/app/terms/**/*.{tsx,jsx}',
    ],
    ignores: ['**/*.test.*', '**/*.spec.*'],
    plugins: { ezdraft },
    rules: {
      'ezdraft/no-literal-ui-string': ['error', { allowedKeyPrefixes: ['common.', 'error.'] }],
    },
  },
  // EZD-018 Step 7 · no polling loops anywhere in the app (11 Performance rule 11). A later block that sets
  // no-restricted-globals or no-restricted-properties for these files must repeat these entries.
  {
    files: ['app/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.*', '**/*.spec.*', '**/test-utils/**', '**/test-harness/**'],
    rules: {
      'no-restricted-globals': ['error', { name: 'setInterval', message: NO_POLLING }],
      'no-restricted-properties': [
        'error',
        { object: 'window', property: 'setInterval', message: NO_POLLING },
        { object: 'globalThis', property: 'setInterval', message: NO_POLLING },
        { object: 'self', property: 'setInterval', message: NO_POLLING },
      ],
    },
  },
  // EZD-020 Step 4 · heavy libraries only in their lazy places, lazy modules only by import(), editor code only in
  // the editor (11 Performance rule 7). Paths are relative to this file's folder, whatever the cwd.
  {
    files: ['app/src/**/*.{ts,tsx,js,jsx,mjs,cjs}', 'packages/*/src/**/*.{ts,tsx,js,mjs}'],
    ignores: ['**/*.test.*', '**/*.spec.*', '**/test-utils/**', '**/test-harness/**', '**/e2e/**'],
    plugins: { ezdraft },
    rules: {
      'ezdraft/import-boundaries': [
        'error',
        {
          rootDir: path.dirname(fileURLToPath(import.meta.url)),
          packages: HEAVY_PACKAGES,
          lazyRoot: LAZY_ROOT,
          editorCode: EDITOR_CODE,
          editorCodeImporters: EDITOR_CODE_IMPORTERS,
          aliases: PATH_ALIASES,
        },
      ],
    },
  },
  // EZD-133 Step 4 · browser code never queries tables (03b rule 1; R26 R1). Browser code: a 'use client' file, or a
  // file outside serverPaths (vault/plans/EZD-133.md D1). Paths are relative to this file's folder, whatever the cwd.
  {
    files: ['app/src/**/*.{ts,tsx,js,jsx,mjs,cjs}', 'packages/*/src/**/*.{ts,tsx,js,mjs}'],
    ignores: ['**/*.test.*', '**/*.spec.*', '**/test-utils/**', '**/test-harness/**', '**/e2e/**'],
    plugins: { ezdraft },
    rules: {
      'ezdraft/no-browser-table-query': [
        'error',
        {
          rootDir: path.dirname(fileURLToPath(import.meta.url)),
          serverPaths: [
            'app/src/server/',
            'app/src/app/',
            'app/src/proxy.ts',
            'app/src/instrumentation.ts',
          ],
        },
      ],
    },
  },
  // EZD-1932 (audit S8) · a 'use client' file never imports server-only code: the package itself, or a file that
  // imports it (server/auth/admin-auth.ts and server/jobs/db.ts hold the secret key). Paths relative to this folder.
  {
    files: ['app/src/**/*.{ts,tsx,js,jsx,mjs,cjs}'],
    ignores: ['**/*.test.*', '**/*.spec.*', '**/test-utils/**', '**/test-harness/**', '**/e2e/**'],
    plugins: { ezdraft },
    rules: {
      'ezdraft/no-client-server-only': [
        'error',
        { rootDir: path.dirname(fileURLToPath(import.meta.url)), aliases: PATH_ALIASES },
      ],
    },
  },
  // EZD-1905 (AC-EZD-1905-2) · the geometry root index is frozen; a new area is imported as @ezdraft/geometry/<area>.
  {
    files: ['packages/geometry/src/index.ts'],
    plugins: { ezdraft },
    rules: { 'ezdraft/geometry-root-index-frozen': 'error' },
  },
  // EZD-2000 (AC-EZD-2000-1 (3), (4); Q-0814) · a server page or layout starts independent reads together, and a page
  // sends only its own messages. Dev pages answer 404 in production (proxy.ts, server/dev-gate.ts) and are left out.
  {
    files: ['app/src/app/**/{page,layout}.{ts,tsx}'],
    ignores: ['app/src/app/dev/**', 'app/src/app/*/dev/**', '**/*.test.*'],
    plugins: { ezdraft },
    rules: { 'ezdraft/parallel-server-reads': 'error' },
  },
  // The messages rule reads every app file that can render a page's provider (server/settings/settings-root.tsx was
  // one of audit F1's three), tests and test helpers left out.
  {
    files: ['app/src/**/*.tsx'],
    ignores: [
      'app/src/app/dev/**',
      'app/src/app/*/dev/**',
      '**/*.test.*',
      '**/*.test-helpers.*',
      '**/test-utils/**',
    ],
    plugins: { ezdraft },
    rules: { 'ezdraft/page-own-messages': 'error' },
  },
);
