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
// EZD-3061 (2.5D build spec "Tools by view" Plan "Ceiling light, Floor and ceiling items"; audit decision "Devices
// (reversal 3)"; vault/build/assumptions/EZD-3061.md): the one item each of the Plan's Ceiling light and Floor and
// ceiling items tools shows. Not on Electrical mode's or the Devices tool's toolbar. Each kind takes a ceiling or a
// floor host (geometry deviceHostKinds), with no height of its own.
export const HOSTED_TOOLBAR_ITEMS = ['ceiling-light', 'floor-ceiling'] as const;
export type HostedToolbarItem = (typeof HOSTED_TOOLBAR_ITEMS)[number];
export const isHostedToolbarItem = (item: string | null): item is HostedToolbarItem =>
  item === 'ceiling-light' || item === 'floor-ceiling';

export type DeviceToolbarItem = (typeof DEVICE_TOOLBAR_ITEMS)[number] | HostedToolbarItem;

export const TOOLBAR_KINDS: Readonly<Record<DeviceToolbarItem, readonly string[]>> = {
  receptacle: ['receptacle_duplex', 'receptacle_240v'],
  switch: ['switch_single', 'switch_3way', 'switch_dimmer'],
  light: ['recessed_light'],
  'low-voltage': ['data', 'tv', 'doorbell', 'speaker', 'camera', 'wifi_ap'],
  detector: ['smoke_detector', 'co_detector', 'smoke_co_detector'],
  fan: ['ceiling_fan'],
  'ev-charger': ['ev_charger'],
  disconnect: ['disconnect'],
  // EZD-3061: ceiling lights; floor items first, then the ceiling items that are not lights.
  'ceiling-light': ['recessed_light', 'pendant'],
  'floor-ceiling': [
    'receptacle_floor',
    'ceiling_fan',
    'smoke_detector',
    'co_detector',
    'smoke_co_detector',
    'speaker',
    'camera',
    'wifi_ap',
  ],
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
