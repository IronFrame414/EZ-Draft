// EZD-2172 (audit 2026-12-17 N12; 11 Non-functional requirements "iPad touch targets at least 44 px"): one check
// over every component, so a new screen cannot ship a button, link or box under 44 px on touch. A control is held
// when its className carries the shared touch class (styles/touch.module.css), or one of its CSS module classes is
// sized to the touch target: by a rule inside `(any-pointer: coarse)` that sets a size, by a rule that sets its
// height to 44 px or more with every pointer, or by a ::before / ::after tap area drawn from --ez-touch-target, which
// EZD-2229 (audit 2027-01-02 P13) counts only on a button, a link or a check box or radio.
// Small on purpose: it reads JSX opening tags and CSS modules as text, no parser.
import { selectorParts } from './css-colour-rules';

/** The tags a finger presses or types into. */
export const CONTROL_TAGS = ['button', 'a', 'Link', 'input', 'select', 'textarea'] as const;

export type Control = {
  tag: string;
  /** 1-based line of the opening tag. */
  line: number;
  /** The className expression as written (whitespace squashed), or null when there is none. */
  className: string | null;
  /** CSS module classes the className names (a const it names counts), as [module, class]. */
  classes: [string, string][];
  /** CSS module classes of the <label> the control sits in, if any. */
  labelClasses: [string, string][];
  /** The tag's whole opening text. */
  text: string;
};

/** Module identifier → import path, for every `import x from '….module.css'`. */
export function cssModuleImports(tsx: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of tsx.matchAll(/import\s+(\w+)\s+from\s+['"]([^'"]+\.module\.css)['"]/g))
    out.set(m[1]!, m[2]!);
  return out;
}

/** The opening tag's text from `<tag` to its closing `>`, skipping `>` inside braces and quotes. */
function openingTag(tsx: string, start: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start + 1; i < tsx.length; i += 1) {
    const ch = tsx[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (depth === 0 && (ch === '"' || ch === "'")) quote = ch;
    else if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    else if (ch === '>' && depth === 0) return tsx.slice(start, i + 1);
  }
  return tsx.slice(start);
}

/** The className attribute's value (the braces' inside or the quoted string). */
function classNameOf(tag: string): string | null {
  const m = /\sclassName=/.exec(tag);
  if (!m) return null;
  const rest = tag.slice(m.index + m[0].length);
  if (rest[0] === '"' || rest[0] === "'") return rest.slice(1, rest.indexOf(rest[0], 1));
  if (rest[0] !== '{') return null;
  let depth = 0;
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === '{') depth += 1;
    else if (rest[i] === '}') {
      depth -= 1;
      if (depth === 0) return rest.slice(1, i).replace(/\s+/g, ' ').trim();
    }
  }
  return null;
}

function moduleClasses(
  expr: string | null,
  modules: Map<string, string>,
  consts: Map<string, string>,
): [string, string][] {
  if (!expr) return [];
  // A className built from a named string (`const button = \`${styles.button} ${touch.target}\``) counts that
  // string's classes too.
  const full = expr.replace(/(?<![.\w])(\w+)\b(?![.[\w])/g, (w) => consts.get(w) ?? w);
  const out: [string, string][] = [];
  for (const c of full.matchAll(/\b(\w+)(?:\.(\w+)|\[\s*['"]([\w-]+)['"]\s*\])/g))
    if (modules.has(c[1]!)) out.push([c[1]!, c[2] ?? c[3]!]);
  return out;
}

/** Every control opening tag in a component file. */
export function controlsIn(tsx: string): Control[] {
  const modules = cssModuleImports(tsx);
  const consts = new Map<string, string>();
  for (const m of tsx.matchAll(/^\s*(?:export )?const (\w+) =\s*([^;\n]+);/gm))
    consts.set(m[1]!, m[2]!);
  const out: Control[] = [];
  const re = new RegExp(`<(${CONTROL_TAGS.join('|')})(?=[\\s/>])`, 'g');
  for (const m of tsx.matchAll(re)) {
    const text = openingTag(tsx, m.index);
    const className = classNameOf(text);
    // The nearest <label> before the control that is not closed before it.
    const before = tsx.slice(0, m.index);
    const open = before.lastIndexOf('<label');
    const labelClasses =
      open >= 0 && before.indexOf('</label>', open) < 0
        ? moduleClasses(classNameOf(openingTag(tsx, open)), modules, consts)
        : [];
    out.push({
      tag: m[1]!,
      line: before.split('\n').length,
      className,
      classes: moduleClasses(className, modules, consts),
      labelClasses,
      text,
    });
  }
  return out;
}

/** True for an input a finger never presses itself: a hidden input. */
export function isHiddenInput(c: Control): boolean {
  if (c.tag !== 'input') return false;
  return /\stype=["']hidden["']/.test(c.text) || /\shidden(?=[\s/>]|=\{true\})/.test(c.text);
}

type CssRule = { selector: string; media: string[]; decls: [string, string][] };

/** Every style rule with the at-rule preludes around it and its declarations. */
export function cssRules(css: string): CssRule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const out: CssRule[] = [];
  const stack: { prelude: string; rule: CssRule | null }[] = [];
  let buf = '';
  const decl = () => {
    const rule = stack[stack.length - 1]?.rule;
    const i = buf.indexOf(':');
    if (rule && i > 0)
      rule.decls.push([
        buf.slice(0, i).trim().toLowerCase(),
        buf
          .slice(i + 1)
          .replace(/\s+/g, ' ')
          .trim(),
      ]);
    buf = '';
  };
  for (const ch of text) {
    if (ch === '{') {
      const prelude = buf.replace(/\s+/g, ' ').trim();
      buf = '';
      const rule: CssRule | null = prelude.startsWith('@')
        ? null
        : { selector: prelude, media: stack.map((s) => s.prelude), decls: [] };
      if (rule) out.push(rule);
      stack.push({ prelude, rule });
    } else if (ch === '}') {
      decl();
      stack.pop();
    } else if (ch === ';') decl();
    else buf += ch;
  }
  return out;
}

/**
 * The classes a selector list styles: each part's last compound, without :not(…) (`.row .x` styles .x, not .row;
 * `.input:not(.textarea)` does not style .textarea; `.x::before` is .x's own tap area).
 */
export function subjectClasses(selector: string): string[] {
  const out: string[] = [];
  for (const part of selectorParts(selector)) {
    const last = part
      .replace(/:not\([^)]*\)/g, '')
      .split(/\s*[\s>+~]\s*/)
      .pop()!;
    // A tag-qualified class (`select.input`) styles only that tag: kept as `select.input`.
    const tag = /^[a-z][a-z0-9]*/.exec(last)?.[0];
    for (const m of last.matchAll(/\.([A-Za-z_][\w-]*)/g))
      out.push(tag ? `${tag}.${m[1]!}` : m[1]!);
  }
  return out;
}

const COARSE = /any-pointer:\s*coarse/;
const TARGET = /var\(\s*--ez-touch-target\s*[,)]/;
const BIG = /^(4[4-9]|[5-9]\d|\d{3,})px$/;
const HEIGHTS = new Set(['min-height', 'height', 'block-size', 'min-block-size']);
const SIZES = new Set([
  ...HEIGHTS,
  'min-width',
  'width',
  'padding',
  'padding-block',
  'padding-top',
  'padding-bottom',
  'line-height',
  'inset',
  'top',
  'bottom',
  'border',
  'border-width',
]);

const PSEUDO = /::(before|after)\b/;

/** The classes a rule makes 44 px on touch: a size inside `(any-pointer: coarse)`, or a 44 px height for every pointer. */
function sizingRule(r: CssRule): boolean {
  const coarse = r.media.some((m) => COARSE.test(m));
  // A rule under another media query (a width, or the `(pointer: coarse)` that is false with a trackpad, audit N9)
  // holds nothing; with no media query it holds for every pointer.
  if (!coarse && r.media.length > 0) return false;
  const coarseSize = coarse && r.decls.some(([p]) => SIZES.has(p));
  const tall = r.decls.some(([p, v]) => HEIGHTS.has(p) && (TARGET.test(v) || BIG.test(v)));
  const tapArea = PSEUDO.test(r.selector) && r.decls.some(([, v]) => TARGET.test(v));
  return coarseSize || tall || tapArea;
}

/**
 * Classes a CSS module makes at least 44 px on touch by a rule on the class itself. EZD-2229 (audit 2027-01-02 P2,
 * P13): a rule on its ::before or ::after is a tap area, in tapAreaClasses, not here.
 */
export function touchSizedClasses(css: string): Set<string> {
  const out = new Set<string>();
  for (const r of cssRules(css))
    if (!PSEUDO.test(r.selector) && sizingRule(r))
      for (const c of subjectClasses(r.selector)) out.add(c);
  return out;
}

/**
 * EZD-2229 (audit 2027-01-02 P2, P13): classes a CSS module gives a ::before / ::after tap area. Browsers draw no
 * ::before or ::after on a select or a text box, so these hold only a tag that draws one (tapAreaTag).
 */
export function tapAreaClasses(css: string): Set<string> {
  const out = new Set<string>();
  for (const r of cssRules(css))
    if (PSEUDO.test(r.selector) && sizingRule(r))
      for (const c of subjectClasses(r.selector)) out.add(c);
  return out;
}

/**
 * EZD-2229 (audit 2027-01-02 P13): a tag an unseen ::after tap area enlarges: a button, a link, or a check box or
 * radio (the one input kind a browser draws ::after on in practice; a select or a text box draws none).
 */
export function tapAreaTag(c: Control): boolean {
  if (c.tag === 'button' || c.tag === 'a' || c.tag === 'Link') return true;
  return c.tag === 'input' && /\stype=["'](?:checkbox|radio)["']/.test(c.text);
}

/** Classes a CSS module hides (opacity 0, display none, a clip): the control under them is not the target. */
export function hiddenClasses(css: string): Set<string> {
  const out = new Set<string>();
  for (const r of cssRules(css)) {
    if (r.media.length > 0) continue;
    const d = new Map(r.decls);
    // opacity 0 counts only when the control also covers its label or button (absolute, inset 0 or 100 % each
    // way), so a small button shown on hover is not taken for a covered one.
    const covers =
      d.get('position') === 'absolute' &&
      (d.get('inset') === '0' || (d.get('width') === '100%' && d.get('height') === '100%'));
    const hidden =
      (d.get('opacity') === '0' && covers) ||
      d.get('display') === 'none' ||
      /inset\(\s*50%/.test(d.get('clip-path') ?? '') ||
      d.has('clip');
    if (hidden) for (const c of subjectClasses(r.selector)) out.add(c);
  }
  return out;
}

export type ModuleInfo = {
  sized: Set<string>;
  hidden: Set<string>;
  touch: boolean;
  /** EZD-2229: classes held only by a ::before / ::after tap area (tapAreaClasses). */
  tapArea: Set<string>;
};

/** What a stylesheet sizes and hides; `touch` marks styles/touch.module.css itself. */
export function moduleInfo(css: string, touch: boolean): ModuleInfo {
  return {
    sized: touchSizedClasses(css),
    hidden: hiddenClasses(css),
    touch,
    tapArea: tapAreaClasses(css),
  };
}

/** Why a control is held on touch, or null when it is not. `modules` maps the file's CSS module identifiers. */
export function heldBy(c: Control, modules: Map<string, ModuleInfo>): string | null {
  if (isHiddenInput(c)) return 'hidden input';
  // A text area of two rows or more is taller than 44 px at the app's smallest text size (12 px) with its padding.
  const rows = /\srows=(?:\{(\d+)\}|["'](\d+)["'])/.exec(c.text);
  if (c.tag === 'textarea' && rows && Number(rows[1] ?? rows[2]) >= 2)
    return 'text area of two rows or more';
  const tag = c.tag === 'Link' ? 'a' : c.tag;
  const has = (set: Set<string>, cls: string, t: string) => set.has(cls) || set.has(`${t}.${cls}`);
  for (const [ident, cls] of c.classes) {
    const m = modules.get(ident);
    if (!m) continue;
    if (m.touch && cls === 'target') return 'touch class';
    // EZD-2229 (P13): the tap-area class holds a button, a link or a check box or radio, never a select or text box.
    if (m.touch && cls === 'hitArea' && tapAreaTag(c)) return 'touch class';
    if (has(m.sized, cls, tag)) return 'touch rule';
    if (tapAreaTag(c) && has(m.tapArea, cls, tag)) return 'touch rule';
    if (has(m.hidden, cls, tag)) return 'hidden under its label or button';
  }
  for (const [ident, cls] of c.labelClasses) {
    const m = modules.get(ident);
    if (m && has(m.sized, cls, 'label')) return 'label touch rule';
  }
  return null;
}

/** The allow-list key of a control: file, tag and className as written (no line number, so edits above keep it). */
export function controlKey(file: string, c: Control): string {
  return `${file} <${c.tag}> ${c.className ?? ''}`;
}
