// EZD-3043 (CLAUDE.md rule 11): the Elevation screen (its wall picker and the face's drawing) loads through this lazy
// folder when the screen first shows, with its own messages (editor/features/elevation.tsx).
export { ElevationPart, type ElevationPartInput, type ElevationPartName } from './ElevationView';
// EZD-3052: the Elevation rail (the feature's railProps reads it once this module has loaded).
export { elevationRail } from './elevation-rail';
