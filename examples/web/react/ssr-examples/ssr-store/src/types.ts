import type { Store } from "../../../../../shared/store";

export interface Product {
  id: string;
  name: string;
  price: number;
}

export type Period = "week" | "month";

export interface SalesReport {
  period: Period;
  orders: number;
  revenue: number;
}

/**
 * Where the data comes from. The server entry reads the catalog in process
 * (`src/catalog.ts`); the client entry calls the server's JSON API
 * (`src/client-api.ts`). Every method rejects with `signal.reason` once
 * `signal` aborts.
 */
export interface CatalogApi {
  products: (signal: AbortSignal) => Promise<readonly Product[]>;
  product: (id: string, signal: AbortSignal) => Promise<Product | null>;
  report: (period: Period, signal: AbortSignal) => Promise<SalesReport>;
}

/** The router's dependencies: what the route hooks read through `getDependency`. */
export interface AppDependencies {
  api: CatalogApi;
  store: Store;
}
