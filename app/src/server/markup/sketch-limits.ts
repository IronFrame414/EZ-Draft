// EZD-2037 (vault/build/assumptions/EZD-2037.md): the most points a raw sketch stroke saves with. The markup table
// caps geometry at 16 KB (20261203150000_markup.sql); 256 points with coordinates at 1/100 inch fit well under it
// (server/markup/plan-sketch.db.test.ts). The device thins a longer stroke to this many before saving
// (editor/tools/sketch-save.ts); the markup route refuses more.
export const SKETCH_MAX_POINTS = 256;
