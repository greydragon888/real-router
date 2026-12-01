import type { CatalogApi, Period, Product, SalesReport } from "./types";

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new Error(`GET ${url} answered ${response.status}`);
  }

  return (await response.json()) as T;
}

/** The data, read over the server's JSON API: the client entry's `api`. */
export const clientApi: CatalogApi = {
  products: (signal) => getJson<readonly Product[]>("/api/products", signal),
  product: (id, signal) =>
    getJson<Product | null>(`/api/products/${encodeURIComponent(id)}`, signal),
  report: (period: Period, signal) =>
    getJson<SalesReport>(`/api/report?period=${period}`, signal),
};
