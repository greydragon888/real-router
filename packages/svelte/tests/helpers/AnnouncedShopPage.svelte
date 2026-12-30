<script lang="ts">
  import { useRoute, useRouter } from "@real-router/svelte";

  const HEADINGS: Record<string, string> = {
    home: "Home",
    search: "Search",
    item: "Item",
  };

  const router = useRouter();
  const { route } = useRoute();
  const search = (query: { text?: string; sort?: string }): void => {
    void router.navigate("search", {}, query);
  };
</script>

<input
  aria-label="Everywhere"
  oninput={({ currentTarget }) => {
    search({ text: currentTarget.value });
  }}
  onkeydown={({ key }) => {
    if (key === "Enter") {
      void router.navigate("item", { id: "1" });
    }
  }}
/>
<h1>{HEADINGS[route.current.name]}</h1>
{#if route.current.name === "search"}
  <input
    aria-label="On this page"
    oninput={({ currentTarget }) => {
      search({ text: currentTarget.value });
    }}
  />
  <select
    aria-label="Sort by"
    onchange={({ currentTarget }) => {
      search({ sort: currentTarget.value });
    }}
  >
    <option>name</option>
    <option>price</option>
  </select>
{/if}
