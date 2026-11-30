---
"@real-router/navigation-plugin": minor
---

Leave the scroll of a Back or Forward to a page that restores it (#3036)

A Back or Forward in a document whose `history.scrollRestoration` is `"manual"` is intercepted with `scroll: "manual"`, and the plugin calls no `event.scroll()` for it. An adapter's `scrollRestoration` sets `"manual"` in modes `"restore"` and `"top"`. Chromium and Firefox scrolled such a traversal whatever the mode, and in Chromium that scroll landed after the adapter's: Back in mode `"top"` could end where the page was left.

- Pushes and replaces keep the browser's scroll, to the top or to the fragment.
- The mode is read when the `navigate` event fires, from the entry the traversal leaves.

**Breaking Change:** an application that sets `history.scrollRestoration = "manual"` itself gets no scroll from the browser on Back and Forward under this plugin, as under the History API.

**Migration:** restore the position in the application, or leave `history.scrollRestoration` at `"auto"` to keep the browser's restore.

With an adapter's `scrollRestoration`:

- In modes `"restore"` and `"top"`, Back from a history-backed modal — `history.pushState(state, "")` of the URL the router shows — stays at the top the push scrolled to, in Chromium and Firefox as in WebKit.
- The browser keeps the mode per entry. Switching the mode from `"restore"` or `"top"` to `"native"` within a document resets the active entry alone, so a Back or Forward from an entry made while the earlier mode ran gets no scroll from the browser.
