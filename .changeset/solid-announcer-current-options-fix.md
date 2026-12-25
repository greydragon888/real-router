---
"@real-router/solid": patch
---

Page announcements follow the signals that `announceNavigation` is built from (#3335)

- `RouterProvider` read the option once, on mount. With `announceNavigation={{ prefix: t(lang()) }}` every page was announced in the language of the mount, and another `getAnnouncementText` was never called. The option is now read again when its signals change, so the next announcement has the new text, even one that is already waiting.
- An option that a signal turns off silences the announcements, and they come back with it. It must still be on when the provider mounts.
- When the expression of the option throws after the mount, as one over a user who has signed out does, the last options stay. And while a `<Suspense>` around the provider waits, a change is heard from the next page on.
- A page opened right after the mount is announced once the first 100 ms are over. Its text is now written at that moment, with the heading that the page has then. When several pages wait, `getAnnouncementText` is called for the last one only.
- Within seven seconds of an announcement, another `prefix` or `getAnnouncementText` can give the same page another text, as after a language switch. The next change of the query or of the hash then announces the page again and moves the focus to its heading.
