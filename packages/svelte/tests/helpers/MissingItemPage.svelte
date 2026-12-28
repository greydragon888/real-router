<script lang="ts">
  import { onMount } from "svelte";

  import {
    useRoute,
    useRouteEnter,
    useRouteExit,
    useRouter,
  } from "@real-router/svelte";

  import type { CheckPlace } from "./index";

  let {
    check,
    signedIn = true,
    onEnter,
    onExit,
  }: {
    check: CheckPlace | undefined;
    signedIn?: boolean | undefined;
    onEnter?: ((entry: string) => void) | undefined;
    onExit?: ((to: string) => void) | undefined;
  } = $props();

  const TITLES: Record<string, string> = { "1": "chair", "2": "table" };
  const router = useRouter();
  const { route } = useRoute<{ id: string }>();

  // The page of an id with no record behind it shows the 404 (#2946).
  const checkAt = (place: CheckPlace): void => {
    if (check === place && !TITLES[route.current.params.id]) {
      router.navigateToNotFound();
    }
  };

  checkAt("script");

  $effect.pre(() => {
    checkAt("$effect.pre");
  });

  $effect(() => {
    checkAt("$effect");
  });

  onMount(() => {
    checkAt("onMount");
  });

  // Sends a visitor who is not signed in to the login page, and back after it.
  $effect(() => {
    if (!signedIn) {
      void router.navigate("login", {}, { returnTo: route.current.path });
    }
  });

  useRouteEnter((entry) => {
    onEnter?.(`${entry.previousRoute.name} -> ${entry.route.path}`);
  });

  useRouteExit(({ nextRoute }) => {
    onExit?.(nextRoute.path);
  });
</script>

item {TITLES[route.current.params.id]}
