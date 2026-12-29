export { memoryPluginFactory } from "./factory";

export type {
  MemoryPluginOptions,
  MemoryContext,
  MemoryDirection,
} from "./types";

declare module "@real-router/core/types" {
  interface StateContext {
    memory?: import("./types").MemoryContext;
  }
}

declare module "@real-router/core" {
  interface Router {
    back: () => void;
    forward: () => void;
    go: (delta: number) => void;
    /* eslint-disable @typescript-eslint/method-signature-style -- These methods merge with navigation-plugin's Router methods. */
    canGoBack(): boolean;
    canGoForward(): boolean;
    /* eslint-enable @typescript-eslint/method-signature-style */
  }
}
