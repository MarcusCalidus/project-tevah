/** The compass over the map, which the screen keeps: `src/ui/play/compass.ts`. */
export interface CompassHandle {
  readonly node: HTMLElement;
  /** Reads the label and the needle again (the language may have changed since it was made). */
  refresh(): void;
}
