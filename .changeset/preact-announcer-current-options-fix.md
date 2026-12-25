---
"@real-router/preact": patch
---

Page announcements follow a language switch, and scroll restoration finds a container that a component keeps in its state (#3335)

- `RouterProvider` kept calling the `getAnnouncementText` of its first render. A function written inline sees the state of its own render, so after a language switch every page was still announced in the old language. The provider now calls the function of the last render. A `key` that was there to mount the provider again on such a switch is no longer needed.
- A page whose announcement was still waiting when `prefix` changed was announced with the old one, or not at all. It is now announced with the new one.
- `scrollRestoration` kept the `scrollContainer` of the first render too. For an element from `useState` that function returned `null` for good, so the window was scrolled in place of the container. The next page could open where the last one had been left, and Back did not restore the position. With the provider mounted before `router.start()`, a reload under `navigation-plugin` did not restore it either. The function of the last render is used now.
- A page opened right after the mount is announced once the first 100 ms are over. Its text is now written at that moment, with the heading that the page has then. When several pages wait, `getAnnouncementText` is called for the last one only.
- Within seven seconds of an announcement, another `getAnnouncementText` can give the same page another text, as after a language switch. The next change of the query or of the hash then announces the page again and moves the focus to its heading. Another `prefix` already did so.
