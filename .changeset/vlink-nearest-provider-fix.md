---
"@real-router/vue": patch
---

`v-link` navigates the router of the nearest provider above it (#3306)

- On a page with several providers, a `v-link` took the router of the one mounted last, so a link in the page's header could navigate the router of a widget. A click or <kbd>Enter</kbd> now navigates the router that `useRouter()` returns to a component in the link's place, as `<Link>` does there.
- A link that a library shows outside the app, as in the slot of a toast, navigates the router of the component that wrote it. A link outside every provider, as in the template of the toast itself, takes the router of the provider mounted last, as before.
- A widget's `v-link` inside a card that is a `v-link` of the page now navigates both routers, each its own. Before, both calls could go to the widget's router. `@click.stop @keydown.enter.stop` on the inner link keeps the page where it is.
- A `v-link` whose own `@click` re-renders it with a new value object no longer loses the click, and a literal in the template is a new object on every render. Before, the browser loaded the page of an `<a href>` and did nothing for a `<button>`. The navigation goes where the link led when it was clicked.
- The link looks for its provider at the click, which costs a walk of the component tree: 0.06 ms with 1,000 vnodes on the page, 0.7 ms with 20,000 (jsdom, production build).
- A page with a `<RouterProvider>` whose app is dropped without `app.unmount()` now stays in memory in every case. Before, it did if it had a `<Link>` or called `useRoute()`.
- While a `<Transition>` plays out a page that `<KeepAlive>` has put to sleep, some layouts do not tell the page's provider, for example a `<Teleport>` on the page. A link there that a component above the provider wrote can navigate the router of another provider, also where 0.28.4 was right with the one mounted last. So can a link under a `v-once` in a `v-for` over providers. A link in the template of a component below the provider finds it in both.
