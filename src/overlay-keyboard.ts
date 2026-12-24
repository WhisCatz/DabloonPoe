/** What the page tells and asks: the app, and the page's own focus. */
export interface KeyboardPorts {
  /** The overlay takes the keyboard (true), or gives it back to the game. */
  send: (on: boolean) => void;
  /** The overlay's window has the focus. */
  inFront: () => boolean;
  /** A box to type in, or a list opened after typing, has the focus in the page. */
  inBox: () => boolean;
}

/** The focus may leave the window and come back while Windows activates it: looked at again after this. */
export const SETTLE_MS = 150;

/**
 * Typing in the overlay: it never takes the keyboard (the game keeps it), except while a box to type
 * in has the focus. Then the game gets it back. Losing the focus never closes the overlay from here:
 * the app sees the click outside, or the other window in front (overlay_watch.rs).
 */
export class OverlayKeyboard {
  typing = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private ports: KeyboardPorts) {}

  /** A box to type in is clicked, or gets the focus. */
  take() {
    if (this.typing && this.ports.inFront()) return;
    this.typing = true;
    this.ports.send(true);
  }
  /** The focus leaves a box. `kept`: for another box, or for a list. */
  leave(kept: boolean) {
    if (!this.typing || kept) return;
    // The window itself lost the focus: for good, or only while it is being activated.
    if (this.ports.inFront()) this.release();
    else this.settle();
  }
  /** Looks again in a moment: the window lost the focus, or the box may have gone from the page. */
  settle() {
    if (!this.typing) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.typing && !(this.ports.inFront() && this.ports.inBox())) this.release();
    }, SETTLE_MS);
  }
  release() {
    if (!this.typing) return;
    this.closed();
    this.ports.send(false);
  }
  /** The overlay closed: the app gave the keyboard back itself. */
  closed() {
    clearTimeout(this.timer);
    this.typing = false;
  }
}
