import type { JSX } from "@solidjs/web";

/**
 * A component with a bug: for the "Broken Page Demo" product it reads the
 * `document`, and a server has none. It stands behind both <Loading> sections,
 * which still wait for their data when it throws.
 */
export function Stock(props: { productId: string }): JSX.Element {
  const compact = (): boolean =>
    props.productId === "6" && document.documentElement.clientWidth < 600;

  return <p data-testid="product-stock">{compact() ? "3" : "3 in stock"}</p>;
}
