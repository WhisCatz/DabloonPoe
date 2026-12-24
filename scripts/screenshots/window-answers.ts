/**
 * What the fake backend answers for the window itself. Tauri reads `x` and `y` from the position: a null
 * one throws "Cannot use 'in' operator to search for 'Physical' in null" each time the overlay is fitted.
 */
export const WINDOW_ANSWERS: Record<string, unknown> = {
  "plugin:window|outer_position": { x: 0, y: 0 },
};
