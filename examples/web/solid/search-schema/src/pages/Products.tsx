import { Link, useNavigator, useRoute } from "@real-router/solid";
import {
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
} from "solid-js";

import type { JSX } from "solid-js";

// Typing navigates once the user pauses for this long.
const SEARCH_DEBOUNCE_MS = 300;

export function Products(): JSX.Element {
  const routeState = useRoute();
  const navigator = useNavigator();

  const q = createMemo(
    () => (routeState().route.search.q as string | undefined) ?? "",
  );
  const page = () =>
    (routeState().route.search.page as number | undefined) ?? 1;
  const sort = () =>
    (routeState().route.search.sort as string | undefined) ?? "name";

  // The input shows what is typed; the URL's `q` follows after the pause.
  const [draft, setDraft] = createSignal(q());
  let timer: ReturnType<typeof setTimeout> | undefined;

  // A new `q` — this input's own navigation, Back/Forward or a link — shows
  // in the input and drops a navigation still waiting on the debounce.
  createEffect(
    on(q, (value) => {
      clearTimeout(timer);
      setDraft(value);
    }),
  );
  onCleanup(() => {
    clearTimeout(timer);
  });

  const navigate = (
    params: Record<string, string | number | boolean | undefined>,
  ) => {
    const route = routeState().route;

    void navigator.navigate("products", route.params, {
      ...route.search,
      ...params,
    });
  };

  const search = (value: string): void => {
    const current = routeState().route.search;

    if (value === (current.q ?? "")) {
      return;
    }

    // The first query pushes an entry, so Back returns to the list without
    // it; every edit after that replaces the entry.
    void navigator.navigate(
      "products",
      {},
      { ...current, q: value || undefined, page: 1 },
      { replace: current.q !== undefined },
    );
  };

  return (
    <div>
      <h1>Products</h1>

      <div class="card">
        <h3>Current Params</h3>
        <p style={{ "margin-top": "8px" }}>
          <code>
            q={q() || "(empty)"}, page={page()}, sort={sort()}
          </code>
        </p>
        <p
          style={{
            "margin-top": "4px",
            "font-size": "13px",
            color: "#888",
          }}
        >
          These params are validated by searchSchema on every navigation.
        </p>
      </div>

      <div
        style={{
          display: "flex",
          gap: "12px",
          "margin-top": "16px",
          "align-items": "flex-end",
          "flex-wrap": "wrap",
        }}
      >
        <div class="form-group">
          <label for="search-input">Search</label>
          <input
            id="search-input"
            type="text"
            value={draft()}
            placeholder="Search products..."
            onInput={(event) => {
              const value = event.currentTarget.value;

              setDraft(value);
              clearTimeout(timer);
              timer = setTimeout(() => {
                search(value);
              }, SEARCH_DEBOUNCE_MS);
            }}
          />
        </div>

        <div class="form-group">
          <label for="sort-select">Sort by</label>
          <select
            id="sort-select"
            value={sort()}
            onChange={(event) => {
              navigate({ sort: event.currentTarget.value });
            }}
          >
            <option value="name">Name</option>
            <option value="price">Price</option>
            <option value="date">Date</option>
          </select>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          gap: "8px",
          "margin-top": "16px",
          "align-items": "center",
        }}
      >
        <button
          disabled={page() <= 1}
          onClick={() => {
            navigate({ page: page() - 1 });
          }}
        >
          ← Previous
        </button>
        <span>
          Page <strong>{page()}</strong>
        </span>
        <button
          onClick={() => {
            navigate({ page: page() + 1 });
          }}
        >
          Next →
        </button>
      </div>

      <div class="card" style={{ "margin-top": "16px" }}>
        <h3>Try Invalid Params</h3>
        <p style={{ "margin-top": "8px" }}>
          Click the link below to navigate with invalid params. The schema will
          reject them and restore defaults.
        </p>
        <div style={{ "margin-top": "8px" }}>
          <Link
            routeName="products"
            routeSearch={{ page: -1, sort: "invalid" }}
          >
            <button class="danger">/products?page=-1&sort=invalid</button>
          </Link>
        </div>
        <p
          style={{
            "margin-top": "8px",
            "font-size": "13px",
            color: "#888",
          }}
        >
          Open the browser console to see the validation error logged by the
          plugin in development mode.
        </p>
      </div>
    </div>
  );
}
