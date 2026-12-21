import { RouteView } from "@real-router/react";

import { Layout } from "../../shared/Layout";
import { ActivityPanel } from "./components/ActivityPanel";
import { NavigationStatus } from "./components/NavigationStatus";
import { Admin } from "./pages/Admin";
import { Home } from "./pages/Home";
import { Reports } from "./pages/Reports";
import { User } from "./pages/User";
import { Users } from "./pages/Users";

import type { JSX } from "react";

const links = [
  { routeName: "home", label: "Home" },
  { routeName: "users", label: "Users" },
  { routeName: "reports", label: "Reports" },
  { routeName: "admin", label: "Admin" },
];

export function App(): JSX.Element {
  return (
    <Layout title="Real-Router — Rx Streams" links={links}>
      <NavigationStatus />
      <RouteView nodeName="">
        <RouteView.Match segment="home">
          <Home />
        </RouteView.Match>
        <RouteView.Match segment="users">
          <Users />
        </RouteView.Match>
        <RouteView.Match segment="user">
          <User />
        </RouteView.Match>
        <RouteView.Match segment="reports">
          <Reports />
        </RouteView.Match>
        <RouteView.Match segment="admin">
          <Admin />
        </RouteView.Match>
        <RouteView.NotFound>
          <h1>404 — Page Not Found</h1>
        </RouteView.NotFound>
      </RouteView>
      <ActivityPanel />
    </Layout>
  );
}
