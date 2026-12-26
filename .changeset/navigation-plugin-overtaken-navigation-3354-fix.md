---
"@real-router/navigation-plugin": patch
---

A second press on a slow link opens its page (#3354)

While an async guard or a leave listener holds a link, a Back or a Forward, the next navigation of the browser could be lost: the plugin took the browser back to the page the router shows, and that return ended it. `router.navigate()` and `<Link>` were not affected.

- A slow link pressed twice opened nothing, and a second Back did nothing. The link opens now, and two Backs go two entries back.
- In Chromium and WebKit another slow link or a link to a fragment opened nothing either, and neither did any other link while a leave animation ran. After two slow links, a Back went to the page before the current one, or out of the application.
- In Chromium and WebKit a link that opened at once took the page it left out of the history.
- In Chromium a link followed while `canDeactivate` held a Back changed the address and not the page.
- In WebKit `location.assign()` and `location.replace()` loaded nothing: no page or file of the server, no other site. In Chromium `history.go()` onto a page of the server loaded nothing.
- In WebKit a Back over a held link loaded the document anew.
- A link the router refused could leave its URL in the address bar.
- A download the user started while a guard's redirect with `replace: true` was loading took the page behind out of the history.

A link that an earlier `navigate` listener of the app cancels no longer raises an `InvalidStateError`, whether or not anything is held.

When a script starts a file or a `mailto:` during a held navigation, the address can stay at the held URL until the next one: after `location.assign()` in WebKit, after `location.replace()` in every browser.
