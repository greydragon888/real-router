import { Link, RouteView } from "@real-router/solid";

import { Home } from "./pages/Home";
import { NotFound } from "./pages/NotFound";
import { UserProfile } from "./pages/UserProfile";
import { UsersList } from "./pages/UsersList";

import type { JSX } from "@solidjs/web";

export function App(): JSX.Element {
  return (
    <div>
      <nav>
        <Link routeName="home">Home</Link>
        {" | "}
        <Link routeName="users">Users</Link>
      </nav>
      <main>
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
          <RouteView.NotFound>
            <NotFound />
          </RouteView.NotFound>
        </RouteView>
      </main>
    </div>
  );
}
