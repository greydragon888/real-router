<script lang="ts">
  import StressConsumer from "./StressConsumer.svelte";
  import StressLink from "./StressLink.svelte";
  import StressLinkAttachment from "./StressLinkAttachment.svelte";
  import TransitionConsumer from "./TransitionConsumer.svelte";
</script>

<!-- One consumer of each per-router cache — the node source, the active-name
     selector and the transition source — and an attached link, which keeps its
     router under its element. -->
<StressConsumer nodeName="route0" />
<StressLink routeName="route1" testId="probe-link" />
<StressLinkAttachment routeName="route1" testId="probe-attached" />
<TransitionConsumer />
