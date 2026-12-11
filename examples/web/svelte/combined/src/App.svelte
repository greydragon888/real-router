<script lang="ts">
  import { getDependenciesApi, getRoutesApi } from "@real-router/core/api";
  import { RouterProvider, RouteView } from "@real-router/svelte";

  import { defineAbilities } from "../../../../shared/abilities";
  import { store } from "../../../../shared/store";
  import Layout from "../../shared/Layout.svelte";
  import ProgressBar from "./components/ProgressBar.svelte";
  import Admin from "./pages/Admin.svelte";
  import Checkout from "./pages/Checkout.svelte";
  import Dashboard from "./pages/Dashboard.svelte";
  import Home from "./pages/Home.svelte";
  import Login from "./pages/Login.svelte";
  import ProductDetail from "./pages/ProductDetail.svelte";
  import ProductList from "./pages/ProductList.svelte";
  import Settings from "./pages/Settings.svelte";
  import UsersLayout from "./pages/UsersLayout.svelte";
  import { publicRoutes, privateRoutes } from "./routes";

  import type { User } from "../../../../shared/api";
  import type { AppDependencies } from "./types";
  import type { Router } from "@real-router/core";

  let { router }: { router: Router<AppDependencies> } = $props();

  let user = $state(store.get("user") as User | null);

  $effect(() => {
    return store.subscribe(() => {
      user = store.get("user") as User | null;
    });
  });

  const links = $derived(
    user
      ? [
          { routeName: "dashboard", label: "Dashboard" },
          { routeName: "products", label: "Products" },
          { routeName: "users", label: "Users" },
          { routeName: "settings", label: "Settings" },
          { routeName: "admin", label: "Admin" },
          { routeName: "checkout", label: "Checkout" },
        ]
      : [
          { routeName: "home", label: "Home" },
          { routeName: "login", label: "Login" },
        ],
  );

  const onLogin = async (loggedInUser: User) => {
    store.set("user", loggedInUser);
    getDependenciesApi(router).set(
      "abilities",
      defineAbilities(loggedInUser.role),
    );
    // `replace()`, not `clear() + add()`: the router is running, so the swap
    // has to be atomic and has to notify subscribers. `clear()` is a teardown
    // primitive and refuses while a state is committed (#1612).
    getRoutesApi(router).replace(privateRoutes);
    await router.navigate("dashboard");
  };

  const onLogout = async () => {
    store.set("user", null);
    getDependenciesApi(router).set("abilities", []);
    getRoutesApi(router).replace(publicRoutes);
    await router.navigate("home");
  };
</script>

<!-- announceNavigation accepts RouteAnnouncerOptions to customize the
     screen-reader announcement text — here a custom getAnnouncementText
     replaces the default: "Navigated to " plus the first of the page's
     <h1>, document.title, the route name and the path. `prefix` is the other
     option. See the wiki's Accessibility page (Customizing the Announcement
     Text). -->
<RouterProvider
  {router}
  announceNavigation={{
    getAnnouncementText: (route) => `Now on the ${route.name} page`,
  }}
>
  <Layout title="Real-Router — Combined" {links}>
    <ProgressBar />
    <RouteView nodeName="">
      {#snippet home()}
        <Home />
      {/snippet}
      {#snippet login()}
        <Login {onLogin} />
      {/snippet}
      {#snippet dashboard()}
        <Dashboard {onLogout} />
      {/snippet}
      {#snippet products()}
        <RouteView nodeName="products">
          {#snippet self()}
            <ProductList />
          {/snippet}
          {#snippet detail()}
            <ProductDetail />
          {/snippet}
        </RouteView>
      {/snippet}
      {#snippet users()}
        <UsersLayout />
      {/snippet}
      {#snippet settings()}
        <Settings />
      {/snippet}
      {#snippet admin()}
        <Admin />
      {/snippet}
      {#snippet checkout()}
        <Checkout />
      {/snippet}
      {#snippet notFound()}
        <h1>404 — Page Not Found</h1>
        <p>The page you are looking for does not exist.</p>
        <p>Try logging in — available routes change based on auth state.</p>
      {/snippet}
    </RouteView>
  </Layout>
</RouterProvider>
