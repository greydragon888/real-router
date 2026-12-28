<script lang="ts">
  import { useRouteNode, link } from "@real-router/svelte";

  const { route } = useRouteNode("products.detail");

  const id = $derived(
    route.current && typeof route.current.params.id === "string"
      ? route.current.params.id
      : "?"
  );
</script>

<div>
  <h1>Product #{id}</h1>
  <div class="card">
    <p>Product detail page — navigated here via the <code>link</code> attachment on a card div.</p>
    <p>The attachment adds <code>role="link"</code> and <code>tabindex="0"</code> for accessibility.</p>
  </div>
  <button {@attach link({ name: "home" })}>← Back to Home (link on button)</button>
</div>
