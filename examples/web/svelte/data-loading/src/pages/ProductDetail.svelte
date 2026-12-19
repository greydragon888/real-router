<script lang="ts">
  import { Link, useRoute } from "@real-router/svelte";

  import { store } from "../../../../../shared/store";
  import { errorKey, productId, productKey } from "../routes";

  import type { Product } from "../../../../../shared/api";

  const { route } = useRoute();

  const key = $derived(productKey(productId(route.current.params)));

  let product = $state<Product | null | undefined>();
  let error = $state<string | null | undefined>();

  // Runs before the first render, and again when the route's `:id` changes.
  $effect.pre(() => {
    const current = key;
    const read = (): void => {
      product = store.get(current) as Product | null | undefined;
      error = store.get(errorKey(current)) as string | null | undefined;
    };

    read();

    return store.subscribe(read);
  });
</script>

{#if error}
  <div>
    <h1>Product</h1>
    <p>Error: {error}</p>
    <Link routeName="products">← Back to Products</Link>
  </div>
{:else if product === undefined}
  <div>
    <h1>Product</h1>
    <span class="spinner"></span>
    <span style="margin-left: 12px">Loading product…</span>
  </div>
{:else if product === null}
  <div>
    <h1>Product</h1>
    <p>Product not found.</p>
    <Link routeName="products">← Back to Products</Link>
  </div>
{:else}
  <div>
    <h1>{product.name}</h1>
    <div class="card">
      <p>
        <strong>Price:</strong> ${product.price}
      </p>
      <p>
        <strong>Description:</strong> {product.description}
      </p>
      <p>
        <strong>ID:</strong> {product.id}
      </p>
    </div>
    <Link routeName="products">← Back to Products</Link>
  </div>
{/if}
