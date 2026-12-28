<script lang="ts">
  import { link } from "@real-router/svelte";
</script>

<div>
  <h1>About</h1>
  <p>
    You navigated here using <code>link</code> — the Svelte attachment for navigation.
  </p>
  <p>
    Called in the tag, <code>link()</code> takes the router of the nearest
    <code>RouterProvider</code> and follows the state that its parameters read.
  </p>
  <div {@attach link({ name: "home", options: { replace: true } })} class="card" style="cursor: pointer">
    <strong>Click this card to go Home</strong>
    <p>This div uses <code>link</code> with <code>replace: true</code>.</p>
  </div>
</div>
