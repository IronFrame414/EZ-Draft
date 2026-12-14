// EZD-2100 (AC-EZD-2100-1 "moving code that is not needed to show the first screen out of the first load (loaded on
// first use)"; AC-EZD-2100-3 "a part moved out of the first load shows a loading state"): the client page reaches the
// Plans tab and the choice step only through import(), and a part whose code is not there yet draws "Loading…".
// The failed download, Try again and the real download on first use: app/e2e/ezd-2100-client-room.spec.ts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { choiceStepModule, clientPlansModule } from './client-parts';
import { LazyPart } from './LazyPart';

const source = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

/** The module names of every static import or re-export that is not type-only (as NewProjectLoader.test, EZD-1999). */
function staticValueImports(text: string): string[] {
  const found: string[] = [];
  const re = /^(import|export)\s+(type\s+)?[^;]*?\sfrom\s+'([^']+)';/gms;
  for (const m of text.matchAll(re)) if (m[2] === undefined) found.push(m[3]!);
  for (const m of text.matchAll(/^import\s+'([^']+)';/gm)) found.push(m[1]!);
  return found;
}

const wrap = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('client', 'en')}>{node}</MessagesProvider>,
  );

type Part = { Part: () => React.ReactElement };
const Stub = () => <div data-testid="stub-part" />;

describe('EZD-2100 client page parts loaded on first use', () => {
  it('AC-EZD-2100-1 the page files on the first screen import the Plans tab and the choice step only by import()', () => {
    // Every client component the first screen draws (the Design tab) and the two new files.
    const firstScreen = [
      './ClientPage.tsx',
      './LazyPart.tsx',
      './client-parts.ts',
      './ClientComments.tsx',
      './RenderGallery.tsx',
      './OptionCards.tsx',
      './SelectionsCard.tsx',
      './SignatureCard.tsx',
      './ApprovedCard.tsx',
    ];
    for (const path of firstScreen) {
      const imports = staticValueImports(source(path));
      for (const moved of ['./ClientPlans', './ChoiceStep', './EdgeChoiceDetail']) {
        expect(imports, `${path} ${moved}`).not.toContain(moved);
      }
    }
    expect(source('./client-parts.ts')).toContain("import('./ClientPlans')");
    expect(source('./client-parts.ts')).toContain("import('./ChoiceStep')");
  });

  it('the lazy modules are the Plans tab and the choice step themselves', async () => {
    const plans = await clientPlansModule.load();
    const step = await choiceStepModule.load();
    expect(plans.ClientPlans).toBe((await import('./ClientPlans')).ClientPlans);
    expect(step.ChoiceStep).toBe((await import('./ChoiceStep')).ChoiceStep);
  });

  it('AC-EZD-2100-3 a part whose code is not downloaded yet shows Loading…, not the part', () => {
    const pending = lazyModule<Part>(() => new Promise<Part>(() => {}));
    const html = wrap(<LazyPart module={pending}>{(m) => <m.Part />}</LazyPart>);
    expect(html).toContain('role="status"');
    expect(html).toContain('Loading…');
    expect(html).not.toContain('stub-part');
  });

  it('a part that takes the whole page shows Loading… inside the page frame', () => {
    const pending = lazyModule<Part>(() => new Promise<Part>(() => {}));
    const html = wrap(
      <LazyPart module={pending} page>
        {(m) => <m.Part />}
      </LazyPart>,
    );
    expect(html).toMatch(/<main[^>]*>.*Loading….*<\/main>/s);
  });

  it('a part whose code is already downloaded is drawn at once, with no Loading…', async () => {
    const ready = lazyModule<Part>(() => Promise.resolve({ Part: Stub }));
    await ready.load();
    const html = wrap(<LazyPart module={ready}>{(m) => <m.Part />}</LazyPart>);
    expect(html).toContain('stub-part');
    expect(html).not.toContain('Loading…');
  });
});
