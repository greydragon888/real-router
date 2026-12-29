<script lang="ts">
  import { onMount } from "svelte";

  import { useRouteExit } from "@real-router/svelte";

  import ExitPagePart from "./ExitPagePart.svelte";

  let {
    at,
    onExit,
  }: {
    at: (moment: string) => void;
    onExit: (whose: string, route: string) => void;
  } = $props();

  let element: HTMLElement;

  $effect(() => {
    at("$effect above useRouteExit");
  });

  onMount(() => {
    at("onMount above useRouteExit");
  });

  useRouteExit(({ route }) => {
    onExit("page", route.name);
    element.classList.add("leaving");
  });

  // svelte-ignore state_referenced_locally
  at("script");

  $effect.pre(() => {
    at("$effect.pre");
  });

  $effect(() => {
    at("$effect");
  });

  onMount(() => {
    at("onMount");
  });

  queueMicrotask(() => {
    at("microtask");
  });
</script>

<section bind:this={element}>account<ExitPagePart {at} /></section>
