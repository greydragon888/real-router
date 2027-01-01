---
"@real-router/svelte": minor
---

`RouterProvider` keeps the options that it mounts with (#3353)

An application that gives one page options of its own, `scrollRestoration={{ mode: page === "chat" ? "top" : "restore" }}`, lost the scroll of the pages around it. The chat opened where the page before it was scrolled to, the page after the chat did the same, and Back did not return to where the visitor had left. The scroll restoration that had heard the navigation was gone before the frame in which it scrolls, and the one made for the new options had not heard it. In the same way, a page that came after one with `announceNavigation` off was not announced. An application that spreads its options, `<RouterProvider {router} {...options}>`, and makes the object anew for each page lost the scroll of every page and announced none, with the same values too.

**Breaking Change:** `announceNavigation`, `scrollRestoration`, `scrollSpy` and `viewTransitions` are not reactive any more: they are read when the provider mounts. One that is off then stays off, and one that is on stays on with its values. A value from `$effect` or a request comes too late. Another `router` takes the options that come with it.

As before, `prefix`, `getAnnouncementText` and `scrollContainer` may change. The box is that of the option: a page that gives no `scrollRestoration` names none, and there the window is scrolled.

`announceNavigation={false}` silences an announcer until the option is on again. Its region stays in the page, where it was removed before.

**Migration:**

- To switch an option by a setting of the user, put the provider into a `{#key}` block of the setting. Everything below the provider mounts anew.
- Read a media query in `<script>`, not in an `$effect`. To switch view transitions off, leave the option on and take the animations away in CSS.
- Give all the pages the same options. A page that opens elsewhere than at its top scrolls itself, in `requestAnimationFrame`. One `selector` of `scrollSpy` can name the headings of every page.
