---
"@real-router/angular": patch
---

`<navigation-announcer>` follows its `[prefix]` and `[getAnnouncementText]` bindings (#3335)

- The component read both inputs once, when it was created. A binding that changed later, as with the language, had no effect, and every page was still announced in the old one. Both are now read at each announcement, so even one that is already waiting has the new text. An `@if` that was there to create the component again is no longer needed.
- A page opened right after the component is created is announced once the first 100 ms are over. Its text is now written at that moment, with the heading that the page has then. When several pages wait, `getAnnouncementText` is called for the last one only.
- Within seven seconds of an announcement, another `prefix` or `getAnnouncementText` can give the same page another text, as after a language switch. The next change of the query or of the hash then announces the page again and moves the focus to its heading.
