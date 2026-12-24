<script lang="ts">
  import StressConsumer from "./StressConsumer.svelte";
  import StressLink from "./StressLink.svelte";
  import StressLinkAction from "./StressLinkAction.svelte";
  import TransitionConsumer from "./TransitionConsumer.svelte";
</script>

<!-- One consumer of each per-router cache — the node source, the active-name
     selector and the transition source — and one of the link action, which keeps the
     router of a link under its element. -->
<StressConsumer nodeName="route0" />
<StressLink routeName="route1" testId="probe-link" />
<StressLinkAction routeName="route1" testId="probe-action" />
<TransitionConsumer />
