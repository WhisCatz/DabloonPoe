// Currency, essences, fragments, soul cores, runes…: items bought and sold by name, priced on
// poe.ninja and traded on the trade site's exchange (the item search doesn't list them).
import type { ParsedItem } from "./parser";
import type { ModData } from "./possible-mods";
import { SALE_TYPES } from "./trade";

const EXCHANGE_SITE = "https://www.pathofexile.com/trade2/exchange/poe2";

/**
 * The name the item is traded by, when it is one of those (no modifiers, a name poe.ninja
 * or the exchange knows); undefined for equipment and anything else.
 */
export function marketName(item: ParsedItem, data: ModData, prices: Record<string, number> = {}): string | undefined {
  if(item.gem)return undefined; // Named gems use level/quality item searches, not currency exchange.
  if (item.mods.length || ["Magic", "Rare", "Unique"].includes(item.rarity)) return undefined;
  const names = [item.name, item.baseType].filter((n): n is string => !!n);
  return names.find((n) => n in prices || !!data.exchange?.[n]);
}

/** The exchange's sellers: it takes every listing type of the price check, under the same ids. */
const status = (saleType?: string) => (SALE_TYPES.some((s) => s.id === saleType) ? saleType! : "online");
/** What a buyer pays with on the exchange. */
const HAVE = ["exalted", "divine", "chaos"];
/** What pays for the items wanted: one wanted alone never pays for itself. */
export const payingWith = (have: string[], want: string[]) => (want.length === 1 ? have.filter((id) => id !== want[0]) : have);

/** The trade site's exchange for an item, in a league, or undefined when it has no exchange id. */
export function exchangeUrl(name: string, data: ModData, league: string, saleType?: string): string | undefined {
  const id = data.exchange?.[name];
  if (!id) return undefined;
  return exchangeSearchUrl({ status: { option: status(saleType) }, have: payingWith(HAVE, [id]), want: [id] }, league);
}

/** Address opening an exchange search on the official trade site. */
export function exchangeSearchUrl(exchange: object, league: string): string {
  return `${EXCHANGE_SITE}/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify({ exchange }))}`;
}

/** The exchange request for an item's sellers, cheapest first (sent by the backend). */
export function exchangeQuery(id: string, saleType?: string): object {
  return { query: { status: { option: status(saleType) }, have: payingWith(HAVE, [id]), want: [id] }, sort: { have: "asc" }, engine: "new" };
}

/** One seller's offer: `pay` of a currency for `get` of the item, `stock` of it in store. */
export interface Offer {
  id: string;
  /** The exchange id of what is sold. */
  item: string;
  /** For one item, in `currency`. */
  price: number;
  currency: string;
  pay: number;
  get: number;
  stock: number;
  seller: string;
  account: string;
  indexed: string;
  /** Only with the user's login: the ticket of the trade site's Travel to Hideout button. */
  hideoutToken?: string;
}

/** What each exchange currency is worth, from every known price of the offers' league (none of another's). */
export function exchangeRates(snapshot: { league: string; values: Record<string, number>; units: Partial<Record<string, number>> } | null | undefined, league: string, data: ModData): Record<string, number | undefined> {
  if (!snapshot || snapshot.league !== league) return {};
  const rates: Record<string, number | undefined> = {};
  for (const [name, id] of Object.entries(data.exchange ?? {})) if (snapshot.values[name] !== undefined) rates[id] = snapshot.values[name];
  return { ...rates, ...snapshot.units };
}

/** Sort the returned offers by unit cost in one common currency. Unknown rates stay last. */
export function sortOffers(offers: Offer[], rates: Record<string, number | undefined>): Offer[] {
  const cost = (o: Offer) => {
    const rate = rates[o.currency];
    return rate !== undefined && Number.isFinite(rate) && rate > 0 && Number.isFinite(o.price) && o.price > 0 ? o.price * rate : Infinity;
  };
  return [...offers].sort((a, b) => {
    const left = cost(a), right = cost(b);
    if (left !== right) return left < right ? -1 : 1;
    if (a.currency === b.currency && Number.isFinite(a.price) && a.price > 0 && Number.isFinite(b.price) && b.price > 0 && a.price !== b.price) return a.price < b.price ? -1 : 1;
    // Binary string comparison is independent of the machine's locale and API object order.
    const key = (o: Offer) => `${o.currency}\u0000${o.id}`;
    return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
  });
}

/** The offers of an exchange answer, in its order (cheapest first). */
export function exchangeOffers(answer: { result?: Record<string, any> | any[] }): Offer[] {
  const listings = Object.values(answer.result ?? {});
  return listings.flatMap((x: any) =>
    (x?.listing?.offers ?? []).map((o: any, i: number) => {
      const pay = Number(o?.exchange?.amount) || 0;
      const get = Number(o?.item?.amount) || 1;
      return {
        id: `${x.id}-${i}`,
        item: o?.item?.currency ?? "",
        price: pay / get,
        currency: o?.exchange?.currency ?? "",
        pay,
        get,
        stock: Number(o?.item?.stock) || 0,
        seller: (x.listing?.account?.lastCharacterName ?? x.listing?.account?.name ?? "").replace(/#\d+$/, ""),
        account: x.listing?.account?.name ?? "",
        indexed: x.listing?.indexed ?? "",
        hideoutToken: x.listing?.hideout_token ?? o?.item?.hideout_token,
      } satisfies Offer;
    }),
  ).filter((o) => !o.item || o.item !== o.currency);
}
