---
"@real-router/vue": patch
---

Page announcements follow an options object that changes in place (#3335)

- `RouterProvider` kept the `getAnnouncementText` that a `reactive` options object held at first: another function written into the object was never called. And a `prefix` written into it silenced a page whose announcement was still waiting. Both are now read at each announcement.
- A page opened right after the mount is announced once the first 100 ms are over. Its text is now written at that moment, with the heading that the page has then. When several pages wait, `getAnnouncementText` is called for the last one only.
- Within seven seconds of an announcement, another `getAnnouncementText` in the object can give the same page another text, as after a language switch. The next change of the query or of the hash then announces the page again and moves the focus to its heading. Another `prefix` already did so.
