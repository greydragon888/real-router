import { RouteView } from "@real-router/solid";

import { Layout } from "../../../shared/Layout";
import { About } from "./pages/About";
import { Home } from "./pages/Home";
import { ProductDetail } from "./pages/ProductDetail";
import { ProductsList } from "./pages/ProductsList";
import { QueryDemo } from "./pages/QueryDemo";
import { usePageTransition } from "./use-page-transition";

import type { JSX } from "@solidjs/web";

const links = [
  { routeName: "home", label: "Home" },
  { routeName: "about", label: "About" },
  { routeName: "products", label: "Products" },
  { routeName: "queryDemo", label: "Query demo" },
];

export function App(): JSX.Element {
  // eslint-disable-next-line no-unassigned-vars -- assigned by Solid ref={page} JSX binding
  let page!: HTMLDivElement;

  usePageTransition(() => page);

  return (
    <Layout title="Real-Router — Motion Animations" links={links}>
      <div ref={page}>
        <RouteView nodeName="">
          <RouteView.Match segment="home">
            <Home />
          </RouteView.Match>
          <RouteView.Match segment="products">
            <RouteView nodeName="products">
              <RouteView.Self>
                <ProductsList />
              </RouteView.Self>
              <RouteView.Match segment="detail">
                <ProductDetail />
              </RouteView.Match>
            </RouteView>
          </RouteView.Match>
          <RouteView.Match segment="about">
            <About />
          </RouteView.Match>
          <RouteView.Match segment="queryDemo">
            <QueryDemo />
          </RouteView.Match>
          <RouteView.NotFound>
            <h1>404 — Page Not Found</h1>
            <p>The page you are looking for does not exist.</p>
          </RouteView.NotFound>
        </RouteView>
      </div>
    </Layout>
  );
}
