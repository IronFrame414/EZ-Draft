// EZD-2046 AC-EZD-2046-1, AC-EZD-2046-2, AC-EZD-2046-3: the message-key union stays a checked type at every call
// site, and the shapes that made the compiler compare every key with every other key (TS2859, then "Map maximum
// size exceeded" once the catalog grew) stay out of app/src.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { InlineError } from '../../components/states/InlineError';
import type { ToastAction, ToastOptions } from '../../components/states/toast-store';
import { getT } from './get-t';
import type { MessageKey, SpanishKey } from './catalog';
import { en } from './catalogs/en';
import { es } from './catalogs/es';

const HERE = fileURLToPath(import.meta.url);
const SRC = resolve(dirname(HERE), '../..');

type SameKeys<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe('EZD-2046 message keys stay checked as the catalog grows', () => {
  it('AC-EZD-2046-2 an unknown key passed to t() is a type error and throws', () => {
    const t = getT('dev', 'en');
    // @ts-expect-error 'dev.messages.not_a_key' is not a MessageKey
    expect(() => t('dev.messages.not_a_key')).toThrow();
    expect(t('dev.messages.sample')).toBe('Sample message');
  });

  it('AC-EZD-2046-2 an unknown key in a label or message prop is a type error', () => {
    // @ts-expect-error 'office.nope.label' is not a MessageKey
    const action: ToastAction = { label: 'office.nope.label', onPress: () => undefined };
    // @ts-expect-error 'office.nope.message' is not a MessageKey
    const toast: ToastOptions = { message: 'office.nope.message' };
    // @ts-expect-error 'error.nope' is not a MessageKey
    const inline = <InlineError message="error.nope" />;
    const good: ToastAction = { label: 'common.retry', onPress: () => undefined };
    expect([action.label, toast.message, inline.props.message, good.label]).toHaveLength(4);
  });

  it('AC-EZD-2046-2 en and es keep the same keys: es keys are exactly SpanishKey, and MessageKey is the en keys', () => {
    const esSame: SameKeys<keyof typeof es, SpanishKey> = true;
    const enSame: SameKeys<keyof typeof en, MessageKey> = true;
    // A key outside the Spanish namespaces is not a SpanishKey.
    const notSpanish: SameKeys<SpanishKey | 'office.sheet_close', SpanishKey> = false;
    expect([esSame, enSame, notSpanish]).toEqual([true, true, false]);
  });

  // AC-EZD-2046-3: these two shapes were what grew typecheck time with the catalog (tsc --extendedDiagnostics on
  // develop: identity cache 15,978,156 -> 58,742 entries, check time 77.6 s -> 17.9 s, total 82.6 s -> 20.9 s once
  // they were removed), so keeping them out keeps typecheck time from growing as keys are added.
  it('AC-EZD-2046-1 AC-EZD-2046-3 no Set or Map over the whole key union and no expectTypeOf on key unions in app/src', () => {
    const setOrMap = /\b(?:Readonly)?(?:Set|Map)<\s*(?:MessageKey|SpanishKey)\b/;
    const typeOfKeys = /(?:expectTypeOf|toEqualTypeOf)<[^>]*(?:MessageKey|SpanishKey|keyof typeof (?:en|es)\b)/;
    const found: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (file === HERE) continue;
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (setOrMap.test(line) || typeOfKeys.test(line)) found.push(`${relative(SRC, file)}:${i + 1}`);
      });
    }
    expect(found).toEqual([]);
  });
});
