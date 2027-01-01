// EZD-222 (S15d Keyboard shortcuts; 04 Tool rail "Default key"; 11 Budgets editor download size): the part of the
// company key map the editor needs on every key: the default keys, reading a key event, and the command it runs.
// The checks, the table's resets and the command names are in shortcuts.ts, which the editor does not load: the
// editor reads the effective value the server already checked (lib/defaults/values.ts effectiveValue).
//
// Keys are written 'W', 'Shift+L', '?', 'Mod+Shift+Z' ('Mod' is Ctrl, or Cmd on a Mac, shown "Ctrl" as board
// S15dDefaults writes it).

// 04 Tool rail table and "Other default keys"; S15d Reset to default map. In command order.
// EZD-230 (phase-02.md EZD-230 "all tools ... default keys including Shift combos"): every rail tool of the 04 table,
// Pan, Look up, the tabs and Save. A tool not built yet has its row but no rail button.
export const DEFAULT_KEYS = {
  select: 'V',
  move: 'M',
  wall: 'W',
  'room-rect': 'R',
  door: 'D',
  window: 'N',
  // EZD-3057 (ticket record "the C key opens it"; AC-EZD-3057-4 "runs from the C key"): C is the Plan's Cabinet tool;
  // the Cabinets screen moved to Y, a letter no command used (vault/build/assumptions/EZD-3057.md).
  cabinet: 'C',
  cabinets: 'Y',
  countertops: 'K',
  fixtures: 'F',
  // EZD-3040b (ticket "E opens the electrical device tools on the Plan"; AC-EZD-3040b-1): E is the Plan's Devices
  // tool; Electrical mode moved to Shift+J, a key no command used (Shift+E is the 3D place on a face key;
  // vault/build/assumptions/EZD-3040b.md).
  devices: 'E',
  // EZD-3061 (vault/build/assumptions/EZD-3061.md): the Plan's Ceiling light and Floor and ceiling items tools, Shift
  // letters no command used, by Ceiling (G) and Fixtures (F).
  // EZD-3069 (2.5D build spec "Editing" "L light"): L is the Plan's Ceiling light tool; Dimension moved to Shift+N, a
  // key no command used (vault/build/assumptions/EZD-3069.md).
  'ceiling-light': 'L',
  'floor-ceiling-items': 'Shift+F',
  electrical: 'Shift+J',
  ceiling: 'G',
  catalog: 'P',
  dimension: 'Shift+N',
  text: 'T',
  sketch: 'S',
  'detail-callout': 'X',
  'revision-cloud': 'Q',
  reference: 'Shift+R',
  markup: 'Shift+M',
  'supplier-markup': 'Shift+S',
  measure: 'Shift+L',
  check: 'Shift+C',
  help: '?',
  // EZD-1708 (11 Accessibility "keyboard shortcuts for rail tools"; vault/build/assumptions/EZD-1708.md Settled "AC
  // added" "Every rail tool has a default key"): the rail tools 04 gives no key. Shift letters, as 04's own added
  // tools (Reference, Markup, Supplier markup, Measure, Check): Assistant on the Plan rail's bottom (and the Ceiling
  // view's), Garage door on the Plan rail, Keynote on the Sheets rail.
  assistant: 'Shift+A',
  'garage-door': 'Shift+D',
  // EZD-3062 (vault/build/assumptions/EZD-3062.md): Cased opening on the Plan rail, a Shift letter as Garage door.
  'cased-opening': 'Shift+O',
  // EZD-3060 (vault/build/assumptions/EZD-3060.md): the Room line tool on the Plan rail, I, a letter no command used
  // (Shift+I stays Title block on Sheets: an exact key wins).
  'room-line': 'I',
  keynote: 'Shift+K',
  // EZD-2146 (Q-0932; S13 Rail: Viewport, Title block, Symbol key; EZD-1708 Settled "every rail tool has a default
  // key"): the sheet rail's three added buttons, Shift letters as Keynote (vault/build/assumptions/EZD-2146.md).
  viewport: 'Shift+V',
  'title-block': 'Shift+I',
  'symbol-key': 'Shift+Y',
  pan: 'H',
  'look-up': 'U',
  // EZD-3068 (2.5D build spec "Screen layout" tab order; AC-EZD-3068-3): 1 to 6 choose the six header tabs in order.
  'tab-plan': '1',
  'tab-elevation': '2',
  'tab-3d': '3',
  'tab-sheets': '4',
  'tab-render': '5',
  'tab-takeoff': '6',
  undo: 'Mod+Z',
  redo: 'Mod+Shift+Z',
  copy: 'Mod+C',
  paste: 'Mod+V',
  save: 'Mod+S',
} as const;

// EZD-516 (S05 Controls "Keyboard shortcuts: V for Select; other ceiling tool shortcuts as set in company settings
// under Defaults"; S05 Decision 9; 04 Tool rail "every rail tool has a default key";
// vault/build/assumptions/EZD-516.md Settled "Ceiling tool keys"): the ceiling rail's tools, by tool id, in rail order.
// They run only on the Ceiling and Both views, where the floor tools' keys do nothing, so C, F, D, L, S, P and T are
// free there. Kept apart from DEFAULT_KEYS so `commandForKey` (the floor plan's reader) never returns one.
export const CEILING_DEFAULT_KEYS = {
  'ceiling-type': 'C',
  beam: 'B',
  'recessed-light': 'L',
  'ceiling-fan': 'F',
  'act-grid': 'A',
  hvac: 'H',
  detector: 'D',
  'low-voltage': 'S',
  'access-panel': 'P',
  soffit: 'O',
  tag: 'T',
} as const;
export type CeilingKeyId = keyof typeof CEILING_DEFAULT_KEYS;
const CEILING_KEY_IDS = Object.keys(CEILING_DEFAULT_KEYS) as CeilingKeyId[];

// The commands whose keys still run on the Ceiling and Both views (ceiling/surface.ts isFloorToolKey): a ceiling
// tool's key may not be one of theirs.
export const CEILING_KEPT_COMMANDS: ReadonlySet<string> = new Set([
  'select',
  'help',
  'undo',
  'redo',
  'copy',
  'paste',
  'ceiling',
  'check',
  // EZD-1708: the Assistant button is on the Ceiling view's rail too, so its key runs there.
  'assistant',
  'pan',
  'look-up',
  'tab-plan',
  'tab-elevation',
  'tab-3d',
  'tab-sheets',
  'tab-render',
  'tab-takeoff',
  'save',
]);

export type ShortcutId = string;
// Every command to its key in force ('' when cleared).
export type ShortcutBindings = Readonly<Record<string, string>>;

export const DEFAULT_BINDINGS: ShortcutBindings = Object.freeze({
  ...DEFAULT_KEYS,
  ...CEILING_DEFAULT_KEYS,
});

export type KeyEventLike = {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
};

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Meta', 'Alt', 'AltGraph', 'CapsLock', 'OS']);

// A key event as key text, or null when it cannot be a shortcut (a modifier alone, Alt, space, a named key).
export function keyOfEvent(e: KeyEventLike): string | null {
  if (MODIFIER_KEYS.has(e.key) || e.altKey) return null;
  if ([...e.key].length !== 1 || e.key.trim() === '') return null;
  const mod = e.ctrlKey || e.metaKey;
  const letter = /^[a-z]$/i.test(e.key);
  const base = letter ? e.key.toUpperCase() : e.key;
  // A shifted symbol ('?', '!') is its own key; Shift is kept for letters and with Mod.
  const shift = e.shiftKey && (letter || mod);
  return `${mod ? 'Mod+' : ''}${shift ? 'Shift+' : ''}${base}`;
}

// How a key reads in tooltips, the table and Help: board S15dDefaults writes "Ctrl+Z" ("Ctrl means Cmd on Mac").
export function keyLabel(key: string): string {
  return key.replace(/^Mod\+/, 'Ctrl+');
}

// The editor's map from the effective value (already checked by the server): its keys over the defaults.
// EZD-1003: every key the value sets is kept, so the walk keys (walk-keys.ts, outside the editor entry) arrive too; a
// walk key it does not set reads its default where it is used.
export function bindingsOf(effective: unknown): ShortcutBindings {
  const own = typeof effective === 'object' && effective !== null && !Array.isArray(effective) ? effective : {};
  const out: Record<string, string> = { ...DEFAULT_KEYS, ...CEILING_DEFAULT_KEYS };
  for (const [id, v] of Object.entries(own)) if (typeof v === 'string') out[id] = v;
  return out;
}

const commandBound = (bindings: ShortcutBindings, key: string): string | null => {
  for (const id of Object.keys(DEFAULT_KEYS)) if (bindings[id] === key) return id;
  return null;
};

// The command a key event runs, or null. A shifted letter no command has runs the plain letter's command, as the
// tool keys always have (Shift+W is Wall). EZD-230: Shift+R, Shift+M, Shift+S and Shift+C are Reference, Markup,
// Supplier markup and Check (04 Tool rail), so they no longer fall back to Room rectangle, Move, Sketch, Cabinets.
export function commandForKey(bindings: ShortcutBindings, e: KeyEventLike): string | null {
  const key = keyOfEvent(e);
  if (key === null) return null;
  const exact = commandBound(bindings, key);
  if (exact !== null) return exact;
  const m = /^Shift\+([A-Z])$/.exec(key);
  return m ? commandBound(bindings, m[1]) : null;
}

// EZD-516: the ceiling tool a key event turns on, on the Ceiling and Both views, or null. An exact key wins; a
// shifted letter no command has runs the plain letter's tool, as on the floor plan (Shift+C stays Check).
export function ceilingToolForKey(bindings: ShortcutBindings, e: KeyEventLike): CeilingKeyId | null {
  const key = keyOfEvent(e);
  if (key === null) return null;
  const bound = (k: string) => CEILING_KEY_IDS.find((id) => bindings[id] === k) ?? null;
  const exact = bound(key);
  if (exact !== null) return exact;
  if (commandBound(bindings, key) !== null) return null;
  const m = /^Shift\+([A-Z])$/.exec(key);
  return m ? bound(m[1]) : null;
}

// EZD-3068 (AC-EZD-3068-3): the header tab a key event chooses (the view of its 'tab-<view>' command), or null.
export function tabForKey(bindings: ShortcutBindings, e: KeyEventLike): string | null {
  const command = commandForKey(bindings, e);
  return command !== null && command.startsWith('tab-') ? command.slice('tab-'.length) : null;
}
