import {
  Comment,
  getCurrentInstance,
  KeepAlive,
  onActivated,
  onBeforeUnmount,
  onMounted,
} from "vue";

import type { ComponentInternalInstance } from "vue";

// `instance.type` and the declared type of the `KeepAlive` export do not
// overlap.
const keepAliveType: unknown = KeepAlive;

/**
 * Whether `keepAlive`, which renders `child` directly, shows another component
 * or none. KeepAlive switches branches in its render and marks the one it left
 * deactivated in a post-flush callback. Under a `<Suspense>` root, the branch
 * is its fallback once mounted, or else the one the Suspense waits for, or else
 * the one it shows.
 */
function isHiddenBy(
  keepAlive: ComponentInternalInstance,
  child: ComponentInternalInstance,
): boolean {
  const root = keepAlive.subTree;
  const { suspense } = root;
  // While a `mode="out-in"` leave holds the fallback back, the branch being
  // left is still the active one; Vue flags that wait from 3.5.31.
  const fallback =
    suspense?.isInFallback && !suspense.isFallbackMountPending
      ? suspense.activeBranch
      : null;
  const shown =
    fallback ?? suspense?.pendingBranch ?? suspense?.activeBranch ?? root;

  return (
    shown.type === Comment ||
    (shown.component !== null && shown.component !== child)
  );
}

/** Whether a `<KeepAlive>` above the component shows another branch. */
function isHidden(instance: ComponentInternalInstance | null): boolean {
  for (let current = instance; current; current = current.parent) {
    const { parent } = current;

    if (
      parent !== null &&
      parent.type === keepAliveType &&
      isHiddenBy(parent, current)
    ) {
      return true;
    }
  }

  return false;
}

/** Whether the component or an ancestor is marked deactivated. */
function isDeactivated(instance: ComponentInternalInstance | null): boolean {
  for (let current = instance; current; current = current.parent) {
    if (current.isDeactivated) {
      return true;
    }
  }

  return false;
}

/**
 * Returns a check of whether the calling component is mounted, from its
 * `onMounted` to its `onBeforeUnmount`, and awake under `<KeepAlive>`: the
 * window in which `useRouteEnter` and `useRouteExit` run their handler.
 * Awake means every `<KeepAlive>` above shows its branch and neither the
 * component nor an ancestor is marked deactivated, except while the branch it
 * mounted in wakes.
 *
 * Call it in `setup()`, before an `onMounted` that reads the check.
 */
export function useIsAwake(): () => boolean {
  const instance = getCurrentInstance();
  let isMounted = false;
  // Mounted in the patch that wakes its branch: shown, while Vue marks the
  // branch deactivated until KeepAlive's activation callback.
  let isWaking = false;

  onMounted(() => {
    isMounted = true;
    isWaking = !isHidden(instance) && isDeactivated(instance);
  });
  onActivated(() => {
    isWaking = false;
  });
  // KeepAlive's activation can run the `onActivated` of a descendant that the
  // same flush unmounted: the hook leaves the root's list in a later
  // post-flush callback.
  onBeforeUnmount(() => {
    isMounted = false;
  });

  return () =>
    isMounted && !isHidden(instance) && (isWaking || !isDeactivated(instance));
}
