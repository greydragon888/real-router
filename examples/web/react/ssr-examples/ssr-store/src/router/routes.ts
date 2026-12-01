import {
  PRODUCTS_KEY,
  parsePeriod,
  productId,
  productKey,
  reportKey,
} from "./keys";
import { load } from "./load";

import type { AppDependencies } from "../types";
import type { Route } from "@real-router/core";

/**
 * Each route that shows data loads it in `onNavigate`, into the store it gets
 * from the router's dependencies. The hook runs on the server, where the
 * request's store waits for it, and in the browser, where the store starts
 * from what the server sent.
 */
export const routes: Route<AppDependencies>[] = [
  { name: "home", path: "/" },
  {
    name: "products",
    path: "/products",
    onNavigate: (_router, getDependency) => (_toState, _fromState, signal) =>
      load(getDependency("store"), PRODUCTS_KEY, () =>
        getDependency("api").products(signal),
      ),
  },
  {
    name: "product",
    path: "/products/:id",
    onNavigate: (_router, getDependency) => (toState, _fromState, signal) => {
      const id = productId(toState.params);

      return load(getDependency("store"), productKey(id), () =>
        getDependency("api").product(id, signal),
      );
    },
  },
  {
    name: "report",
    path: "/report?period",
    onNavigate: (_router, getDependency) => (toState, _fromState, signal) => {
      const period = parsePeriod(toState.search.period);

      return load(getDependency("store"), reportKey(period), () =>
        getDependency("api").report(period, signal),
      );
    },
  },
  {
    // A hook that throws: lifecycle-plugin reports the error to the router's
    // logger, the navigation goes on, and the server keeps serving.
    name: "broken",
    path: "/broken",
    onNavigate: () => () => {
      throw new Error("the /broken route's onNavigate hook throws on purpose");
    },
  },
];
