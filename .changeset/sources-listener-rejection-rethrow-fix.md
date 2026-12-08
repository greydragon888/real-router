---
"@real-router/sources": patch
---

Re-throw the rejection of a promise a listener returns, as its throw is re-thrown (#3117)

A source calls its listeners one by one, and so does an active-name selector:
a listener's throw is re-thrown in a microtask, so the remaining listeners
still run and the host's error handlers see it. A listener that returned a
rejected promise — an `async` subscriber, which the `() => void` listener type
admits — left that rejection unhandled. It now takes the throw's path: what a
listener returns is adopted by core's `adoptThenable`, and a rejection is
re-thrown in a microtask. The host sees an uncaught error where it saw an
unhandled rejection; a promise that resolves changes nothing. A thenable that
is not a native promise has its `then` read once and called.
