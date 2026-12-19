import { RouteView } from "@real-router/react";

import { Layout } from "../../shared/Layout";
import { Home } from "./pages/Home";
import { OrdersLayout } from "./pages/OrdersLayout";

import type { JSX } from "react";

const links = [
  { routeName: "home", label: "Home" },
  { routeName: "orders", label: "Orders" },
];

export function App(): JSX.Element {
  return (
    <Layout title="Real-Router — Nested Data" links={links}>
      <RouteView nodeName="">
        <RouteView.Match segment="home">
          <Home />
        </RouteView.Match>
        <RouteView.Match segment="orders">
          <OrdersLayout />
        </RouteView.Match>
        <RouteView.NotFound>
          <h1>404 — Page Not Found</h1>
        </RouteView.NotFound>
      </RouteView>
    </Layout>
  );
}
