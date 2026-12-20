// EZD-3003 (2.5D build spec "Project and levels": level.defaultWallHeight, default 96): the wall height the editor's
// Wall and Room rectangle tools give a new wall, from the open project's effective Defaults (the project's own
// value, else the company's, else 96). null when the value is missing or not a positive number (the tools then use
// the geometry default, 96"). Browser and server; no React.
export function wallHeightOf(values: Readonly<Record<string, unknown>>): number | null {
  const v = values['wall_height'];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}
