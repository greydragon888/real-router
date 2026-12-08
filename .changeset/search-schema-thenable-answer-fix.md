---
"@real-router/search-schema-plugin": minor
---

Refuse any thenable a schema answers with as an async answer, and handle its rejection (#3113)

`~standard.validate()` answering a thenable — a promise of another realm, or
any object or function with a callable `then` — is adopted by core's
`adoptThenable`, as a native `Promise` was recognised before:

- On a navigation, the run throws `Async schema validation is not supported`,
  and the thenable's rejection is handled: logged in mode `"development"`
  without `onError`, as a native Promise's is. Such an answer was refused as not
  a Standard Schema result, and its rejection was unhandled.
- In the `defaultSearch` check, such an answer is skipped, as a native Promise
  is, and its rejection is a `warn` with the schema's error. Another realm's
  promise made `usePlugin()` throw the not-a-result `TypeError`.
- A `then` that throws on its read fails the run with its error, as the
  schema's own throw does.

**Breaking Change:** a result object that also carries a callable `then` —
`{ value, then() {} }` — is refused as an async answer, where it was read as a
result and the navigation committed. A result does not carry a callable `then`;
`await` on such an answer treats it as a thenable too.
