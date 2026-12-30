<script lang="ts">
  import { onMount } from "svelte";

  import { useRoute, useRouter } from "@real-router/svelte";

  let { at }: { at: (moment: string) => void } = $props();

  const router = useRouter();
  const { route } = useRoute();

  // Nobody is signed in.
  $effect.pre(() => {
    if (route.current.name === "site.account") {
      void router.navigate("site.login");
    }
  });

  onMount(() => {
    at("onMount");
  });
</script>

account
