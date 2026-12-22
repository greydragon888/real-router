import type { State } from "@real-router/core";

/** The list's `?q`; none is an empty one. */
export function queryOf(route: State | undefined): string {
  const q = route?.search.q;

  return typeof q === "string" ? q : "";
}

/** The `:id` of a user's page. */
export function idOf(route: State): string {
  const { id } = route.params;

  return typeof id === "string" ? id : "";
}
