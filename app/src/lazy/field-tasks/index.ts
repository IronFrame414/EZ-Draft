// EZD-1420 (11 Budgets; EZD-120c B11): the Tasks tab's body (the left panel part, the task list, the task inspector
// and the pick bar) loads through this lazy folder when the Tasks tab first opens, so the entry contents check sees
// it as lazy code.
export { FieldTasksHost, type FieldTasksHostProps } from '../../editor/field-tasks/FieldTasksHost';
