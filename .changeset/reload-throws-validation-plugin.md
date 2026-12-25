---
"@real-router/validation-plugin": minor
---

The warning about a reload that throws names `encodeParams` too (#3017)

`@real-router/core` now refuses a URL whose state does not print, so a reload runs `encodeParams` and can throw there. The warning names the half of the codec the route has:

```text
[router] Route "day": a reload of the URL a link builds throws. The reload runs decodeParams and the forwardState interceptors over that URL, then prints the state they make through encodeParams; the error follows.
```

**Breaking Change:** a codec whose reload throws now gets this warning, with the error, where it got one about a key. A decoder that leaves out a parent's path param read `its codec drops "shopId" from state.params`, and an encoder with no decoder `its codec changes "day" in state.params`. A test or a log filter that matches those texts, or the earlier text of this one, needs the new text.
