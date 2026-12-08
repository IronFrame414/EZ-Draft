// EZD-1013 (S07 Layout phone; 11 rule 7; vault/build/assumptions/EZD-1013.md Settled "`three` loads only through
// `app/src/lazy/` on phone routes"): the phone 3D viewer, loaded by the phone editor route on the press of View in 3D.
// It reaches the 3D scene module (lazy/scene-3d) by import() once it is open.
export { PhoneViewer3d } from './PhoneViewer3d';
export type { PhoneViewer3dProps } from './PhoneViewer3d';
