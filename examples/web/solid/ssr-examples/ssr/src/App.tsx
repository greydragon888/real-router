import { Link, RouteView } from "@real-router/solid";
import { Errored } from "solid-js";

import { AutoMeta } from "./components/AutoMeta";
import { Admin } from "./pages/Admin";
import { AsyncPage } from "./pages/AsyncPage";
import { BrokenPage } from "./pages/BrokenPage";
import { Dashboard } from "./pages/Dashboard";
import { Form } from "./pages/Form";
import { Home } from "./pages/Home";
import { NotFound } from "./pages/NotFound";
import { PageError } from "./pages/PageError";
import { UserProfile } from "./pages/UserProfile";
import { UsersList } from "./pages/UsersList";

import type { JSX } from "@solidjs/web";

export function App(): JSX.Element {
  return (
    <div>
      <AutoMeta />
      <nav>
        <Link routeName="home">Home</Link>
        {" | "}
        <Link routeName="users">Users</Link>
        {" | "}
        <Link routeName="dashboard">Dashboard</Link>
        {" | "}
        <Link routeName="admin" data-testid="nav-admin">
          Admin
        </Link>
      </nav>
      <main>
        <Errored fallback={(_error, reset) => <PageError reset={reset} />}>
          <RouteView nodeName="">
            <RouteView.Match segment="home">
              <Home />
            </RouteView.Match>
            <RouteView.Match segment="users">
              <div>
                <h1>Users</h1>
                <RouteView nodeName="users">
                  <RouteView.Self>
                    <UsersList />
                  </RouteView.Self>
                  <RouteView.Match segment="profile">
                    <UserProfile />
                  </RouteView.Match>
                </RouteView>
              </div>
            </RouteView.Match>
            <RouteView.Match segment="dashboard">
              <Dashboard />
            </RouteView.Match>
            <RouteView.Match segment="admin">
              <Admin />
            </RouteView.Match>
            <RouteView.Match segment="asyncPage">
              <AsyncPage />
            </RouteView.Match>
            <RouteView.Match segment="brokenPage">
              <BrokenPage />
            </RouteView.Match>
            <RouteView.Match segment="form">
              <Form />
            </RouteView.Match>
            <RouteView.NotFound>
              <NotFound />
            </RouteView.NotFound>
          </RouteView>
        </Errored>
      </main>
    </div>
  );
}
