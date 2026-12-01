import { UNKNOWN_ROUTE } from "@real-router/core";
import { Link, useRoute } from "@real-router/react";

import { Broken } from "./pages/Broken";
import { Home } from "./pages/Home";
import { NotFound } from "./pages/NotFound";
import { ProductPage } from "./pages/ProductPage";
import { Products } from "./pages/Products";
import { Report } from "./pages/Report";
import { parsePeriod, productId } from "./router/keys";

import type { JSX } from "react";

export function App(): JSX.Element {
  // `useRoute` throws on a router with no state — a stopped one, for instance.
  // The server entry therefore renders only a request that is still open.
  const { route } = useRoute();

  return (
    <div>
      <nav>
        <Link routeName="home">Home</Link>
        {" | "}
        <Link routeName="products">Products</Link>
        {" | "}
        <Link routeName="report">Report</Link>
        {" | "}
        <Link routeName="broken">Broken hook</Link>
      </nav>
      <main>
        {route.name === "home" && <Home />}
        {route.name === "products" && <Products />}
        {route.name === "product" && (
          <ProductPage id={productId(route.params)} />
        )}
        {route.name === "report" && (
          <Report period={parsePeriod(route.search.period)} />
        )}
        {route.name === "broken" && <Broken />}
        {route.name === UNKNOWN_ROUTE && <NotFound />}
      </main>
    </div>
  );
}
