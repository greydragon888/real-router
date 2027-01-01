---
"@real-router/preact": minor
---

`RouterProvider` keeps the options that it mounts with (#3353)

In an application that gives one page options of its own, each page was scrolled by the options of the page before it. With `scrollRestoration={{ mode: page === "chat" ? "top" : "restore" }}`, Back from the chat opened the page at its top, not where the visitor had left it. With no `scrollRestoration` on the chat, the page after it opened where the chat was scrolled to. A page that came after one with `announceNavigation` off was not announced.

**Breaking Change:** `announceNavigation`, `scrollRestoration`, `scrollSpy` and `viewTransitions` are read when the provider mounts. One that is off then stays off, and one that is on stays on with its values. A value from an effect or a request comes too late. A provider under a `<Suspense>` keeps its options when a page suspends, too. Another `router` takes the options that come with it.

As before, `prefix`, `getAnnouncementText` and `scrollContainer` may change. The box is that of the option: a page that gives no `scrollRestoration` names none, and there the window is scrolled.

`announceNavigation={false}` silences an announcer until the option is on again. Its region stays in the page, where it was removed before.

**Migration:**

- To switch an option by a setting of the user, give the provider a `key` that follows the setting. Everything below the provider mounts anew.
- Read a media query as you render, not in an effect. In a page from the server `useSyncExternalStore` gives the answer of the server first, and that of the browser comes too late. To switch view transitions off, leave the option on and take the animations away in CSS.
- Give all the pages the same options. A page that opens elsewhere than at its top scrolls itself, in `requestAnimationFrame`. One `selector` of `scrollSpy` can name the headings of every page.
