/**
 * What `src/ui` may import from `src/app` (lint rule `tevah/layers`): the controller's id lists and types,
 * never the controller itself.
 */
export { CONTROLLER_REFUSALS, LOAD_NOTICES, SAVING_STATUSES, STATUS_KINDS } from './controller/index.ts';
export type { ControllerRefusal, LoadNotice, SavingStatus } from './controller/index.ts';
