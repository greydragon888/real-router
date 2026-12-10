<script lang="ts">
  import { Link } from "@real-router/svelte";

  import { store } from "../../../../../shared/store";

  import type { Product } from "../../../../../shared/api";

  let products = $state(store.get("products") as Product[] | null);
  let loading = $state(store.get("products:loading") as boolean | undefined);
  let error = $state(store.get("products:error") as string | null | undefined);

  $effect(() => {
    return store.subscribe(() => {
      products = store.get("products") as Product[] | null;
      loading = store.get("products:loading") as boolean | undefined;
      error = store.get("products:error") as string | null | undefined;
    });
  });
</script>

{#if loading}
  <div>
    <h1>Products</h1>
    <span class="spinner"></span>
    <span style="margin-left: 12px">Loading products…</span>
  </div>
{:else if error}
  <div>
    <h1>Products</h1>
    <p>Error: {error}</p>
  </div>
{:else if !products}
  <div>
    <h1>Products</h1>
    <p>No data yet.</p>
  </div>
{:else}
  <div>
    <h1>Products</h1>
    <p>
      Data loaded by the route's <code>onEnter</code> hook, and fetched ahead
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
