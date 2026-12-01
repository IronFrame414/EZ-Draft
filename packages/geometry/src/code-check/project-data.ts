// EZD-620 (phase-06 EZD-620; 03e project "added fields"; R26 R34; vault/build/assumptions/EZD-620.md Settled rows 1
// and 3; AC-EZD-620-1): the project values the code rules read. The county sets the Energy climate zone and the
// High-Velocity Hurricane Zone flag:
// - Climate zone 1: Broward, Collier, Hendry, Lee, Miami-Dade, Monroe, Palm Beach; zone 2: every other county
//   (catalog RC-066 note, FBC-EC Table R301.1; EN-007).
// - HVHZ: Miami-Dade and Broward (catalog R3-003 needs "HVHZ (Miami-Dade/Broward)"; RC-001 note "Palm Beach County is
//   not HVHZ").
// The county is a place name, one of Florida's 67 counties. No county set means neither is known: the rules that need
// them report the county as not set, never a guess.

export const FLORIDA_COUNTIES = [
  'Alachua',
  'Baker',
  'Bay',
  'Bradford',
  'Brevard',
  'Broward',
  'Calhoun',
  'Charlotte',
  'Citrus',
  'Clay',
  'Collier',
  'Columbia',
  'DeSoto',
  'Dixie',
  'Duval',
  'Escambia',
  'Flagler',
  'Franklin',
  'Gadsden',
  'Gilchrist',
  'Glades',
  'Gulf',
  'Hamilton',
  'Hardee',
  'Hendry',
  'Hernando',
  'Highlands',
  'Hillsborough',
  'Holmes',
  'Indian River',
  'Jackson',
  'Jefferson',
  'Lafayette',
  'Lake',
  'Lee',
  'Leon',
  'Levy',
  'Liberty',
  'Madison',
  'Manatee',
  'Marion',
  'Martin',
  'Miami-Dade',
  'Monroe',
  'Nassau',
  'Okaloosa',
  'Okeechobee',
  'Orange',
  'Osceola',
  'Palm Beach',
  'Pasco',
  'Pinellas',
  'Polk',
  'Putnam',
  'St. Johns',
  'St. Lucie',
  'Santa Rosa',
  'Sarasota',
  'Seminole',
  'Sumter',
  'Suwannee',
  'Taylor',
  'Union',
  'Volusia',
  'Wakulla',
  'Walton',
  'Washington',
] as const;
export type FloridaCounty = (typeof FLORIDA_COUNTIES)[number];

export const isFloridaCounty = (v: unknown): v is FloridaCounty =>
  typeof v === 'string' && (FLORIDA_COUNTIES as readonly string[]).includes(v);

const CLIMATE_ZONE_1: readonly FloridaCounty[] = [
  'Broward',
  'Collier',
  'Hendry',
  'Lee',
  'Miami-Dade',
  'Monroe',
  'Palm Beach',
];
const HVHZ: readonly FloridaCounty[] = ['Miami-Dade', 'Broward'];

export type ClimateZone = 1 | 2;

/** The Energy climate zone of a county; null when no county is set. */
export function climateZoneOf(county: string | null | undefined): ClimateZone | null {
  if (!isFloridaCounty(county)) return null;
  return CLIMATE_ZONE_1.includes(county) ? 1 : 2;
}

/** Whether the county is in the High-Velocity Hurricane Zone; null when no county is set. */
export function isHvhzCounty(county: string | null | undefined): boolean | null {
  if (!isFloridaCounty(county)) return null;
  return HVHZ.includes(county);
}
