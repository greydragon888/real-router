import { RouteView } from "@real-router/solid";

import { Layout } from "../../shared/Layout";
import { Home } from "./pages/Home";
import { Products } from "./pages/Products";

import type { JSX } from "@solidjs/web";

const links = [
  { routeName: "home", label: "Home" },
  { routeName: "products", label: "Products" },
];

export function App(): JSX.Element {
  return (
    <Layout title="Real-Router — Search Schema" links={links}>
      <RouteView nodeName="">
        <RouteView.Match segment="home">
          <Home />
        </RouteView.Match>
        <RouteView.Match segment="products">
          <Products />
        </RouteView.Match>
        <RouteView.NotFound>
          <h1>404 — Page Not Found</h1>
        </RouteView.NotFound>
      </RouteView>
    </Layout>
  );
}
