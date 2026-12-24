/** Invalidates asynchronous window work when the overlay is hidden or replaced. */
export class OverlayLifetime {
  private revision = 0;
  private visible = false;
  private disposed = false;
  private unlisteners = new Set<() => void>();
  open() { if (!this.disposed) { this.visible = true; ++this.revision; } return this.revision; }
  close() { this.visible = false; ++this.revision; }
  ticket() { return this.revision; }
  current(ticket: number) { return !this.disposed && this.visible && ticket === this.revision; }
  /** A listener registration can finish after Vue has already unmounted the component. */
  async track(pending: Promise<() => void>): Promise<() => void> {
    const unlisten = await pending;
    let active = true;
    const release = () => {
      if (!active) return;
      active = false;
      this.unlisteners.delete(release);
      unlisten();
    };
    if (this.disposed) release();
    else this.unlisteners.add(release);
    return release;
  }
  dispose() {
    this.disposed = true;
    this.close();
    for (const release of this.unlisteners) release();
  }
}
