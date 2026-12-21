import { RouteView } from "@real-router/react";

import { store } from "../../../../shared/store";
import { Layout } from "../../shared/Layout";
import { Home } from "./pages/Home";
import { Login } from "./pages/Login";
import { Products } from "./pages/Products";
import { Requests } from "./pages/Requests";
import { SessionCard } from "./pages/SessionCard";
import { SESSION_KEY } from "./session";
import { useStoreValue } from "./useStoreValue";

import type { Session } from "../../../../shared/api";
import type { JSX } from "react";

const publicLinks = [
  { routeName: "home", label: "Home" },
  { routeName: "login", label: "Sign in" },
];

const privateLinks = [{ routeName: "products", label: "Products" }];

export function App(): JSX.Element {
  const session = useStoreValue(store, SESSION_KEY) as
    Session | null | undefined;

  return (
    <Layout
      title="Real-Router — Session Expiry"
      links={session ? privateLinks : publicLinks}
    >
      {session && <SessionCard session={session} />}
      <RouteView nodeName="">
        <RouteView.Match segment="home">
          <Home />
        </RouteView.Match>
        <RouteView.Match segment="login">
          <Login />
        </RouteView.Match>
        <RouteView.Match segment="products">
          <Products />
        </RouteView.Match>
        <RouteView.NotFound>
          <h1>404 — Page Not Found</h1>
        </RouteView.NotFound>
      </RouteView>
      <Requests />
    </Layout>
  );
}
