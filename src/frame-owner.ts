/** The item's colours for the overlay's title bar or border (see ItemView and TradePanel). */
export interface FrameColours { grade?: string; score?: string }

/**
 * The view that set the overlay's frame colours, and those colours. Switching between the item and
 * its price check mounts the new view (which sends its colours at once) before the old one's
 * unmount hook runs: a view leaving may only clear colours it set itself, never the new view's.
 */
export function frameOwner(onChange: (colours: FrameColours) => void) {
  let owner: symbol | undefined;
  return {
    /** A view's colours (possibly none), or null when it goes away. */
    set(source: symbol, colours: FrameColours | null) {
      if (colours) {
        owner = source;
        onChange(colours);
      } else if (owner === source) {
        owner = undefined;
        onChange({});
      }
    },
  };
}
