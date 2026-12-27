import { RouteView } from "@real-router/solid";

import { Layout } from "../../shared/Layout";
import { Home } from "./pages/Home";
import { ProductDetail } from "./pages/ProductDetail";
import { ProductList } from "./pages/ProductList";

import type { JSX } from "@solidjs/web";

const links = [
  { routeName: "home", label: "Home" },
  { routeName: "products", label: "Products" },
];

function ProductsView(): JSX.Element {
  return (
    <RouteView nodeName="products">
      <RouteView.Self>
        <ProductList />
      </RouteView.Self>
      <RouteView.Match segment="detail">
        <ProductDetail />
      </RouteView.Match>
    </RouteView>
  );
}

export function App(): JSX.Element {
  return (
    <Layout title="Real-Router — Data Loading" links={links}>
      <RouteView nodeName="">
        <RouteView.Match segment="home">
          <Home />
        </RouteView.Match>
        <RouteView.Match segment="products">
          <ProductsView />
        </RouteView.Match>
        <RouteView.NotFound>
          <h1>404 — Page Not Found</h1>
        </RouteView.NotFound>
      </RouteView>
    </Layout>
  );
}
