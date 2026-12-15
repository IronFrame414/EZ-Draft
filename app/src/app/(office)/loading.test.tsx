// EZD-2158 (AC-EZD-2158-1, -2). Expected values: the ticket's route list (the (office) root, which is Projects, the
// (editor) project routes and the (field) routes each have a loading.tsx) and the settings/*/loading.tsx pattern
// (Skeleton rows in a SkeletonGroup: aria-busy on the group, aria-hidden rows, no wording of its own).
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import EditorProjectLoading from '../(editor)/projects/[id]/loading';
import FieldProjectLoading from '../(field)/projects/[id]/loading';
import OfficeLoading from './loading';

const CASES: [string, () => ReactElement, string][] = [
  ['(office)/loading.tsx', OfficeLoading, 'office-loading'],
  ['(editor)/projects/[id]/loading.tsx', EditorProjectLoading, 'editor-loading'],
  ['(field)/projects/[id]/loading.tsx', FieldProjectLoading, 'field-loading'],
];

describe('EZD-2158 loading screens', () => {
  for (const [file, Loading, testId] of CASES) {
    it(`AC-EZD-2158-1 ${file} exists and shows skeleton rows`, () => {
      expect(existsSync(fileURLToPath(new URL(`../${file}`, import.meta.url)))).toBe(true);
      const html = renderToStaticMarkup(<Loading />);
      expect(html.startsWith(`<div data-testid="${testId}"`)).toBe(true);
      expect(html).not.toContain('<main');
      expect(html).toContain('<div data-skeleton-group="" aria-busy="true">');
      expect(html).toMatch(/<span data-skeleton="" aria-hidden="true"/);
    });

    it(`AC-EZD-2158-2 ${file} has no wording`, () => {
      const html = renderToStaticMarkup(<Loading />);
      expect(html.replace(/<[^>]*>/g, '')).toBe('');
      expect(html).not.toMatch(/\s(aria-label|title|alt|placeholder)=/);
    });
  }
});
