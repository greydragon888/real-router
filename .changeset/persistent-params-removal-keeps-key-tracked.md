---
"@real-router/persistent-params-plugin": minor
---

A removal clears the stored value and the param stays tracked, so a Back no longer ends persistence (#3158)

Under `browser-plugin`, `hash-plugin` and `memory-plugin`, a Back or Forward commits the state the router recorded for the entry. A step onto an entry recorded before the param was stored read as a removal, and the param stopped persisting until a reload. Any committed state without a tracked param now clears its stored value and keeps the param tracked:

- The next navigation that passes the param stores it again.
- A Back or Forward onto an entry recorded without the param clears its stored value; onto an entry that carries it, it stores that value.
- `navigation-plugin` matches the entry's URL on a traversal, so the stored value is added to an entry recorded without it, as before.
- A removal rejected by a guard or superseded by a concurrent navigate still keeps the stored value, and a committed 404 still clears nothing.

**Breaking Change:** a removal is no longer permanent. After `navigate(name, params, { key: undefined })` commits, any later commit that carries the key stores it again — a navigation that passes it, a route's `defaultSearch` or a `search-schema-plugin` schema that fills it in, a Back or Forward onto an entry that carries it. The values the plugin refuses for a tracked param — `null`, an array, an object, `NaN`, `Infinity`, `-Infinity` — throw a `TypeError` after a removal as well, as they do before one.

**Migration:** to stop persisting a param for good, unsubscribe the plugin and register it again without the param. The new registration starts from its own config, so pass the values to keep as its defaults.
