<script lang="ts">
  import { useRoute, useNavigator } from "@real-router/svelte";

  // Typing navigates once the user pauses for this long.
  const SEARCH_DEBOUNCE_MS = 300;

  const { route } = useRoute();
  const navigator = useNavigator();

  let params = $derived(route.current.search);
  let query = $derived((params.q as string | undefined) ?? "");
  let page = $derived((params.page as number | undefined) ?? 1);
  let sort = $derived((params.sort as string | undefined) ?? "name");

  // The input shows what is typed; a new `q` — this input's own navigation,
  // Back/Forward or a link — shows in it again.
  let draft = $derived(query);
  let timer: ReturnType<typeof setTimeout> | undefined;

  // A new `q`, or leaving the page, drops a navigation still waiting on the
  // debounce.
  $effect(() => {
    void query;

    return () => {
      clearTimeout(timer);
    };
  });

  function onSearchInput(value: string) {
    draft = value;
    clearTimeout(timer);
    timer = setTimeout(() => {
      setSearch(value);
    }, SEARCH_DEBOUNCE_MS);
  }

  function setSearch(value: string) {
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
  }

  function setPage(newPage: number) {
    void navigator.navigate(
      "products",
      {},
      {
        ...navigator.getState()?.search,
        page: newPage,
      },
    );
  }

  function setSort(value: string) {
    void navigator.navigate(
      "products",
      {},
      {
        ...navigator.getState()?.search,
        sort: value,
        page: 1,
      },
    );
  }

  function tryInvalid() {
    void navigator.navigate("products", {}, { page: -1, sort: "invalid" });
  }
</script>

<div>
  <h1>Products</h1>

  <div class="card">
    <h3>Current Params</h3>
    <p style="margin-top: 8px">
      <code>q={query || "(empty)"}, page={page}, sort={sort}</code>
    </p>
    <p style="margin-top: 4px; font-size: 13px; color: #888">
      These params are validated by searchSchema on every navigation.
    </p>
  </div>

  <div style="display: flex; gap: 12px; margin-top: 16px; flex-wrap: wrap; align-items: flex-end">
    <div class="form-group">
      <label for="search-input">Search</label>
      <input
        id="search-input"
        type="text"
        placeholder="Search products…"
        value={draft}
        oninput={(e) => { onSearchInput((e.target as HTMLInputElement).value); }}
      />
    </div>

    <div class="form-group">
      <label for="sort-select">Sort by</label>
      <select id="sort-select" value={sort} onchange={(e) => { setSort((e.target as HTMLSelectElement).value); }}>
        <option value="name">Name</option>
        <option value="price">Price</option>
        <option value="date">Date</option>
      </select>
    </div>

    <div style="display: flex; gap: 8px; align-items: flex-end; padding-top: 18px">
      <button disabled={page <= 1} onclick={() => { setPage(page - 1); }}>
        Previous
      </button>
      <span style="padding: 8px 4px; font-size: 14px">
        Page <strong>{page}</strong>
      </span>
      <button onclick={() => { setPage(page + 1); }}>Next</button>
    </div>
  </div>

  <div style="margin-top: 16px">
    <p style="margin-bottom: 8px"><strong>Try invalid values:</strong></p>
    <button class="danger" onclick={tryInvalid}>
      /products?page=-1&amp;sort=invalid
    </button>
    <p style="margin-top: 8px; font-size: 13px; color: #888">
      The plugin validates and replaces invalid values with schema defaults.
      Check the browser console for validation warnings.
    </p>
  </div>
</div>
