/** Another window, the game included, came to the front: the main window leaves, unless it is pinned. */
export function onOutsideFocus(pinned: boolean, close: () => Promise<void>) {
  if (!pinned) close().catch(() => {});
}

export async function closeOptionsWindow(
  dismiss: () => void,
  unpin: () => Promise<void>,
  close: () => Promise<void>,
) {
  dismiss();
  await unpin();
  await close();
}
