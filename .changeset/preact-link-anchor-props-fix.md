---
"@real-router/preact": patch
---

`<Link>` updates the attributes and the handlers of its `<a>` when nothing else about the link changes (#3249)

- The link skipped a render that changed only props such as `title`, `aria-*`, `data-*`, `id`, `dangerouslySetInnerHTML` or a handler other than `onClick`. The `<a>` kept the old value, and the old handler ran, with the values of its own render. An unread count in a `title` stood still, and `@real-router/preload-plugin` still preloaded a link that had got `data-no-preload`.
- A `key` that was there to make such a change arrive is no longer needed.
- A link that gets a new function in such a prop on every render, as in `onMouseEnter={() => prefetch(id)}`, now renders with its parent, as it always did for an inline `onClick`. Where a long list renders often, pass the same function each time, from `useCallback` or from outside the component.
