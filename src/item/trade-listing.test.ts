import { expect, it } from "vitest";
import { shownAmount, toListing } from "./trade-listing";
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
