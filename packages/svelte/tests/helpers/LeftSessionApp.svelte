<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import ExitPage from "./ExitPage.svelte";
  import LeftPart from "./LeftPart.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    at,
    hears,
  }: { router: Router; at: (moment: string) => void; hears: Hears } = $props();

  let user = $state<{ name: string } | undefined>({ name: "Ada" });

  /** With nobody signed in there is no name to read. */
  const nameOf = (one: typeof user): string => (one as { name: string }).name;

  const signOut = () => {
    user = undefined;
    void router.navigate("site.account");
  };
</script>

<!-- The session chooses the page. -->
{#snippet dashboard()}
  <LeftPart name="dashboard" {hears} />
  <button onclick={signOut}>Sign out</button>
  <RouteView
    nodeName="site.home"
    drafts={nameOf(user) === "Ada" ? drafts : nothing}
  />
{/snippet}
{#snippet landing()}landing{/snippet}
{#snippet order()}
  <LeftPart name="order" {hears} />
  <button onclick={signOut}>Sign out</button>
{/snippet}
{#snippet drafts()}<LeftPart name="drafts" {hears} />{/snippet}
{#snippet nothing()}nothing{/snippet}
{#snippet end()}
  <ExitPage
    at={(moment) => {
      if (moment === "script") {
        signOut();
      }
    }}
    onExit={() => {}}
  />
{/snippet}

<!-- What a view does not show may not stand the end of the session. -->
<TestRouterProvider {router}>
  <RouteView
    nodeName="site.session"
    {end}
    help={nameOf(user) === "Ada" ? nothing : landing}
  />
  <RouteView
    nodeName="site"
    home={user ? dashboard : landing}
    self={nameOf(user) === "Ada" ? dashboard : landing}
    notFound={nameOf(user) === "Ada" ? nothing : landing}
    {...user ? { order } : {}}
  >
    {#snippet account()}<ExitPage {at} onExit={() => {}} />{/snippet}
    {#snippet login()}login{/snippet}
  </RouteView>
</TestRouterProvider>
