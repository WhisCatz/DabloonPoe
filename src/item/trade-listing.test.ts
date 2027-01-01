import { expect, it } from "vitest";
import { collapseSameSellerListings, shownAmount, toListing, trimToCollapsedLimit, type Listing } from "./trade-listing";
import { CDN, currencyIcon } from "./listing";

// Patch 1.0.1: old stash notes keep their fractions ("~price 1/3 divine").
it("reads a fractional price, and only rounds what is shown", () => {
  const listing = toListing({ id: "a", listing: { price: { type: "~price", amount: 1 / 3, currency: "divine" }, account: { name: "A#1" } }, item: { note: "~price 1/3 divine" } });
  expect(listing).toMatchObject({ amount: 1 / 3, currency: "divine", note: "~price 1/3 divine" });
  expect([1 / 3, 1.5, 12, 2.3333333, 0.0001].map(shownAmount)).toEqual([0.333, 1.5, 12, 2.33, 0.0001]);
});

it("resolves official CDN icons for Divine and Chaos Orbs", () => {
  expect(currencyIcon("divine")?.startsWith(CDN)).toBe(true);
  expect(currencyIcon("chaos")?.startsWith(CDN)).toBe(true);
});

const mk = (id: string, account: string, amount: number, currency = "divine", instant = false): Listing => ({
  id,
  amount,
  currency,
  seller: account.replace(/#\d+$/, ""),
  account,
  instant,
  indexed: "2027-01-01T00:00:00Z",
});

it("collapses identical-price repeats for all sale types and adjacent ladder spam for In-Person listings", () => {
  const listings = [
    mk("1", "Fixer#1", 1, "divine", false),
    mk("2", "Fixer#1", 1, "divine", false),
    mk("3", "Fixer#1", 2, "divine", false), // adjacent In-Person ladder spam
    mk("4", "Legit#2", 5, "divine", false),
    mk("5", "Merchant#3", 5, "divine", true),
    mk("6", "Merchant#3", 5, "divine", true), // identical-price Instant Buyout repeat
    mk("7", "Merchant#3", 6, "divine", true), // distinct-priced Instant Buyout stays visible
    mk("8", "", 7, "divine", false),
    mk("9", "", 7, "divine", false), // empty accounts never collapse
  ];
  const collapsed = collapseSameSellerListings(listings);
  expect(collapsed.map((c) => [c.id, c.listedTimes])).toEqual([
    ["1", 3],
    ["4", 1],
    ["5", 2],
    ["7", 1],
    ["8", 1],
    ["9", 1],
  ]);
});

it("trims raw listings by collapsed group limit so extra sellers fetched past spam are kept", () => {
  const listings = [
    mk("1", "Fixer#1", 1, "divine"),
    mk("2", "Fixer#1", 1, "divine"),
    mk("3", "Fixer#1", 1, "divine"),
    mk("4", "SellerA#2", 5, "divine"),
    mk("5", "SellerB#3", 6, "divine"),
  ];
  const trimmed = trimToCollapsedLimit(listings, 2);
  expect(trimmed.map((l) => l.id)).toEqual(["1", "2", "3", "4"]);
  expect(collapseSameSellerListings(trimmed).map((c) => [c.id, c.listedTimes])).toEqual([
    ["1", 3],
    ["4", 1],
  ]);
});

