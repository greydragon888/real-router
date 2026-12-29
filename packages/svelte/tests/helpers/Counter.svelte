<script lang="ts">
  let clicks = $state(0);
</script>

<button type="button" onclick={() => clicks++}>{clicks}</button>
