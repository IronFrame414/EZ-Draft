// EZD-602 (S06 Controls Device toolbar rows; phase-06 EZD-602 "low voltage (data, TV, doorbell, speakers, cameras,
// Wi-Fi APs)"; vault/build/assumptions.md EZD-602): the toolbar's items and each item's kinds, the first its starting
// choice (DEVICE_KINDS of the geometry schema). Read only by electrical mode's lazy module (11 Budgets).

export const DEVICE_TOOLBAR_ITEMS = [
  'receptacle',
  'switch',
  'light',
  'low-voltage',
  'detector',
  'fan',
  // EZD-671 (phase-58 EZD-671 "An EV charger item on the S06 device toolbar"): after Fan, so Disconnect stays beside
  // Panel (vault/build/assumptions/EZD-671.md Open "Toolbar position").
  'ev-charger',
  // EZD-668 (phase-58 EZD-668 "A Disconnect item on the S06 device toolbar beside Panel"): last, so beside Panel.
  'disconnect',
] as const;
export type DeviceToolbarItem = (typeof DEVICE_TOOLBAR_ITEMS)[number];

export const TOOLBAR_KINDS: Readonly<Record<DeviceToolbarItem, readonly string[]>> = {
  receptacle: ['receptacle_duplex', 'receptacle_240v'],
  switch: ['switch_single', 'switch_3way', 'switch_dimmer'],
  light: ['recessed_light'],
  'low-voltage': ['data', 'tv', 'doorbell', 'speaker', 'camera', 'wifi_ap'],
  detector: ['smoke_detector', 'co_detector', 'smoke_co_detector'],
  fan: ['ceiling_fan'],
  'ev-charger': ['ev_charger'],
  disconnect: ['disconnect'],
};

/** The kind the item places next: the page's choice, else the item's first kind. */
export const chosenKind = (
  kinds: Readonly<Partial<Record<string, string>>>,
  item: DeviceToolbarItem,
) => kinds[item] ?? TOOLBAR_KINDS[item][0]!;

// EZD-604 (S06 Controls "Device toolbar: Circuit"; board S06Electrical toolbar "Circuit" after the device items):
// the Circuit tool's toolbar id. It places no device, so it is not one of DEVICE_TOOLBAR_ITEMS.
export const CIRCUIT_TOOL = 'circuit';

// EZD-605 (S06 Controls "Device toolbar: Switch leg"; board S06Electrical toolbar "Switch leg" before "Circuit"): the
// Switch leg tool's toolbar id. It places no device, so it is not one of DEVICE_TOOLBAR_ITEMS.
export const SWITCH_LEG_TOOL = 'switch-leg';

// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Panel position": a "Panel" item in the EZD-602 style): the Panel
// tool's toolbar id. It places no device (it puts a panel on a wall), so it is not one of DEVICE_TOOLBAR_ITEMS.
export const PANEL_TOOL = 'panel';
