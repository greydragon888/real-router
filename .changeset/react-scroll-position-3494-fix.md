---
"@real-router/react": patch
---

Scroll restoration saves the position of a list when the card that opens over it navigates from its `useLayoutEffect` (#3494)

An application opens a card over a list by a state of its own, and the card puts itself into the address as it opens. With a `scrollContainer` written in the render, which names the box of what is open, the position of the list was read from the box of the card. When the application closed the card from a `router.subscribe()` listener, Back took the list to its top. The position is read from the box of the list now.
