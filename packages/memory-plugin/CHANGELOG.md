# @real-router/memory-plugin

## 0.8.0

### Minor Changes

- [#3522](https://github.com/greydragon888/real-router/pull/3522) [`bf2c528`](https://github.com/greydragon888/real-router/commit/bf2c5282d18af2b2fe5b3122c15f5401563c2a9f) Thanks [@greydragon888](https://github.com/greydragon888)! - Keep one history entry for an index route and its parent ([#3320](https://github.com/greydragon888/real-router/issues/3320))

  The two have one path under the default `trailingSlash`, and `@real-router/core` opens the one from the other now. The navigation overwrites the entry of that path, and `back()` goes to the one before it, whichever of the two is shown.

  **Breaking Change:** with `force: true` or `reload: true`, this navigation added an entry and dropped the ones after it, so `back()` stayed at the path. It overwrites the entry now, with `replace: false` too, and `forward()` still has the ones after it.

### Patch Changes

- Updated dependencies [[`bf2c528`](https://github.com/greydragon888/real-router/commit/bf2c5282d18af2b2fe5b3122c15f5401563c2a9f)]:
  - @real-router/core@0.198.0

## 0.7.1

### Patch Changes

- [#3011](https://github.com/greydragon888/real-router/pull/3011) [`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse a repeat registration with the plugin's own error ([#2974](https://github.com/greydragon888/real-router/issues/2974))

  A registration on a router that already carries the plugin throws an `Error`
  with no `code` before the plugin claims anything:

  ```text
  [memory-plugin] is already registered on this router — a clone already carries the plugins of its base router
  ```

  A clone counts: `cloneRouter`, and `createRequestScope` through it, re-run the
  base router's plugin factories. Core refused the repeat with
  `RouterError(CONTEXT_NAMESPACE_ALREADY_CLAIMED)`, whose message named another
  plugin. A plugin that holds the `memory` namespace still meets that refusal.

- Updated dependencies [[`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232)]:
  - @real-router/core@0.170.1

## 0.7.0

### Minor Changes

- [#2819](https://github.com/greydragon888/real-router/pull/2819) [`4e1da1c`](https://github.com/greydragon888/real-router/commit/4e1da1c3c4354d42d31a7ed786391b9554f9dd2a) Thanks [@greydragon888](https://github.com/greydragon888)! - A `back()`, `forward()` or `go()` that a newer `navigate()` cancels leaves the stack to that navigation's end ([#2802](https://github.com/greydragon888/real-router/issues/2802))

  The stack stopped following a restore once the restore's navigation rejected. A `navigate()` that cancelled a held restore therefore pushed after the restore's target when it committed at once, and after the entry the router shows when it committed after an async guard of its own.

  - The position now stays on the restore's target until the newer navigation ends. Its commit applies to that entry whenever it commits — a push truncates after it, a replace overwrites it; its refusal, or a cancel with nothing newer behind it, leaves the stack on the entry the router shows.
  - A redirect a `TRANSITION_ERROR` or `TRANSITION_CANCEL` listener starts in a microtask after that refusal or cancel — or after the refusal of a `navigate()` that cancels the newer one and that a guard refuses at once — is newer still: its commit lands past the restore's target as well, where it landed past the entry the router shows once it started after the restore's rejection was handled. A redirect from a listener registered after the restore's cancel lands past the entry the router shows.
  - So does a navigation started after a guard cancels the restore quietly — a redirect a `TRANSITION_CANCEL` listener starts in a microtask, or a `navigate()` the caller of `back()` makes right after a guard cancels it at once — when it commits after an async guard of its own; when a guard refuses it at once, so does a redirect a listener of that refusal starts in a microtask. One started a task later lands as before.
  - The newer navigation's own `.catch()` or `await` finds the stack on the entry the router shows also when that navigation is refused, or cancelled with nothing newer behind it, within the call that cancels the restore, where it found the restore's target: a redirect it starts that commits at once lands past that entry, and `canGoForward()` and `back()` there read it. A redirect a listener of that end started that its own guard still holds, another navigation that ends later in the same task, or a listener registered before the plugin that ends that navigation inside its announce, leaves that handler the restore's target.
  - From its cancel until the navigations that run after it end — or, with none, until its rejection — the restore holds one more listener of `TRANSITION_SUCCESS`, `TRANSITION_ERROR` and `TRANSITION_CANCEL`. A router whose `limits.maxListeners` leaves no room for them drops the restore at its rejection, as before.

  **Breaking Change:**

  - While that navigation runs, `canGoBack()`, `canGoForward()` and the next `back()`, `forward()` or `go()` read the restore's target, not the entry the router shows, which they read once the restore's rejection settled.
  - The plugin registers `onTransitionError` and `onTransitionCancel` hooks, so `usePlugin()` throws on a router whose `limits.maxListeners` is reached for `TRANSITION_ERROR` or `TRANSITION_CANCEL`.

  **Migration:** read `canGoBack()`/`canGoForward()` after the newer navigation settles where they must describe the entry the router shows. Under `limits.maxListeners`, leave room for one listener of `TRANSITION_ERROR` and one of `TRANSITION_CANCEL`, and for the three a waiting restore takes.

## 0.6.0

### Minor Changes

- [#2800](https://github.com/greydragon888/real-router/pull/2800) [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c) Thanks [@greydragon888](https://github.com/greydragon888)! - Keep the history stack in step with the router when `back()`, `forward()` or `go()` overlaps another navigation ([#2796](https://github.com/greydragon888/real-router/issues/2796))

  Each restore is recognised by its own navigation, and the stack position follows a restore only while that navigation runs: once a failed restore's rejection settles, the position is the entry the router shows. The same class of defect as [#2796](https://github.com/greydragon888/real-router/issues/2796).

  - Two `back()` calls while an async guard holds the first, the second onto the path the router still shows: the router lands on the second's entry, through a navigation. It stayed on the first's target while `canGoBack()`, `canGoForward()` and `state.context.memory` pointed at the second's.
  - `navigate(..., { replace: true })` while an async guard holds a `back()`: the replace overwrites the entry the `back()` targets, and the entry it left stays ahead. The stack stayed one entry ahead of the router, and `canGoForward()` reported `false`.
  - A second `back()` from a `TRANSITION_START` listener of the first, which the router refuses synchronously (`REENTRANT_NAVIGATION`): the first restore commits with `direction: "back"`. It was published as `"navigate"`.
  - Two `back()` calls while an async guard holds the first, the second refused by a guard: the stack stays on the entry the router shows. It stayed on the first's target, and the next push deleted the entry the user was on.
  - A `back()` refused before its navigation starts — an entry whose route was removed — no longer moves `canGoBack()`/`canGoForward()` until its rejection settles, so a second `back()` before then targets the same entry, not the one before it.

  **Breaking Change:** the position moves when the router announces a restore's navigation, not before the call to it, and a `back()`/`forward()` onto the path the router shows moves the stack synchronously only while no other restore is in flight — with one in flight it starts a navigation, which emits `TRANSITION_START` and `TRANSITION_SUCCESS` and reaches `router.subscribe`.

  **Migration:** nothing to change for code that reads `canGoBack()`/`canGoForward()` after `back()` returns: a restore the router accepts has moved the position by then. A `router.subscribe` listener now also hears a same-path `back()`/`forward()` made while another restore is in flight.

### Patch Changes

- Updated dependencies [[`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c), [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c)]:
  - @real-router/core@0.151.0

## 0.5.0

### Minor Changes

- [#2299](https://github.com/greydragon888/real-router/pull/2299) [`9b088dd`](https://github.com/greydragon888/real-router/commit/9b088dd8571f51da88c0703fef7b1d96bfaefa45) Thanks [@greydragon888](https://github.com/greydragon888)! - Declare `@real-router/core` as a peer, not a dependency ([#2294](https://github.com/greydragon888/real-router/issues/2294))

  Core identifies a router by object identity in a module-level `WeakMap`, so two
  copies in one dependency tree mean two registries and a router built by one is
  refused by the other. As a plain `dependency` the second copy is installable by
  ordinary resolution: a caret range on a `0.x` version pins to the MINOR, and this
  package bumps its minor whenever core does.

  As a peer the installer keeps ONE copy. `@real-router/route-utils`,
  `@real-router/ssr-data-plugin` and `@real-router/rsc-server-plugin` already
  declared it this way; this finishes the migration for the rest.

  Applications that already list `@real-router/core` explicitly are unaffected.
  npm installs peers automatically since v7, and pnpm does when `auto-install-peers`
  is on (its default since v8). **Yarn does not** — a Yarn project must add
  `@real-router/core` to its own dependencies.

### Patch Changes

- Updated dependencies [[`9b088dd`](https://github.com/greydragon888/real-router/commit/9b088dd8571f51da88c0703fef7b1d96bfaefa45)]:
  - @real-router/core@0.135.0

## 0.4.87

### Patch Changes

- Updated dependencies [[`f9d41fc`](https://github.com/greydragon888/real-router/commit/f9d41fc60760436f6a1fd5d98744e368f6a78142)]:
  - @real-router/core@0.134.0

## 0.4.86

### Patch Changes

- Updated dependencies [[`907fa45`](https://github.com/greydragon888/real-router/commit/907fa45276873c40e802ba4d5f0f66d4ba1142e0)]:
  - @real-router/core@0.133.0

## 0.4.85

### Patch Changes

- Updated dependencies [[`64fef0e`](https://github.com/greydragon888/real-router/commit/64fef0ef6156dc38cb7bef68edbd0530474bef26)]:
  - @real-router/core@0.132.0

## 0.4.84

### Patch Changes

- Updated dependencies [[`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec)]:
  - @real-router/core@0.131.0

## 0.4.83

### Patch Changes

- Updated dependencies [[`be181b8`](https://github.com/greydragon888/real-router/commit/be181b876a28627aaac4d14f2ba3b4332f1623c8)]:
  - @real-router/core@0.130.0

## 0.4.82

### Patch Changes

- Updated dependencies [[`8266141`](https://github.com/greydragon888/real-router/commit/8266141e61597bf4cd83ba7d6c38a0f11db31c1c)]:
  - @real-router/core@0.129.0

## 0.4.81

### Patch Changes

- Updated dependencies [[`5ea7504`](https://github.com/greydragon888/real-router/commit/5ea75040d87450269f7990dd1f5bcfcff26b59ff)]:
  - @real-router/core@0.128.0

## 0.4.80

### Patch Changes

- Updated dependencies [[`2cf4754`](https://github.com/greydragon888/real-router/commit/2cf4754458284abf5b89be09f88ecf55b5c31ae9)]:
  - @real-router/core@0.127.0

## 0.4.79

### Patch Changes

- Updated dependencies [[`48ac003`](https://github.com/greydragon888/real-router/commit/48ac0035f14e7ba8ddf073b96d6df9c2acfe90fd)]:
  - @real-router/core@0.126.0

## 0.4.78

### Patch Changes

- Updated dependencies [[`b34ff6c`](https://github.com/greydragon888/real-router/commit/b34ff6cb71fea684105f69839c653e369a0aa6a0)]:
  - @real-router/core@0.125.0

## 0.4.77

### Patch Changes

- Updated dependencies [[`a859a82`](https://github.com/greydragon888/real-router/commit/a859a82b900124f6ade96e32056a7b9f5828b848)]:
  - @real-router/core@0.124.0

## 0.4.76

### Patch Changes

- Updated dependencies [[`0fd94e5`](https://github.com/greydragon888/real-router/commit/0fd94e56611b763280b277063171f57c93b4fc73)]:
  - @real-router/core@0.123.0

## 0.4.75

### Patch Changes

- Updated dependencies [[`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2), [`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2)]:
  - @real-router/core@0.122.0

## 0.4.74

### Patch Changes

- Updated dependencies [[`1cff33c`](https://github.com/greydragon888/real-router/commit/1cff33cee5656c264a02ded60a895909d837166f)]:
  - @real-router/core@0.121.0

## 0.4.73

### Patch Changes

- [#2076](https://github.com/greydragon888/real-router/pull/2076) [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2) Thanks [@greydragon888](https://github.com/greydragon888)! - The plugin's frozen surface reads a captured `Object.freeze` ([#2073](https://github.com/greydragon888/real-router/issues/2073))

  A value this package freezes at RUNTIME was frozen through the live
  `Object.freeze`, so an application that re-pointed the intrinsic after boot got
  back an object that is not frozen at all. It now reads a module-load capture.

  ⚠ Capture narrows the window from "any time after boot" to "before this module
  loads"; a shim evaluated ahead of the router still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)). It is robustness
  against polyfills, instrumentation, extensions and test doubles, not a security
  boundary. Module-scope constants are out of scope by the same argument — they are
  frozen before any application code can run.

- Updated dependencies [[`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2)]:
  - @real-router/core@0.120.1

## 0.4.72

### Patch Changes

- Updated dependencies [[`b35222d`](https://github.com/greydragon888/real-router/commit/b35222d062fad5b17c1939f64c685ac7ace27931)]:
  - @real-router/core@0.120.0

## 0.4.71

### Patch Changes

- [#2068](https://github.com/greydragon888/real-router/pull/2068) [`11db2e0`](https://github.com/greydragon888/real-router/commit/11db2e0999cb3e556729d24cb35821a59bca4740) Thanks [@greydragon888](https://github.com/greydragon888)! - `back()` / `forward()` / `go(n)` no longer erase a page when the restore is refused synchronously ([#1803](https://github.com/greydragon888/real-router/issues/1803))

  `#go` writes `#index` optimistically and unwound it only from a rejection
  handler. The facade refuses a nested navigation **synchronously** ([#1610](https://github.com/greydragon888/real-router/issues/1610)) —
  which is what `back()` called from a `router.subscribe` listener meets — and a
  synchronous throw never reaches `.catch`, so the index stayed one slot behind.
  `#index` is the truncation point for the next push, so the next ordinary
  `navigate()` cut history there and deleted the entry the user was standing on:
  `canGoForward()` reported a forward entry on the newest one, and `back()` could
  never reach the deleted page again. With `go(-2)` two entries went and the
  back-walk stalled.

  Both doors now unwind through one helper, keeping the `#goGeneration` and
  "revert only if the index is still ours" identity checks ([#505](https://github.com/greydragon888/real-router/issues/505), [#1234](https://github.com/greydragon888/real-router/issues/1234)).

- Updated dependencies [[`11db2e0`](https://github.com/greydragon888/real-router/commit/11db2e0999cb3e556729d24cb35821a59bca4740)]:
  - @real-router/core@0.119.1

## 0.4.70

### Patch Changes

- Updated dependencies [[`9553b9f`](https://github.com/greydragon888/real-router/commit/9553b9f879e4a7d6535b2243bc8e9fbbbc41a9b1)]:
  - @real-router/core@0.119.0

## 0.4.69

> ⚠ **Never published** — there is no `0.4.69` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.4.70**.

### Patch Changes

- Updated dependencies [[`c6aff93`](https://github.com/greydragon888/real-router/commit/c6aff93137d7833df2adec104790187ff2d19399)]:
  - @real-router/core@0.118.0

## 0.4.68

### Patch Changes

- Updated dependencies [[`505ec29`](https://github.com/greydragon888/real-router/commit/505ec29c62b5bb80492378e3d12cd89556a6226f)]:
  - @real-router/core@0.117.0

## 0.4.67

### Patch Changes

- Updated dependencies [[`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e)]:
  - @real-router/core@0.116.0

## 0.4.66

### Patch Changes

- Updated dependencies [[`9134481`](https://github.com/greydragon888/real-router/commit/913448155c181b6f712a9e9d0da4b949d80703a4)]:
  - @real-router/core@0.115.0

## 0.4.65

### Patch Changes

- Updated dependencies [[`fda4b60`](https://github.com/greydragon888/real-router/commit/fda4b60c0fe87b03d45d9058af150ae55d250a4c)]:
  - @real-router/core@0.114.0

## 0.4.64

### Patch Changes

- Updated dependencies [[`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493)]:
  - @real-router/core@0.113.0

## 0.4.63

### Patch Changes

- Updated dependencies [[`96d0400`](https://github.com/greydragon888/real-router/commit/96d0400d823c3aed9d9afc0044ebee663b8669bb)]:
  - @real-router/core@0.112.0

## 0.4.62

### Patch Changes

- Updated dependencies [[`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6)]:
  - @real-router/core@0.111.0

## 0.4.61

### Patch Changes

- Updated dependencies [[`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc)]:
  - @real-router/core@0.110.0

## 0.4.60

### Patch Changes

- Updated dependencies [[`1ff2fc2`](https://github.com/greydragon888/real-router/commit/1ff2fc24ec85219c894e3886a85808180211ce49)]:
  - @real-router/core@0.109.0

## 0.4.59

### Patch Changes

- Updated dependencies [[`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7)]:
  - @real-router/core@0.108.0

## 0.4.58

### Patch Changes

- Updated dependencies [[`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60), [`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60)]:
  - @real-router/core@0.107.0

## 0.4.57

> ⚠ **Never published** — there is no `0.4.57` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.4.58**.

### Patch Changes

- Updated dependencies [[`7136e7f`](https://github.com/greydragon888/real-router/commit/7136e7f999560f8a617a7d6c2d1aa6c49c3f89fc)]:
  - @real-router/core@0.106.0

## 0.4.56

### Patch Changes

- Updated dependencies [[`5e7d2d8`](https://github.com/greydragon888/real-router/commit/5e7d2d8e4f2042af8d51797cac9b230437bae39e)]:
  - @real-router/core@0.105.0

## 0.4.55

### Patch Changes

- Updated dependencies [[`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4), [`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4)]:
  - @real-router/core@0.104.0

## 0.4.54

### Patch Changes

- Updated dependencies [[`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6), [`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6)]:
  - @real-router/core@0.103.0

## 0.4.53

### Patch Changes

- Updated dependencies [[`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038), [`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038)]:
  - @real-router/core@0.102.0

## 0.4.52

### Patch Changes

- Updated dependencies [[`7f24406`](https://github.com/greydragon888/real-router/commit/7f24406ac163810e616bf6fa0960478af2fea10b)]:
  - @real-router/core@0.101.0

## 0.4.51

### Patch Changes

- Updated dependencies [[`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855)]:
  - @real-router/core@0.100.0

## 0.4.50

### Patch Changes

- Updated dependencies [[`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966)]:
  - @real-router/core@0.99.0

## 0.4.49

### Patch Changes

- Updated dependencies [[`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2)]:
  - @real-router/core@0.98.0

## 0.4.48

### Patch Changes

- Updated dependencies [[`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759), [`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759)]:
  - @real-router/core@0.97.0

## 0.4.47

### Patch Changes

- Updated dependencies [[`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c)]:
  - @real-router/core@0.96.0

## 0.4.46

### Patch Changes

- Updated dependencies [[`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93)]:
  - @real-router/core@0.95.0

## 0.4.45

### Patch Changes

- Updated dependencies [[`38d4059`](https://github.com/greydragon888/real-router/commit/38d40595953c5bb09e4158f28ca3e821ed93e3f8)]:
  - @real-router/core@0.94.0

## 0.4.44

### Patch Changes

- Updated dependencies [[`52c8108`](https://github.com/greydragon888/real-router/commit/52c81087cb09adcca8951ca6d06e2aa18336b1c2)]:
  - @real-router/core@0.93.0

## 0.4.43

### Patch Changes

- Updated dependencies [[`11f22b1`](https://github.com/greydragon888/real-router/commit/11f22b1d161b8d3c1bc8a676f0e01cbdeb2febc7)]:
  - @real-router/core@0.92.0

## 0.4.42

### Patch Changes

- Updated dependencies [[`69beff3`](https://github.com/greydragon888/real-router/commit/69beff3f6b2c0f4348a71366be113ea2a05c5936)]:
  - @real-router/core@0.91.0

## 0.4.41

### Patch Changes

- Updated dependencies [[`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a)]:
  - @real-router/core@0.90.0

## 0.4.40

### Patch Changes

- Updated dependencies [[`76a4dfb`](https://github.com/greydragon888/real-router/commit/76a4dfb4337bfc46a24ac0aac45819484d171992)]:
  - @real-router/core@0.89.0

## 0.4.39

### Patch Changes

- Updated dependencies [[`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161)]:
  - @real-router/core@0.88.0

## 0.4.38

### Patch Changes

- Updated dependencies [[`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084)]:
  - @real-router/core@0.87.0

## 0.4.37

### Patch Changes

- Updated dependencies [[`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a)]:
  - @real-router/core@0.86.0

## 0.4.36

### Patch Changes

- Updated dependencies [[`9df8c95`](https://github.com/greydragon888/real-router/commit/9df8c95d243a56c548be367390513400585e2e6b)]:
  - @real-router/core@0.85.0

## 0.4.35

### Patch Changes

- Updated dependencies [[`f8ae8a6`](https://github.com/greydragon888/real-router/commit/f8ae8a6b34e587180dcdcfb0a21c5387309325f5)]:
  - @real-router/core@0.84.0

## 0.4.34

### Patch Changes

- Updated dependencies [[`585f435`](https://github.com/greydragon888/real-router/commit/585f4358d1beec9dccae8688d3878f5d589fad89)]:
  - @real-router/core@0.83.0

## 0.4.33

### Patch Changes

- Updated dependencies [[`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507)]:
  - @real-router/core@0.82.0

## 0.4.32

### Patch Changes

- Updated dependencies [[`4ded052`](https://github.com/greydragon888/real-router/commit/4ded052cea81388ea1085653a26631a83da119ca)]:
  - @real-router/core@0.81.0

## 0.4.31

### Patch Changes

- Updated dependencies [[`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427)]:
  - @real-router/core@0.80.0

## 0.4.30

### Patch Changes

- Updated dependencies [[`9b7e541`](https://github.com/greydragon888/real-router/commit/9b7e541f12a2a65148a777eb57ed0212821ab1e0)]:
  - @real-router/core@0.79.0

## 0.4.29

### Patch Changes

- [#1521](https://github.com/greydragon888/real-router/pull/1521) [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122) Thanks [@greydragon888](https://github.com/greydragon888)! - Source types from `@real-router/core` (was the now-folded `@real-router/types`) ([#1520](https://github.com/greydragon888/real-router/issues/1520))

  Type imports move `@real-router/types` → `@real-router/core`, and the `StateContext`
  module augmentation retargets `declare module "@real-router/types"` → `"@real-router/core/types"`
  (wave-2 fold). Internal repackaging — no public API or runtime-behaviour change.

- Updated dependencies [[`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122)]:
  - @real-router/core@0.78.0

## 0.4.28

### Patch Changes

- Updated dependencies [[`9d1b1b7`](https://github.com/greydragon888/real-router/commit/9d1b1b77a85442cdb46a5ec9dea798a09f6c8243)]:
  - @real-router/core@0.77.0

## 0.4.27

### Patch Changes

- Updated dependencies [[`943fa4e`](https://github.com/greydragon888/real-router/commit/943fa4efc26a68ad7b5d75d6a4a91ac485cdd10d)]:
  - @real-router/core@0.76.0

## 0.4.26

### Patch Changes

- Updated dependencies [[`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc), [`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc)]:
  - @real-router/core@0.75.0

## 0.4.25

### Patch Changes

- [#1372](https://github.com/greydragon888/real-router/pull/1372) [`2370788`](https://github.com/greydragon888/real-router/commit/237078894a4d9bbdaca383ed5b8e0abe4cce4de8) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix stack corruption when an async `canActivate` on the back()/go() target races a concurrent `navigate()` ([#1234](https://github.com/greydragon888/real-router/issues/1234))

  [#807](https://github.com/greydragon888/real-router/issues/807) fixed the sync `back(); navigate()` race by consuming `#navigatingFromHistory` on the restore commit, but that consumption is by **timing** ("the first commit after the flag was set"), not **identity**. When the back()/go() target has an async `canActivate` guard, the restore `navigateToState` is in flight and a concurrent `navigate()` cancels it and commits first — its `onTransitionSuccess` steals the flag and records the forward navigate as a phantom history-restore (no push, `direction: "back"`, stale `historyIndex`), while the cancelled restore's `.catch` reverts `#index` past the array, corrupting the stack three ways.

  The restore navigation is now tagged `source: MEMORY_RESTORE` — the same `source` convention the browser/hash URL plugins already use — and the flag is consumed only when the committing navigation carries that tag, attributing it by identity rather than timing. The cancelled `#go`'s `.catch` likewise reverts `#index` only when it is still the optimistic target (a concurrent push has otherwise already re-based it), keeping the stack in bounds for deep `go(-N)` races too. Companion stress `[#1235](https://github.com/greydragon888/real-router/issues/1235)` (async-guard interleave) now locks the invariant.

## 0.4.24

### Patch Changes

- Updated dependencies [[`2e5bb3d`](https://github.com/greydragon888/real-router/commit/2e5bb3d6e26524745fd1539b56b64ed708a23910)]:
  - @real-router/core@0.74.0

## 0.4.23

### Patch Changes

- Updated dependencies [[`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab), [`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab)]:
  - @real-router/core@0.73.0

## 0.4.22

### Patch Changes

- Updated dependencies [[`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33)]:
  - @real-router/core@0.72.0

## 0.4.21

### Patch Changes

- Updated dependencies [[`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2), [`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2)]:
  - @real-router/core@0.71.0

## 0.4.20

### Patch Changes

- Updated dependencies [[`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da), [`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da)]:
  - @real-router/core@0.70.0

## 0.4.19

### Patch Changes

- Updated dependencies [[`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3), [`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3)]:
  - @real-router/core@0.69.0
  - @real-router/types@0.39.0

## 0.4.18

### Patch Changes

- Updated dependencies [[`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730)]:
  - @real-router/core@0.68.0

## 0.4.17

### Patch Changes

- Updated dependencies [[`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3)]:
  - @real-router/core@0.67.0

## 0.4.16

### Patch Changes

- Updated dependencies [[`e07838f`](https://github.com/greydragon888/real-router/commit/e07838f7ad20e5bb3352735bb11f260f686d7c22)]:
  - @real-router/core@0.66.0

## 0.4.15

### Patch Changes

- Updated dependencies [[`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47)]:
  - @real-router/core@0.65.0

## 0.4.14

### Patch Changes

- Updated dependencies [[`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8), [`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8)]:
  - @real-router/core@0.64.0

## 0.4.13

### Patch Changes

- Updated dependencies [[`25d6fd8`](https://github.com/greydragon888/real-router/commit/25d6fd856c68d8d75cecd14815972415480a7677)]:
  - @real-router/core@0.63.0

## 0.4.12

### Patch Changes

- Updated dependencies [[`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5)]:
  - @real-router/core@0.62.0
  - @real-router/types@0.38.0

## 0.4.11

### Patch Changes

- Updated dependencies [[`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4)]:
  - @real-router/core@0.61.0
  - @real-router/types@0.37.0

## 0.4.10

### Patch Changes

- Updated dependencies [[`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6)]:
  - @real-router/core@0.60.0

## 0.4.9

### Patch Changes

- [#869](https://github.com/greydragon888/real-router/pull/869) [`ba87793`](https://github.com/greydragon888/real-router/commit/ba8779348b56a83fc3e5a4dd071f8fe515d5c01a) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix a synchronous `navigate()` fired in the same tick as `back()` / `forward()` / `go()` corrupting the in-memory history stack ([#807](https://github.com/greydragon888/real-router/issues/807))

  `back()` / `forward()` / `go()` set an internal `navigatingFromHistory` flag and reset it only in a `.then` microtask, but core commits the history-restore navigation **synchronously**. A `navigate()` issued in the same tick therefore observed the stale flag and was swallowed as a phantom history-restore: the new route was never pushed, `state.context.memory` kept the back/forward `direction` and the old `historyIndex`, and a phantom forward leg survived (`canGoForward()` stayed `true`, `forward()` jumped to a route that no longer matched the router state).

  The flag is now consumed when the restore commit is observed (`onTransitionSuccess`), not in the later microtask, so a same-tick `navigate()` is recorded as a normal push. The fire-and-forget contract and `back()`/`forward()`/`go()` semantics are unchanged; the generation guard still reverts the optimistic index on a guard-blocked or superseded history navigation.

## 0.4.8

### Patch Changes

- Updated dependencies [[`e3caf73`](https://github.com/greydragon888/real-router/commit/e3caf7398daf17a85fc652fd4209aa6c5acd6cc1)]:
  - @real-router/core@0.59.0

## 0.4.7

### Patch Changes

- Updated dependencies [[`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b)]:
  - @real-router/core@0.58.0

## 0.4.6

### Patch Changes

- Updated dependencies [[`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16)]:
  - @real-router/core@0.57.0

## 0.4.5

### Patch Changes

- Updated dependencies [[`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae)]:
  - @real-router/core@0.56.0
  - @real-router/types@0.36.0

## 0.4.4

### Patch Changes

- Updated dependencies [[`268dc3e`](https://github.com/greydragon888/real-router/commit/268dc3e7cb29e41f5f524f5644ad64be23eadde4)]:
  - @real-router/core@0.55.0

## 0.4.3

### Patch Changes

- Updated dependencies [[`5313156`](https://github.com/greydragon888/real-router/commit/531315635e0635f1fe98975e74d3bb0d1e14421f)]:
  - @real-router/core@0.54.0

## 0.4.2

### Patch Changes

- Updated dependencies [[`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c)]:
  - @real-router/core@0.53.0

## 0.4.1

### Patch Changes

- Updated dependencies [[`99a8c3f`](https://github.com/greydragon888/real-router/commit/99a8c3f4722c16d78d322eccb775fb29cc0fd783)]:
  - @real-router/core@0.52.0

## 0.4.0

### Minor Changes

- [#564](https://github.com/greydragon888/real-router/pull/564) [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a) Thanks [@greydragon888](https://github.com/greydragon888)! - memory-plugin: snapshot semantics for back/forward via api.navigateToState ([#561](https://github.com/greydragon888/real-router/issues/561))

  `#go(delta)` (used by `router.back()` / `router.forward()` / `router.go()`)
  now commits the stored State snapshot via
  `getPluginApi(router).navigateToState(stored, { replace: true })` instead of
  re-resolving via `router.navigate(entry.name, entry.params)`. This closes
  the consistency gap with browser-plugin / hash-plugin / navigation-plugin —
  all four URL-driven plugins now use the same primitive ([#525](https://github.com/greydragon888/real-router/issues/525)).

  **Storage:** `#entries` now holds full `State` objects instead of the
  internal `HistoryEntry { name, params, path }` shape. Memory cost is
  roughly +80 bytes per entry; on the default `maxHistoryLength: 1000`
  budget that is ~80 KB worst case for a saturated buffer. `HistoryEntry`
  was never exported publicly, so no API breakage.

  **Behavior change** (the reason this is `minor`, not `patch`):

  For consumers with non-idempotent dynamic interceptors or routes mutated
  between record and replay, back/forward now commits the snapshot stored
  at original navigation time, not a re-resolved State. Concrete cases:
  - Dynamic `forwardFn` reading mutable state: stored target wins on back.
    Re-evaluation of current world state belongs in `canActivate` guards,
    which still run on every replay.
  - `routes.update()` / `routes.replace()` between record and replay: the
    stored entry is immune to post-recording mutations. If the route was
    removed, `navigateToState` rejects with `ROUTE_NOT_FOUND` and `#go`'s
    reject handler reverts `#index`.
  - `defaultParams` callbacks reading mutable state: stored params win.
  - `buildPath` interceptors do NOT re-fire on back/forward (matches the
    contract URL plugins already follow post-[#525](https://github.com/greydragon888/real-router/issues/525)).

  **Migration:** consumers who relied on re-resolve semantics — likely
  empty set — can opt back into re-resolve explicitly:

  ```ts
  const current = router.getState();
  await router.navigate(current.name, current.params, { force: true });
  ```

  Inherited from [#525](https://github.com/greydragon888/real-router/issues/525): 5–20% perf reduction per `back()` / `forward()`
  (skipped `forwardState` + `buildPath` round-trip in `buildNavigateState`).

  Same-path short-circuit (`entry.path === currentState?.path → skip
commit, only update direction + historyIndex`, [#508](https://github.com/greydragon888/real-router/issues/508)) is unchanged.

### Patch Changes

- Updated dependencies [[`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a)]:
  - @real-router/core@0.51.0
  - @real-router/types@0.35.0

## 0.3.5

### Patch Changes

- [#516](https://github.com/greydragon888/real-router/pull/516) [`ab189d3`](https://github.com/greydragon888/real-router/commit/ab189d3a1616b7c5d3a638d7a2f1d1f7f98e0dd8) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix lifecycle race between `stop()`/`teardown()` and in-flight `#go()` ([#505](https://github.com/greydragon888/real-router/issues/505))

  Before this fix, calling `router.stop()` or `unsubscribe()` while a
  `back()` / `forward()` / `go(delta)` navigation was still in flight
  could leave plugin state desynchronised.

  **Root cause.** `#go(delta)` updates `#index` optimistically (synchronously)
  and reverts it in the reject-handler of the navigation promise. The
  revert is guarded by the `#goGeneration` counter, so a second `#go` that
  bumps the generation protects its own optimistic update from a stale
  settler. But `onStop` and `teardown` did **not** bump the counter, so a
  settler whose generation was captured before the lifecycle change still
  observed a match and wrote into already-cleared state:

  ```
  router.back();    // #go: #index = 1 (optimistic), navigate("a") in flight
  router.stop();    // #clear(): #entries = [], #index = -1

  // navigate() rejects after stop
  // reject-handler sees #goGeneration === generation → runs revert
  // → this.#index = previousIndex (= 2)
  // Result: #index = 2, #entries.length = 0 — desynced
  ```

  A separate flow-on bug: `#clear()` did not reset `#navigatingFromHistory`
  or `#pendingDirection`, so the flag remained `true` after a stop/start
  cycle and the next `onTransitionSuccess` took the history-restore branch,
  silently skipping the `push` of a new entry.

  **Fix.** Two coordinated changes in `src/plugin.ts`:
  1. **`onStop` and `teardown` bump `#goGeneration`** — in-flight settlers
     see a mismatch and skip both the revert and the `#navigatingFromHistory
= false` reset. Mirrors the existing generation-guard pattern used
     between consecutive `#go` calls.
  2. **`#clear()` resets transient `#go` state** — `#navigatingFromHistory =
false` and `#pendingDirection = "navigate"` so the next lifecycle
     starts clean regardless of whether a settler ran.

  Together these cover both `stop()`/`start()` cycles (HMR, test harnesses)
  and `unsubscribe()` called mid-navigation. Variant (2) from the issue
  (dispose-check in settlers) is **not** needed — generation bump covers
  both lifecycle paths, where variant (2) would only catch `teardown`.

  **Regression tests.** Three new functional tests in
  `tests/functional/plugin.test.ts` under
  `describe("lifecycle race with in-flight #go ([#505](https://github.com/greydragon888/real-router/issues/505))")`:
  - `stop() mid-flight leaves history empty and next navigation records
entry` — exercises both invariants: post-stop geometry is zeroed, and
    the re-start + navigate sequence actually pushes. Fails without either
    half of the fix.
  - `unsubscribe() mid-flight does not desync #index against cleared
entries` — same race for the `teardown` path.
  - `stop() → start() cycle leaves #navigatingFromHistory false even with
no in-flight #go` — sanity check that `#clear()`'s new resets do not
    regress the normal lifecycle.

  Existing stress S3 (`teardown-mid-nav.stress.ts`) continues to pass.

  No public API changes.

## 0.3.4

### Patch Changes

- [#511](https://github.com/greydragon888/real-router/pull/511) [`12f81b4`](https://github.com/greydragon888/real-router/commit/12f81b4daeaef26e443d3ab9ad5b2cf491583d15) Thanks [@greydragon888](https://github.com/greydragon888)! - Hot-path and code-quality cleanup from audit ([#510](https://github.com/greydragon888/real-router/issues/510), [#511](https://github.com/greydragon888/real-router/issues/511))

  Audit follow-up — items from `packages/memory-plugin/.claude/review-2026-04-22.md`:
  - **`MemoryContext` per-call freeze removed (#8c.1):** `#writeMemoryContext` no
    longer wraps the `{ direction, historyIndex }` literal in `Object.freeze()`
    on every successful transition. The freeze was a half-measure — `state.context`
    itself is intentionally **not** frozen by core (`packages/core/src/helpers.ts`),
    so a consumer can already overwrite `state.context.memory = {...}` regardless.
    Immutability is now expressed at the type level: both fields of
    `MemoryContext` are marked `readonly`. Eliminates one freeze (~18ns) per
    successful navigation on the hot path.
  - **`#go(delta)` promise chain flattened (#8c.2):** `.catch().finally()` was
    replaced with `.then(onResolve, onReject)`. The reject handler now performs
    both the `#index` revert and the `#navigatingFromHistory` flag reset, so the
    observable behaviour is unchanged. Saves one promise + one microtask per
    `back()` / `forward()` / `go(delta)` invocation.
  - **Redundant `Number.isFinite` check dropped ([#9](https://github.com/greydragon888/real-router/issues/9).3):** the guard at the top of
    `#go(delta)` simplified from
    `delta === 0 || !Number.isFinite(delta) || !Number.isInteger(delta)` to
    `!Number.isInteger(delta) || delta === 0`. `Number.isInteger` already returns
    `false` for `NaN`, `±Infinity`, fractional values, and non-numbers, so the
    finite-check was redundant. Existing functional tests for `go(NaN)`,
    `go(Infinity)`, `go(-Infinity)`, `go(0.5)`, `go(-1.7)` continue to pass.

  No public API changes. The frozen-context test
  (`tests/functional/plugin.test.ts` — "context.memory is frozen") was updated
  to assert the structural shape via `toStrictEqual` instead of
  `Object.isFrozen`. If your code branches on `Object.isFrozen(state.context.memory)`,
  update it to rely on the `readonly` typing instead.

- [#511](https://github.com/greydragon888/real-router/pull/511) [`12f81b4`](https://github.com/greydragon888/real-router/commit/12f81b4daeaef26e443d3ab9ad5b2cf491583d15) Thanks [@greydragon888](https://github.com/greydragon888)! - Test-suite hardening and new invariants from audit ([#511](https://github.com/greydragon888/real-router/issues/511))

  Audit follow-up — items from `packages/memory-plugin/.claude/review-2026-04-22.md`
  (categories 1, 3, 4, 5, 7, 10-13). No runtime behaviour changes — this is
  exclusively documentation and test coverage work.

  **New property-based invariants (`tests/property/`, [#3](https://github.com/greydragon888/real-router/issues/3)/[#6](https://github.com/greydragon888/real-router/issues/6).3):**
  - `direction === 'navigate'` is written for every successful push (including
    the first one from `router.start()`).
  - `maxHistoryLength=1` idempotency: at cap=1, `canGoBack()`/`canGoForward()`
    are always `false` and `historyIndex === 0` regardless of the action sequence.
  - `N × back()` followed by `N × forward()` (for distinct-path pushes without
    guards) returns to the same `path`.
  - Bi-implication `canGoBack() ⇔ state.context.memory.historyIndex > 0` is
    declared but currently `describe.skip`'d with a TODO referencing [#508](https://github.com/greydragon888/real-router/issues/508) — the
    short-circuit branch leaves `context.memory` stale, so the property does not
    hold until [#508](https://github.com/greydragon888/real-router/issues/508) is fixed.

  `INVARIANTS.md` updated with invariants 12-14 and a new "State Context" section.

  **New stress scenarios (`tests/stress/`, [#4](https://github.com/greydragon888/real-router/issues/4)):**
  - `back-then-navigate-race.stress.ts` (S11) — `back()` in flight + immediate
    `navigate()`: verifies the `#navigatingFromHistory` flag does not leak to
    `true` and subsequent pushes still land.
  - `navigate-replace-overlap.stress.ts` (S12) — two concurrent navigations
    (one with an async guard, one with `{ replace: true }`): verifies the
    second supersedes the first and history stays consistent.
  - `memory-leak.stress.ts` (S13) — 1000 `start → navigate × 5 → stop →
unsubscribe` cycles keep heap growth under 25× the baseline; a single
    long-lived router with 10 000 navigations respects `maxHistoryLength=100`
    exactly (final `historyIndex === 99`, 99 back-steps reachable).
  - `maxhistory-1-cap.stress.ts` (S14) — 1000 successful pushes at cap=1 keep
    index at 0; `back()`/`forward()`/`go(±N)` are always no-ops; alternating
    push + replace never grows the stack past 1 entry.

  **Tautological assertions removed ([#5](https://github.com/greydragon888/real-router/issues/5)):**
  - `expect(typeof router.canGoBack()).toBe("boolean")` and variants in
    `concurrent-back-forward.stress.ts`, `generation-guard-async.stress.ts`,
    `stale-entries.stress.ts` replaced with concrete index-range assertions
    via `state.context.memory.historyIndex`.
  - `expect(activations).toBeGreaterThan(0)` in S9.1 tightened to also assert
    an upper bound (`≤ 10`).

  **Property-test generator tuning ([#11](https://github.com/greydragon888/real-router/issues/11), [#12](https://github.com/greydragon888/real-router/issues/12)):**
  - `NUM_RUNS` now scales with CI: `standard` and `async` bump from 100 to 300
    under `process.env.CI`, `lifecycle` from 50 to 100. Local runs unchanged.
  - `arbRouteWithParams` for the `user` route narrowed from `id: 1-100` to
    `id: 1-3` so the shrinker can explore same-id collisions.
  - New `arbActionSequenceLong` (30-100 actions) exported for marathon scenarios.

  **Documentation ([#7](https://github.com/greydragon888/real-router/issues/7), [#10](https://github.com/greydragon888/real-router/issues/10), [#13](https://github.com/greydragon888/real-router/issues/13)):**
  - The functional test "should update index without navigating when back()
    targets same state" was split into two: (a) short-circuit behavior with
    explicit `vi.spyOn(router, "navigate")` + assertion that `navigate` is
    not called, and (b) a separate test for the different-path back() case.
    The short-circuit test includes a TODO comment referencing [#508](https://github.com/greydragon888/real-router/issues/508) to track
    the stale `context.memory` bug.
  - `CLAUDE.md` gotchas about `go(0)`, `go(NaN)`, `go(±Infinity)`, `go(0.5)`
    merged into a single block. The `.catch()`/`.finally()` gotcha reworded to
    match the new `.then(onResolve, onReject)` wiring. A new gotcha documents
    the short-circuit branch and its stale-context limitation ([#508](https://github.com/greydragon888/real-router/issues/508)).
  - Wiki (`memory-plugin.md`) gets a matching "Short-circuit" section.

- [#511](https://github.com/greydragon888/real-router/pull/511) [`12f81b4`](https://github.com/greydragon888/real-router/commit/12f81b4daeaef26e443d3ab9ad5b2cf491583d15) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix stale `state.context.memory` after short-circuit `back()`/`forward()` ([#508](https://github.com/greydragon888/real-router/issues/508))

  When `back(-1)` or `forward(+1)` lands on a history entry whose `path` equals the current router state path (e.g. history `[home, home]` after a `replace`), `#go(delta)` previously updated `#index` synchronously but left `state.context.memory` unchanged — so `direction` and `historyIndex` reflected the last full transition, not the short-circuit move. UI code relying on `direction` for animation saw stale data, and the bi-implication `canGoBack() ⇔ state.context.memory.historyIndex > 0` broke on those entries.

  The short-circuit branch now rewrites `state.context.memory` in place with the new `historyIndex` and `direction` (`"back"` or `"forward"`). The state object identity is preserved (no full transition), but subscribers observe the correct direction signal. The previously skipped property-based test for the `canGoBack ⇔ historyIndex > 0` bi-implication has been re-enabled.

## 0.3.3

### Patch Changes

- [#491](https://github.com/greydragon888/real-router/pull/491) [`d4678ca`](https://github.com/greydragon888/real-router/commit/d4678ca1855faed40eb110dbbd45eecaba791710) Thanks [@greydragon888](https://github.com/greydragon888)! - Document `MemoryPluginOptions.maxHistoryLength` ([#490](https://github.com/greydragon888/real-router/issues/490))

  Added inline JSDoc for `maxHistoryLength` covering the `0 = unlimited`
  sentinel, the rejected values (negatives, `NaN`, `±Infinity`, fractions),
  and the default (`1000`). The behavior was previously documented only
  in the package's CLAUDE.md.

- Updated dependencies [[`d4678ca`](https://github.com/greydragon888/real-router/commit/d4678ca1855faed40eb110dbbd45eecaba791710), [`d4678ca`](https://github.com/greydragon888/real-router/commit/d4678ca1855faed40eb110dbbd45eecaba791710)]:
  - @real-router/types@0.34.1

## 0.3.2

### Patch Changes

- Updated dependencies [[`8e4551f`](https://github.com/greydragon888/real-router/commit/8e4551f36af69732c0889f92a08e593a723b76c6)]:
  - @real-router/core@0.50.0

## 0.3.1

### Patch Changes

- Updated dependencies [[`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23), [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23)]:
  - @real-router/core@0.49.0

## 0.3.0

### Minor Changes

- [#472](https://github.com/greydragon888/real-router/pull/472) [`a550f40`](https://github.com/greydragon888/real-router/commit/a550f4011ce499a1a56706a89e588652747cd944) Thanks [@greydragon888](https://github.com/greydragon888)! - Harden input validation and teardown ([#470](https://github.com/greydragon888/real-router/issues/470))

  **Input validation**
  - `memoryPluginFactory({ maxHistoryLength: NaN })`, `Infinity`, or `0.5` now throw at factory time. Previously these slipped through the `typeof === "number"` check and caused subtle history corruption at runtime.
  - `router.go(delta)` now silently returns when `delta` is `NaN`, `Infinity`, or a non-integer (in addition to the existing `delta === 0` short-circuit). Previously non-finite deltas propagated into the history index and produced stuck or out-of-range state.

  **Teardown**
  - `teardown()` is now idempotent via a `#disposed` flag. Double-dispose scenarios (e.g., `router.dispose()` after user-level `unsubscribe()`, or vice versa) no longer double-release the context namespace claim.

  **Internal**
  - Extracted `#writeMemoryContext(toState, direction)` helper — dedupes the two `claim.write(...)` sites in `onTransitionSuccess`.
  - `this.#entries.splice(this.#index + 1)` replaced with `this.#entries.length = this.#index + 1` for cheaper truncation on every forward navigation that invalidates the future.

## 0.2.1

### Patch Changes

- Updated dependencies [[`cd12f8a`](https://github.com/greydragon888/real-router/commit/cd12f8a5046e95dff8d162b9264076684a838b38), [`cd12f8a`](https://github.com/greydragon888/real-router/commit/cd12f8a5046e95dff8d162b9264076684a838b38)]:
  - @real-router/core@0.48.0
  - @real-router/types@0.34.0

## 0.2.0

### Minor Changes

- [#443](https://github.com/greydragon888/real-router/pull/443) [`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/internal-source` export condition for monorepo-internal src resolution ([#431](https://github.com/greydragon888/real-router/issues/431))

  A new scoped export condition `@real-router/internal-source` is added to the package exports. Monorepo-internal TypeScript checking (via `tsconfig.json` `customConditions`) and Vitest (via the `workspaceSourceAliases` helper) now resolve `@real-router/*` imports to their `src/*.ts` files directly — no `dist/` artifacts required.

  External consumers (Vite, Webpack, Node.js) don't recognize this scoped condition name, so they continue to resolve via `import` / `require` → `dist/` exactly as before. The `@real-router/internal-source` entry is invisible to non-monorepo tools and doesn't change published package behavior.

  This structurally eliminates the race condition that caused flaky CI type-checks ([#431](https://github.com/greydragon888/real-router/issues/431)) and makes the monorepo resilient to incomplete `.d.ts` generation from tsdown + rolldown RC ([#425](https://github.com/greydragon888/real-router/issues/425)).

### Patch Changes

- Updated dependencies [[`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97)]:
  - @real-router/core@0.47.0

## 0.1.3

### Patch Changes

- Updated dependencies [[`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1), [`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1)]:
  - @real-router/core@0.46.0

## 0.1.2

### Patch Changes

- [#424](https://github.com/greydragon888/real-router/pull/424) [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove `"development"` export condition that broke Vite consumers ([#421](https://github.com/greydragon888/real-router/issues/421))

- Updated dependencies [[`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33)]:
  - @real-router/core@0.45.2

## 0.1.1

### Patch Changes

- [#419](https://github.com/greydragon888/real-router/pull/419) [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c) Thanks [@greydragon888](https://github.com/greydragon888)! - Exclude `src/` from npm tarball to prevent Vite resolving source files ([#418](https://github.com/greydragon888/real-router/issues/418))

- Updated dependencies [[`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c)]:
  - @real-router/core@0.45.1

## 0.1.0

### Minor Changes

- [#410](https://github.com/greydragon888/real-router/pull/410) [`546706b`](https://github.com/greydragon888/real-router/commit/546706b65af2ba9f46ad33666fada7e6a58ca6f3) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix index desync when guard blocks back/forward navigation ([#294](https://github.com/greydragon888/real-router/issues/294))

  `#go(delta)` no longer leaves `#index` out of sync when a guard blocks navigation — `canGoBack()`/`canGoForward()` always reflect the actual router state. Also adds early return for `go(0)`.

  > **Historical note:** a follow-up commit switched the implementation to optimistic-update-with-revert: `#index` is updated synchronously and reverted in the reject handler of the `.then(onResolve, onReject)` navigation promise. `canGoBack()`/`canGoForward()` reflect the **intended target** while navigation is in flight and revert on guard rejection. See `ARCHITECTURE.md` for the current design.
