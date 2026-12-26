import {
  act,
  cleanup as unmountAll,
  render as mount,
  renderHook as mountHook,
} from "@testing-library/preact/pure";

// What `@testing-library/preact` resolves to in the tests: the Vitest configs
// alias it to this file. The library unmounts outside `act`, and Preact 11
// leaves the cleanups of `useEffect` until after the next paint, so what
// follows `unmount()` would run before them, and the cleanup after a test would
// leave them to the next one. Here both unmount inside `act`, which runs them.
// workaround: revisit:2027-06-14

export {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/preact/pure";

const flushed = (unmount: () => unknown) => (): void => {
  void act(() => {
    unmount();
  });
};

export function render(
  ui: Parameters<typeof mount>[0],
  options?: Parameters<typeof mount>[1],
): ReturnType<typeof mount> {
  const view = mount(ui, options);

  return { ...view, unmount: flushed(view.unmount) };
}

export const renderHook: typeof mountHook = (callback, options) => {
  const view = mountHook(callback, options);

  return { ...view, unmount: flushed(view.unmount) };
};

export const cleanup = flushed(unmountAll);

afterEach(cleanup);
