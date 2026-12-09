<script lang="ts">
  import StressConsumer from "./StressConsumer.svelte";
  import StressLink from "./StressLink.svelte";
  import StressLinkAction from "./StressLinkAction.svelte";
  import TransitionConsumer from "./TransitionConsumer.svelte";
</script>

<!-- One consumer of each per-router cache: the node source, the active-name
     selector, the transition source and the link-action delegation. -->
<StressConsumer nodeName="route0" />
<StressLink routeName="route1" testId="probe-link" />
<StressLinkAction routeName="route1" testId="probe-action" />
<TransitionConsumer />
