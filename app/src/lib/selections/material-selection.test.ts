// EZD-3124 AC-EZD-3124-1 (2.5D build spec "Selection types": color name, brand and code, hex value, sheen; product
// image, real width and height, product name and link; tile or plank image, size, pattern stack, offset,
// herringbone or diagonal, grout width and color; stone or slab image, real size, vein direction). The server's
// check: each kind takes its own values and refuses a hex that is not six digits, a size of zero or less, a pattern
// outside the four and a negative grout width. No cost or price key is taken.
import { describe, expect, it } from 'vitest';
import { SELECTION_KINDS, TILE_LAYOUT_PATTERNS, VEIN_DIRECTIONS } from './kinds';
import { parseSelectionInput } from './material-selection';

const COLOR = {
  kind: 'color',
  name: 'Cabinet white',
  data: { brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'semi_gloss' },
} as const;
const PRODUCT = {
  kind: 'product_image',
  name: 'Range hood',
  data: {
    imagePath: null,
    width: 30,
    height: 18,
    productName: 'Chimney hood 30"',
    link: 'https://example.com/hood',
  },
} as const;
const TILE = {
  kind: 'tile_plank',
  name: 'Floor tile',
  data: {
    imagePath: null,
    width: 12,
    length: 24,
    pattern: 'offset',
    groutWidth: 0.125,
    groutColor: '#808080',
  },
} as const;
const SLAB = {
  kind: 'stone_slab',
  name: 'Counter quartz',
  data: { imagePath: null, width: 126, height: 63, vein: 'horizontal' },
} as const;

const withData = (base: { data: object }, patch: object) => ({
  ...base,
  data: { ...base.data, ...patch },
});

describe('EZD-3124 selection input', () => {
  it('AC-EZD-3124-1 the four kinds parse with every value the spec lists', () => {
    expect(SELECTION_KINDS).toEqual(['color', 'product_image', 'tile_plank', 'stone_slab']);
    for (const s of [COLOR, PRODUCT, TILE, SLAB]) expect(parseSelectionInput(s)).toEqual(s);
    for (const pattern of TILE_LAYOUT_PATTERNS)
      expect(parseSelectionInput(withData(TILE, { pattern }))).not.toBeNull();
    expect(TILE_LAYOUT_PATTERNS).toEqual(['stack', 'offset', 'herringbone', 'diagonal']);
    for (const vein of VEIN_DIRECTIONS)
      expect(parseSelectionInput(withData(SLAB, { vein }))).not.toBeNull();
    expect(VEIN_DIRECTIONS).toEqual(['horizontal', 'vertical']);
    // A grout width of zero is allowed; only a negative one is refused.
    expect(parseSelectionInput(withData(TILE, { groutWidth: 0 }))).not.toBeNull();
  });

  it('AC-EZD-3124-1 a color without a six-digit hex value is refused', () => {
    for (const hex of ['#FFF', 'EDEAE0', '#EDEAE', '#EDEAE00', '#GGGGGG', '', null])
      expect(parseSelectionInput(withData(COLOR, { hex })), String(hex)).toBeNull();
    const noHex: Record<string, unknown> = { ...COLOR.data };
    delete noHex.hex;
    expect(parseSelectionInput({ ...COLOR, data: noHex })).toBeNull();
  });

  it('AC-EZD-3124-1 an image kind with a width or height of zero or less is refused', () => {
    for (const size of [0, -1, -0.5]) {
      expect(parseSelectionInput(withData(PRODUCT, { width: size }))).toBeNull();
      expect(parseSelectionInput(withData(PRODUCT, { height: size }))).toBeNull();
      expect(parseSelectionInput(withData(TILE, { width: size }))).toBeNull();
      expect(parseSelectionInput(withData(TILE, { length: size }))).toBeNull();
      expect(parseSelectionInput(withData(SLAB, { width: size }))).toBeNull();
      expect(parseSelectionInput(withData(SLAB, { height: size }))).toBeNull();
    }
  });

  it('AC-EZD-3124-1 a pattern outside the four and a negative grout width are refused', () => {
    for (const pattern of ['straight', 'basketweave', 'Stack', ''])
      expect(parseSelectionInput(withData(TILE, { pattern }))).toBeNull();
    expect(parseSelectionInput(withData(TILE, { groutWidth: -0.0625 }))).toBeNull();
    expect(parseSelectionInput(withData(SLAB, { vein: 'diagonal' }))).toBeNull();
  });

  it('AC-EZD-3124-3 no cost, price or supplier-cost key is taken, at the top or in data', () => {
    expect(parseSelectionInput({ ...COLOR, unitCost: 12 })).toBeNull();
    for (const key of ['cost', 'price', 'unitCost', 'sellPrice', 'supplierCost'])
      for (const s of [COLOR, PRODUCT, TILE, SLAB])
        expect(parseSelectionInput(withData(s, { [key]: 1 })), `${s.kind} ${key}`).toBeNull();
  });

  it('a kind takes only its own values, names are trimmed and blank text reads as none', () => {
    expect(parseSelectionInput({ ...COLOR, kind: 'stone_slab' })).toBeNull();
    expect(parseSelectionInput({ ...COLOR, kind: 'wallpaper' })).toBeNull();
    expect(parseSelectionInput({ ...COLOR, name: '   ' })).toBeNull();
    expect(parseSelectionInput({ ...COLOR, name: 'x'.repeat(121) })).toBeNull();
    expect(parseSelectionInput(withData(COLOR, { sheen: 'shiny' }))).toBeNull();
    expect(parseSelectionInput(withData(PRODUCT, { link: 'javascript:alert(1)' }))).toBeNull();
    expect(parseSelectionInput(withData(PRODUCT, { imagePath: '../other/x.webp' }))).toBeNull();
    expect(
      parseSelectionInput({ ...withData(COLOR, { brand: ' ', code: '' }), name: ' Trim ' }),
    ).toEqual({ ...COLOR, name: 'Trim', data: { ...COLOR.data, brand: null, code: null } });
  });
});
