import type { CatalogApi, Period, Product, SalesReport } from "./types";

const PRODUCTS: readonly Product[] = [
  { id: "1", name: "Laptop", price: 999 },
  { id: "2", name: "Keyboard", price: 79 },
  { id: "3", name: "Monitor", price: 449 },
];

const REPORTS: Record<Period, SalesReport> = {
  week: { period: "week", orders: 42, revenue: 18_310 },
  month: { period: "month", orders: 187, revenue: 81_945 },
};

/**
 * How long each query takes. The list answers within the server's budget
 * for waiting on the store (`STORE_BUDGET_MS` in `src/entry-server.tsx`),
 * and so does one product, sooner than the list; the report does not, so the
 * server sends that page without its data and the browser loads it.
 */
const DELAY_MS = { products: 600, product: 100, report: 2000 } as const;

function respond<T>(value: T, ms: number, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason as Error);

      return;
    }

    const timer = setTimeout(() => {
      resolve(value);
    }, ms);

    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason as Error);
      },
      { once: true },
    );
  });
}

/** The data, read in process: the server entry's `api`, and the JSON API's source. */
export const catalog: CatalogApi = {
  products: (signal) => respond(PRODUCTS, DELAY_MS.products, signal),
  product: (id, signal) =>
    respond(
      PRODUCTS.find((product) => product.id === id) ?? null,
      DELAY_MS.product,
      signal,
    ),
  report: (period, signal) => respond(REPORTS[period], DELAY_MS.report, signal),
};
