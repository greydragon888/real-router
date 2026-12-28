<script lang="ts">
  import { link, useRouter } from "@real-router/svelte";

  const router = useRouter();

  const products = [
    { id: "1", name: "Laptop", price: 999 },
    { id: "2", name: "Keyboard", price: 79 },
    { id: "3", name: "Monitor", price: 449 },
  ];
</script>

<div>
  <h1>Home</h1>
  <p>
    This example demonstrates <code>link</code> — the Svelte attachment that makes
    any element a link: <code>{"{@attach link({ name })}"}</code>.
  </p>

  <h2>Product Cards (link on div)</h2>
  <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px">
    {#each products as product (product.id)}
      <div
        class="card"
        {@attach link({ name: "products.detail", params: { id: product.id } })}
        style="cursor: pointer"
      >
        <strong>{product.name}</strong>
        <p>${product.price}</p>
      </div>
    {/each}
  </div>

  <h2 style="margin-top: 24px">Links (link on a)</h2>
  <p>
    <a href={router.buildUrl("about")} {@attach link({ name: "about" })}>
      About page (link on anchor)
    </a>
  </p>

  <h2 style="margin-top: 24px">Buttons (link on button)</h2>
  <button {@attach link({ name: "about" })}>Go to About (link on button)</button>
</div>
