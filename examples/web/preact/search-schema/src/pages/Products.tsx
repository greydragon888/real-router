import { Link, useNavigator, useRoute } from "@real-router/preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

import type { JSX } from "preact";

// Typing navigates once the user pauses for this long.
const SEARCH_DEBOUNCE_MS = 300;

export function Products(): JSX.Element {
  const { route } = useRoute();
  const navigator = useNavigator();

  const q = (route.search.q as string | undefined) ?? "";
  const page = (route.search.page as number | undefined) ?? 1;
  const sort = (route.search.sort as string | undefined) ?? "name";

  // The input shows what is typed; the URL's `q` follows after the pause.
  const [draft, setDraft] = useState(q);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // A new `q` — this input's own navigation, Back/Forward or a link — shows
  // in the input and drops a navigation still waiting on the debounce.
  // ⚠ A layout effect: Preact runs `useEffect` after the next paint, and a
  // keystroke before it would have its text reset and its navigation dropped.
  useLayoutEffect(() => {
    setDraft(q);

    return () => {
      clearTimeout(timer.current);
    };
  }, [q]);

  const navigate = (
    search: Record<string, string | number | boolean | undefined>,
  ) => {
    void navigator.navigate("products", {}, { ...route.search, ...search });
  };

  const search = (value: string): void => {
    const current = navigator.getState()?.search ?? {};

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

      <div className="card">
        <h3>Current Params</h3>
        <p style={{ marginTop: "8px" }}>
          <code>
            q={q || "(empty)"}, page={page}, sort={sort}
          </code>
        </p>
        <p
          style={{
            marginTop: "4px",
            fontSize: "13px",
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
          marginTop: "16px",
          alignItems: "flex-end",
          flexWrap: "wrap",
        }}
      >
        <div className="form-group">
          <label htmlFor="search-input">Search</label>
          <input
            id="search-input"
            type="text"
            value={draft}
            placeholder="Search products..."
            onInput={(event) => {
              const value = (event.target as HTMLInputElement).value;

              setDraft(value);
              clearTimeout(timer.current);
              timer.current = setTimeout(() => {
                search(value);
              }, SEARCH_DEBOUNCE_MS);
            }}
          />
        </div>

        <div className="form-group">
          <label htmlFor="sort-select">Sort by</label>
          <select
            id="sort-select"
            value={sort}
            onChange={(event) => {
              navigate({ sort: (event.target as HTMLSelectElement).value });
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
          marginTop: "16px",
          alignItems: "center",
        }}
      >
        <button
          disabled={page <= 1}
          onClick={() => {
            navigate({ page: page - 1 });
          }}
        >
          ← Previous
        </button>
        <span>
          Page <strong>{page}</strong>
        </span>
        <button
          onClick={() => {
            navigate({ page: page + 1 });
          }}
        >
          Next →
        </button>
      </div>

      <div className="card" style={{ marginTop: "16px" }}>
        <h3>Try Invalid Params</h3>
        <p style={{ marginTop: "8px" }}>
          Click the link below to navigate with invalid params. The schema will
          reject them and restore defaults.
        </p>
        <div style={{ marginTop: "8px" }}>
          <Link
            routeName="products"
            routeSearch={{ page: -1, sort: "invalid" }}
          >
            <button className="danger">/products?page=-1&sort=invalid</button>
          </Link>
        </div>
        <p
          style={{
            marginTop: "8px",
            fontSize: "13px",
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
