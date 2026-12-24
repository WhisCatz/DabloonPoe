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
