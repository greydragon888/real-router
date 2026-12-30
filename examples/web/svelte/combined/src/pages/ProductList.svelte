<script lang="ts">
  import { Link, useNavigator, useRoute } from "@real-router/svelte";

  import { PRODUCTS_PAGE_SIZE } from "../../../../../shared/api";
  import { store } from "../../../../../shared/store";
  import { errorKey, productsKey, productsQuery } from "../routes";

  import type { Product } from "../../../../../shared/api";

  const { route } = useRoute();
  const navigator = useNavigator();

  const query = $derived(productsQuery(route.current.search));
  const key = $derived(productsKey(query));

  let products = $state<Product[] | undefined>();
  let error = $state<string | null | undefined>();

  // Runs before the first render, and again when `?page` or `?sort` changes.
  $effect.pre(() => {
    const current = key;
    const read = (): void => {
      products = store.get(current) as Product[] | undefined;
      error = store.get(errorKey(current)) as string | null | undefined;
    };

    read();

    return store.subscribe(read);
  });

  // The URL names the page: the route's hook loads it, and `?lang` stays.
  function show(search: { page?: number; sort?: string }): void {
    void navigator.navigate("products", {}, { ...route.current.search, ...search });
  }

  // `aria-disabled` and not `disabled`: a button that gets disabled loses the
  // focus, and a new query of the page gives it to nothing else.
  const isFirstPage = $derived(query.page <= 1);
  const isLastPage = $derived((products?.length ?? 0) < PRODUCTS_PAGE_SIZE);
</script>

<div>
  <h1>Products</h1>
  <div style="display: flex; gap: 12px; align-items: flex-end; margin-bottom: 16px">
    <div class="form-group">
      <label for="sort-select">Sort by</label>
      <select
        id="sort-select"
        value={query.sort}
        onchange={(event) => {
          show({ sort: (event.target as HTMLSelectElement).value, page: 1 });
        }}
      >
        <option value="name">Name</option>
        <option value="price">Price</option>
        <option value="date">Newest</option>
      </select>
    </div>
    <button
      aria-disabled={isFirstPage}
      style:opacity={isFirstPage ? 0.5 : 1}
      onclick={() => {
        if (!isFirstPage) {
          show({ page: query.page - 1 });
        }
      }}
    >
      ← Previous
    </button>
    <span role="status">Page <strong>{query.page}</strong></span>
    <button
      aria-disabled={isLastPage}
      style:opacity={isLastPage ? 0.5 : 1}
      onclick={() => {
        if (!isLastPage) {
          show({ page: query.page + 1 });
        }
      }}
    >
      Next →
    </button>
  </div>
  {#if error}
    <p>Error: {error}</p>
  {:else if products === undefined}
    <div>
      <span class="spinner"></span>
      <span style="margin-left: 12px">Loading products…</span>
    </div>
  {:else if products.length === 0}
    <p>No products on this page.</p>
  {:else}
    {#each products as product (product.id)}
      <div class="card">
        <strong>{product.name}</strong>
        <span style="margin-left: 8px; color: #888">
          ${product.price}
        </span>
        <p>{product.description}</p>
        <Link routeName="products.detail" routeParams={{ id: product.id }}>View Details →</Link>
      </div>
    {/each}
  {/if}
</div>
