// EZD-2139 (Josh Q-0924, audit A20): reads a CSS module's declarations with their selectors, so a unit check can
// find text colour rules that use the pale tokens outside a disabled state. Small on purpose: CSS modules here are
// plain rules and @media / @supports blocks, no nesting.

export type CssDecl = {
  /** Selector of the rule the declaration sits in (whitespace squashed). */
  selector: string;
  property: string;
  value: string;
  /** 1-based line of the property name. */
  line: number;
};

/** Every declaration in a style rule (at-rule blocks are walked into; their own preludes are not selectors). */
export function cssDecls(source: string): CssDecl[] {
  // Blank comments out but keep the newlines, so line numbers stay right.
  const text = source.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const out: CssDecl[] = [];
  const stack: string[] = [];
  let buf = '';
  let bufLine = 1;
  let line = 1;
  const flushDecl = () => {
    const top = stack[stack.length - 1];
    const raw = buf;
    buf = '';
    if (top === undefined || top.startsWith('@')) return;
    const i = raw.indexOf(':');
    if (i < 0) return;
    const property = raw.slice(0, i).trim().toLowerCase();
    if (!property) return;
    const lead = raw.slice(0, raw.length - raw.trimStart().length);
    out.push({
      selector: top,
      property,
      value: raw
        .slice(i + 1)
        .replace(/\s+/g, ' ')
        .trim(),
      line: bufLine + (lead.match(/\n/g)?.length ?? 0),
    });
  };
  for (const ch of text) {
    if (ch === '{') {
      stack.push(buf.replace(/\s+/g, ' ').trim());
      buf = '';
      bufLine = line;
    } else if (ch === '}') {
      flushDecl();
      stack.pop();
      bufLine = line;
    } else if (ch === ';') {
      flushDecl();
      bufLine = line;
    } else {
      buf += ch;
    }
    if (ch === '\n') line += 1;
  }
  return out;
}

/** Split a selector list on its top-level commas (not the ones inside :is(), :not() or [attr="a,b"]). */
export function selectorParts(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of selector) {
    if (ch === '(' || ch === '[') depth += 1;
    if (ch === ')' || ch === ']') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

const DISABLED = /:disabled\b|\[disabled\]|\[aria-disabled(=(['"])true\2)?\]/;

/** True when every selector in the list targets a disabled control. */
export function isDisabledSelector(selector: string): boolean {
  const parts = selectorParts(selector);
  return parts.length > 0 && parts.every((p) => DISABLED.test(p));
}

/** Q-0924: the pale text tokens (slate-300, slate-400) and the light status colours (red, amber). */
export const PALE_TEXT_TOKEN = /var\(\s*--ez-(slate-300|slate-400|red|amber)\s*[,)]/;

// EZD-2172 (audit 2026-12-17 N11): SVG text is coloured by fill:, so the check reads fill: too. The three fills the
// audit found are not reading text and are allowed by file and selector (paths from app/src).
/** Pale fills that are not reading text: file, selector and why. */
export const PALE_FILL_ALLOWED: readonly [file: string, selector: string, why: string][] = [
  [
    'lazy/countertops/CountertopsView.module.css',
    '.seamLabel',
    'a red seam mark on the plan, outlined in ink',
  ],
  [
    'editor/import-review/ImportReview.module.css',
    '.underlay',
    'a see-through underlay shape (fill-opacity 0.25), no text',
  ],
  [
    'lazy/sheets-screen/SheetsScreen.module.css',
    '.watermark',
    'the sheet watermark, meant to be faint',
  ],
];

/**
 * Text colour rules (color: or fill:) that use a pale token outside a disabled state. With `file` (path from
 * app/src) the fills in PALE_FILL_ALLOWED for that file are left out.
 */
export function paleTextRules(source: string, file?: string): CssDecl[] {
  return cssDecls(source).filter(
    (d) =>
      (d.property === 'color' || d.property === 'fill') &&
      PALE_TEXT_TOKEN.test(d.value) &&
      !isDisabledSelector(d.selector) &&
      !(
        d.property === 'fill' &&
        PALE_FILL_ALLOWED.some(([f, sel]) => f === file && sel === d.selector)
      ),
  );
}

// EZD-2170 (audit 2026-12-17 N2, N10): white text on the light status fills. White on --ez-amber is 2.57:1 and
// white on --ez-red 4.33:1, both under 4.5:1; the fill behind white text is --ez-amber-strong or --ez-red-text.
/** The light status fills (red, amber) as a background value. */
export const LIGHT_STATUS_FILL = /var\(\s*--ez-(red|amber)\s*[,)]/;
/** White text: the surface token or a literal white. */
export const WHITE_TEXT = /^(var\(\s*--ez-surface\s*[,)].*|#fff|#ffffff|white)$/i;

/** Rules that set white text on a red or amber background (one rule, outside a disabled state). */
export function whiteOnStatusFillRules(source: string): CssDecl[] {
  const bySelector = new Map<string, CssDecl[]>();
  for (const d of cssDecls(source)) {
    const list = bySelector.get(d.selector) ?? [];
    list.push(d);
    bySelector.set(d.selector, list);
  }
  const out: CssDecl[] = [];
  for (const [selector, decls] of bySelector) {
    if (isDisabledSelector(selector)) continue;
    if (!decls.some((d) => d.property === 'color' && WHITE_TEXT.test(d.value))) continue;
    for (const d of decls)
      if (
        (d.property === 'background' || d.property === 'background-color') &&
        LIGHT_STATUS_FILL.test(d.value)
      )
        out.push(d);
  }
  return out;
}

// EZD-2228 (audit 2027-01-02 P1, P13): a `var(--ez-*)` whose name is defined nowhere resolves to nothing, so a
// `stroke:` using it draws no line at all (the Elevation zone lines under the old --ez-ink-2).
/** Every `--ez-*` name read through `var()` in `source`. */
export function ezVarsUsed(source: string): string[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return [...new Set([...text.matchAll(/var\(\s*(--ez-[\w-]+)/g)].map((m) => m[1]!))];
}

/** Every `--ez-*` custom property `source` declares (`--ez-name: value`). */
export function ezVarsDeclared(source: string): string[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return [...new Set([...text.matchAll(/(?:^|[{;\s])(--ez-[\w-]+)\s*:/g)].map((m) => m[1]!))];
}

/** The `--ez-*` names the sources read that are not in `defined`, as `file: name`, sorted. */
export function undefinedEzVars(sources: Record<string, string>, defined: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const [file, source] of Object.entries(sources))
    for (const name of ezVarsUsed(source)) if (!defined.has(name)) out.push(`${file}: ${name}`);
  return out.sort();
}

// EZD-2228 (audit 2027-01-02 P10, P13): a text colour read against the background the same rule paints.
/** Each rule (outside a disabled state) that sets both a background colour and a text colour, with both values. */
export function colourOnBackgroundRules(
  source: string,
): { selector: string; color: string; background: string; line: number }[] {
  const bySelector = new Map<string, CssDecl[]>();
  for (const d of cssDecls(source)) {
    const list = bySelector.get(d.selector) ?? [];
    list.push(d);
    bySelector.set(d.selector, list);
  }
  const out: { selector: string; color: string; background: string; line: number }[] = [];
  for (const [selector, decls] of bySelector) {
    if (isDisabledSelector(selector)) continue;
    const color = decls.findLast((d) => d.property === 'color');
    const background = decls.findLast((d) => d.property === 'background' || d.property === 'background-color');
    if (color && background)
      out.push({ selector, color: color.value, background: background.value, line: color.line });
  }
  return out;
}
