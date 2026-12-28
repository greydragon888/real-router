<script lang="ts">
  import { link } from "../../../src/attachments/link";

  let {
    routeName,
    testId,
  }: {
    routeName: string;
    testId: string;
  } = $props();
</script>

<div {@attach link({ name: routeName })} data-testid={testId}>
  Link {testId}
</div>
