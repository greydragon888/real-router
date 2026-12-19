<script lang="ts">
  import { Link } from "@real-router/svelte";

  import { store } from "../../../../../shared/store";
  import { errorKey, PRODUCTS_KEY } from "../routes";

  import type { Product } from "../../../../../shared/api";

  let products = $state(store.get(PRODUCTS_KEY) as Product[] | undefined);
  let error = $state(store.get(errorKey(PRODUCTS_KEY)) as string | null | undefined);

  $effect(() => {
    return store.subscribe(() => {
      products = store.get(PRODUCTS_KEY) as Product[] | undefined;
      error = store.get(errorKey(PRODUCTS_KEY)) as string | null | undefined;
    });
  });
</script>

{#if error}
  <div>
    <h1>Products</h1>
    <p>Error: {error}</p>
  </div>
{:else if products === undefined}
  <div>
    <h1>Products</h1>
    <span class="spinner"></span>
    <span style="margin-left: 12px">Loading products…</span>
  </div>
{:else}
  <div>
    <h1>Products</h1>
    <p>
      Data loaded by the route's <code>onNavigate</code> hook, or fetched ahead
      by its <code>preload</code> when you hover the link.
    </p>
    {#each products as product (product.id)}
      <div class="card">
        <strong>{product.name}</strong>
        <span style="margin-left: 8px; color: #888">
          ${product.price}
        </span>
        <p>{product.description}</p>
        <Link routeName="products.detail" routeParams={{ id: product.id }}>
          View Details →
        </Link>
      </div>
    {/each}
  </div>
{/if}
