/**
 * What `src/ui` may import from `src/app` (lint rule `tevah/layers`): the controller's id lists and types,
 * never the controller itself.
 */
export { CONTROLLER_REFUSALS, LOAD_NOTICES, SAVING_STATUSES, STATUS_KINDS } from './controller/index.ts';
export type { ControllerRefusal, LoadNotice, SavingStatus } from './controller/index.ts';
import type { STATUS_KINDS } from './controller/index.ts';
/** The kinds of status the controller reports, from its own list. */
export type StatusKind = (typeof STATUS_KINDS)[number];
