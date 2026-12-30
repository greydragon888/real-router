<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import LeftPart from "./LeftPart.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears } from "./index";
  import type { Router } from "@real-router/core";

  let { router, hears }: { router: Router; hears: Hears } = $props();

  let user = $state<{ role: "guest" | "editor"; section: string } | undefined>({
    role: "guest",
    section: "site",
  });

  const signOut = () => {
    user = undefined;
    void router.navigate("site.login");
  };
</script>

<!-- One form for two routes, and a set of pages for each role. -->
{#snippet welcome()}
  <button onclick={() => (user = { role: "editor", section: "site" })}>
    Sign in
  </button>
{/snippet}
{#snippet form()}
  <LeftPart name="form" {hears} />
  <button onclick={signOut}>Sign out</button>
{/snippet}
{#snippet login()}login{/snippet}

<TestRouterProvider {router}>
  {#if user}
    <RouteView
      nodeName={user.section}
      {...{
        guest: { home: welcome },
        editor: { account: form, terms: form, login },
      }[user.role]}
    />
  {:else}
    signed out
  {/if}
</TestRouterProvider>
