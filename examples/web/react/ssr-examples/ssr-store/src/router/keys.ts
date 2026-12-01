import type { Period } from "../types";
import type { Params } from "@real-router/core";

/** The store keys: the route hooks load under them, and the pages read them. */
export const PRODUCTS_KEY = "products";

/** The `:id` of the `product` route, or `""` when it is not a string. */
export function productId(params: Params): string {
  return typeof params.id === "string" ? params.id : "";
}

export function productKey(id: string): string {
  return `product:${id}`;
}

export function reportKey(period: Period): string {
  return `report:${period}`;
}

/** `?period=month` reads as `month`; anything else, or nothing, as `week`. */
export function parsePeriod(value: unknown): Period {
  return value === "month" ? "month" : "week";
}
