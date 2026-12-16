---
"@real-router/core": patch
---

`setAdditionalFields`, `setCode` and `setErrorInstance` write nothing when they refuse a call (#3275)

Each checks every field it writes before it writes the first. A refused call left the fields before the refused one written, and on the pre-allocated errors, which every router created from one loaded copy of `@real-router/core` shares, they reached every later caller.

- `setAdditionalFields` throws before writing any key when the bag holds a reserved name (`code`, `segment`, `path`) or a field the error does not take a write to: a read-only or getter-only field of its own — the `message` or `name` the router locked on a pre-allocated error, for one — or a new key on an error that is not extensible. A reserved name decides the refusal whatever else the bag holds.
- `setCode` checks `code`, and `message` when the call replaces it, before writing either. `setErrorInstance` reads `message`, `cause` and `stack` from the foreign error and checks all three before writing the first.
- A field the error does not take a write to is refused with `TypeError: [RouterError.<method>] Cannot set property "<key>": it is read-only` (or `…: the error is not extensible`) rather than the engine's text. The reserved-name text is unchanged.
- In the CommonJS build these refusals did not always throw: `setAdditionalFields` dropped a read-only or getter-only field of the error's own, or a key the error neither has nor inherits when it is not extensible, and returned with the fields the error took written; `setErrorInstance` on a sealed error, or one whose extensions were prevented, returned without `cause`. Both builds throw now.
