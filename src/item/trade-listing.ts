// A listing of the trade site as the overlay shows it, and the seller filter opening it there.
import { hasListingPrice } from "./listing-currency-filter";
import { listingItem, type ListingItem } from "./listing-item";

export interface Listing {
  id: string;
  /** Undefined: listed without a price. */
  amount?: number;
  currency: string;
  /** The seller's note, shown when there is no price ("~b/o 5 divine"…). */
  note?: string;
  seller: string;
  /** Full account name ("Name#1234"), for the trade site's seller filter. */
  account: string;
  /** Instant Buyout (the trade site's "Travel to Hideout"). */
  instant?: boolean;
  /** Only with the user's login: the ticket the trade site's Travel to Hideout button sends. */
  hideoutToken?: string;
  indexed: string;
  ilvl?: number;
  corrupted?: boolean;
  /** The listed item, from the same fetch answer. */
  item?: ListingItem;
}

/** One entry of a fetch answer. `instant`: the search it comes from only had Instant Buyout listings. */
export function toListing(x: any, instant?: boolean): Listing {
  const priced = hasListingPrice(x);
  return {
    id: x.id,
    amount: priced ? x.listing.price.amount : undefined,
    currency: priced ? x.listing.price.currency : "",
    ...(typeof x.item?.note === "string" ? { note: x.item.note } : {}),
    seller: (x.listing?.account?.name ?? "").replace(/#\d+$/, ""),
    account: x.listing?.account?.name ?? "",
    instant,
    hideoutToken: x.listing?.hideout_token,
    indexed: x.listing?.indexed ?? "",
    ilvl: x.item?.ilvl,
    corrupted: x.item?.corrupted,
    item: listingItem(x.item),
  };
}

/** A price as shown: "1/3 divine" is 0.333, not 0.3333333333. Sorting and filters keep the exact amount. */
export const shownAmount = (amount: number) => Number(amount.toFixed(amount < 1 ? 3 : 2)) || amount;

/** Whether a listing is the user's own: `own` is "Name#1234" or "Name", from the options. */
export function isOwnAccount(account: string, own: string | undefined): boolean {
  const mine = own?.trim().toLowerCase();
  if (!mine) return false;
  const a = account.toLowerCase();
  return mine.includes("#") ? a === mine : a.replace(/#\d+$/, "") === mine;
}

/** The same search limited to one seller: the trade site can't open a single listing. */
export function sellerQuery(source: object, account: string): object {
  const query = JSON.parse(JSON.stringify(source)) as { query: { filters?: Record<string, any> } };
  const filters = (query.query.filters ??= {});
  filters.trade_filters = { filters: { ...filters.trade_filters?.filters, account: { input: account } } };
  return query;
}

export type CollapsedListing = Listing & { listedTimes: number };

/**
 * Collapses duplicate listings from the same seller into one row with a repeat count (`listedTimes`):
 * - Same account + same price + same currency always collapses (works for both Instant Buyout and In Person).
 * - Adjacent In-Person listings from the same account (within the last 2 collapsed rows) also collapse
 *   to resist price-fixer ladder spam without hiding distinct-priced Instant Buyout items.
 */
export function collapseSameSellerListings(listings: readonly Listing[]): CollapsedListing[] {
  const out: CollapsedListing[] = [];
  for (const listing of listings) {
    const acc = listing.account.trim().toLowerCase();
    if (!acc || out.length === 0) {
      out.push({ ...listing, listedTimes: 1 });
      continue;
    }
    const existing = out.find((added, idx) => {
      if (added.account.trim().toLowerCase() !== acc) return false;
      if (added.currency === listing.currency && added.amount === listing.amount) return true;
      return !listing.instant && !added.instant && out.length - idx <= 2;
    });
    if (existing) {
      existing.listedTimes += 1;
    } else {
      out.push({ ...listing, listedTimes: 1 });
    }
  }
  return out;
}

/**
 * Keeps all raw listings that belong to the first `limit` collapsed seller groups,
 * so extra batches fetched past a duplicate seller aren't discarded before collapsing.
 */
export function trimToCollapsedLimit(listings: readonly Listing[], limit: number): Listing[] {
  if (limit <= 0) return [];
  const groups: CollapsedListing[] = [];
  const kept: Listing[] = [];
  for (const listing of listings) {
    const acc = listing.account.trim().toLowerCase();
    const existing = acc
      ? groups.find((added, idx) => {
          if (added.account.trim().toLowerCase() !== acc) return false;
          if (added.currency === listing.currency && added.amount === listing.amount) return true;
          return !listing.instant && !added.instant && groups.length - idx <= 2;
        })
      : undefined;
    if (existing) {
      existing.listedTimes += 1;
      kept.push(listing);
    } else if (groups.length < limit) {
      groups.push({ ...listing, listedTimes: 1 });
      kept.push(listing);
    } else {
      break;
    }
  }
  return kept;
}

