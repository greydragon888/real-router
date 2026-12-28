<script lang="ts">
  import StressLinkAttachment from "./StressLinkAttachment.svelte";

  let {
    count,
    prefix = "route",
  }: {
    count: number;
    prefix?: string;
  } = $props();

  const items = Array.from({ length: count }, (_, i) => ({
    routeName: `${prefix}${i}`,
    testId: `attached-${i}`,
    key: i,
  }));
</script>

{#each items as item (item.key)}
  <StressLinkAttachment routeName={item.routeName} testId={item.testId} />
{/each}
