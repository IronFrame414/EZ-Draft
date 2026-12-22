// EZD-3154 (spec "Starting a model" item 2: "placed under the plan at a scale the user sets from one known dimension";
// AC-EZD-3154-3): Drawn to scale is offered only for a plan image whose scale is set. The import start checks it with
// the storage helper (server/storage/source-files.ts), through the caller's client.
export { allHaveScale } from '../storage/source-files';
