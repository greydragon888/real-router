---
"@real-router/svelte": patch
---

Page announcements and scroll restoration follow another function in the options of `RouterProvider` (#3335)

- `RouterProvider` kept calling the first `getAnnouncementText` that it was given. An app that gives a function for each language, as in `{ getAnnouncementText: texts[lang] }`, heard every page in the first one. The provider now calls the function given last. A `{#key}` that was there to mount the provider again for a new function is no longer needed.
- A page whose announcement was still waiting when `prefix` changed was not announced. It now is, with the new `prefix`.
- `scrollRestoration` kept the first `scrollContainer` too. When an app gave another function, or gave one only later, the position was still saved and restored in the first container, or in the window. The function given last is used now.
- A page opened right after the mount is announced once the first 100 ms are over. Its text is now written at that moment, with the heading that the page has then. When several pages wait, `getAnnouncementText` is called for the last one only.
- Within seven seconds of an announcement, another `getAnnouncementText` can give the same page another text, as after a language switch. The next change of the query or of the hash then announces the page again and moves the focus to its heading. Another `prefix` already did so.
