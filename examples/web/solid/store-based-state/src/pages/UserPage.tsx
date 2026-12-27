import { useRoute, useRouteStore } from "@real-router/solid";
import { createEffect, createSignal } from "solid-js";

import type { JSX } from "@solidjs/web";

// Each effect below computes a new object, so its second half runs every time the
// computation re-runs: the count shows how often a navigation wakes the reader.

function HeaderStore(): JSX.Element {
  const state = useRouteStore();
  const [count, setCount] = createSignal(0);

  createEffect(
    () => ({ id: state.route?.params.id as string | undefined }),
    ({ id }) => {
      setCount((c) => c + 1);
      console.log(`[Header Store] effect ran — id=${id}`);
    },
  );

  return (
    <div class="card">
      <strong>Header (useRouteStore → params.id)</strong>
      <p>User ID: {state.route?.params.id}</p>
      <p style={{ "font-size": "13px", color: "#888" }}>
        Effect count: {count()}
      </p>
    </div>
  );
}

function SidebarStore(): JSX.Element {
  const state = useRouteStore();
  const [count, setCount] = createSignal(0);

  createEffect(
    () => ({ page: state.route?.search.page as string | undefined }),
    ({ page }) => {
      setCount((c) => c + 1);
      console.log(`[Sidebar Store] effect ran — page=${page}`);
    },
  );

  return (
    <div class="card">
      <strong>Sidebar (useRouteStore → search.page)</strong>
      <p>Page: {state.route?.search.page ?? "default"}</p>
      <p style={{ "font-size": "13px", color: "#888" }}>
        Effect count: {count()}
      </p>
    </div>
  );
}

function SignalComparison(): JSX.Element {
  const routeState = useRoute();
  const [count, setCount] = createSignal(0);

  createEffect(
    () => ({ id: routeState().route.params.id as string }),
    ({ id }) => {
      setCount((c) => c + 1);
      console.log(`[Signal] effect ran — id=${id}`);
    },
  );

  return (
    <div class="card">
      <strong>Signal comparison (useRoute → params.id)</strong>
      <p>User ID: {routeState().route.params.id}</p>
      <p style={{ "font-size": "13px", color: "#888" }}>
        Effect count: {count()} — re-runs on ANY param change
      </p>
    </div>
  );
}

export function UserPage(): JSX.Element {
  return (
    <div>
      <h1>User Profile</h1>
      <p>
        Change <code>page</code> param above — Header (store) stays still,
        Sidebar (store) updates, Signal always updates.
      </p>
      <div
        style={{
          display: "flex",
          "flex-direction": "column",
          gap: "12px",
          "margin-top": "16px",
        }}
      >
        <HeaderStore />
        <SidebarStore />
        <SignalComparison />
      </div>
    </div>
  );
}
