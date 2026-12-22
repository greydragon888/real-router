import { adoptThenable } from "@real-router/core/utils";
import { createDismissableError } from "@real-router/sources";
import { defineComponent, h, watch, Fragment } from "vue";

import { useRouter } from "../composables/useRouter";
import { useRefFromSource } from "../useRefFromSource";

import type { RouterError, State } from "@real-router/core";
import type { VNode, PropType } from "vue";

export const RouterErrorBoundary = defineComponent({
  name: "RouterErrorBoundary",
  props: {
    fallback: {
      type: Function as PropType<
        (error: RouterError | Error, resetError: () => void) => VNode
      >,
      required: true,
    },
    onError: {
      type: Function as PropType<
        (
          error: RouterError | Error,
          toRoute: State | null,
          fromRoute: State | null,
        ) => unknown
      >,
      default: undefined,
    },
  },
  setup(props, { slots }) {
    const router = useRouter();
    const snapshot = useRefFromSource(createDismissableError(router));

    // `onError`'s value goes back to Vue's watch, which reports a returned
    // promise's rejection as it reports the callback's throw (#3116).
    watch(
      () => snapshot.value.version,
      () =>
        snapshot.value.error
          ? adoptThenable(
              props.onError?.(
                snapshot.value.error,
                snapshot.value.toRoute,
                snapshot.value.fromRoute,
              ),
            )
          : undefined,
      { immediate: true },
    );

    return () => {
      const children = slots.default?.() ?? [];
      const errorVNode = snapshot.value.error
        ? props.fallback(snapshot.value.error, snapshot.value.resetError)
        : null;

      return h(Fragment, null, [...children, errorVNode]);
    };
  },
});

export type RouterErrorBoundaryProps = InstanceType<
  typeof RouterErrorBoundary
>["$props"];
