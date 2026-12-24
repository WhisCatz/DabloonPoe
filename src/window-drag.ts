interface Point { x: number; y: number }
/** The hand shakes during a click: under this, in CSS pixels, the window isn't being moved. */
const SHAKE = 4;

/** A window moved by hand: where it goes for each move of the mouse, in screen pixels. */
export class WindowDrag {
  /** The window really moved since the button was pressed: its new place is worth keeping. */
  moved = false;
  private from: Point | null = null;
  /** The window's place, known only once the app has answered. */
  private window: Point | null = null;

  press(at: Point) {
    this.from = at;
    this.window = null;
    this.moved = false;
  }
  /** The answer for this press (`at`); a late one, for another press, is ignored. */
  placed(at: Point, window: Point) {
    if (this.from === at) this.window = window;
  }
  /** Where the window goes; null while there is nothing to do. */
  move(at: Point, ratio: number): Point | null {
    if (!this.from || !this.window) return null;
    const [dx, dy] = [at.x - this.from.x, at.y - this.from.y];
    if (!this.moved && Math.hypot(dx, dy) < SHAKE) return null;
    this.moved = true;
    return { x: Math.round(this.window.x + dx * ratio), y: Math.round(this.window.y + dy * ratio) };
  }
  release() {
    this.from = this.window = null;
  }
}
