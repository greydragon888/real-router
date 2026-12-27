---
"@real-router/solid": patch
---

`scrollSpy` keeps the section that a link or an address names, and names the section on the screen after a link that names none (#3369, #3370)

- **A click on an entry of the table of contents could make another entry active**, and so could opening the address of a section: the next heading took over when sections are short, and the last sections of a page lost to the one before them. The section that a `<Link hash>` or an opened address names now stays in the URL and stays active until the reader scrolls. It can be any element with that `id` that is not hidden, whether or not `selector` matches it.
- **A page that waits for its data outside a `<Loading>`** keeps the section of its address too, from the moment it is shown, however far the reader scrolls the page before it meanwhile. A section that the reader has just reached when the app replaces the query, and the page waits for new data, gets into the URL once the page is there.
- **After a link that names no section**, such as `<Link hash="">` or one with an outdated `hash`, no entry was active until the reader reached the next section. The section in the active zone is now named once the page has come to rest, also when the new page puts new ids on the headings of the old one. The section that a reader scrolls to while a guard holds a navigation is no longer lost either.
- **A hash that no element of the page has is now replaced after such a link too**, about 0.7 s after the click, if an anchor stands in the active zone. A link to `#signup` that only opens a dialog loses its hash that way. Give the dialog the `id`, and the hash stays until the reader scrolls. Until now such a hash was replaced on a page opened at it, and after a link that scrolled the page.
- Once the reader scrolls, the next section takes over as soon as the current one has left the active zone. It was named late, or not at all, when its heading had been in the zone before that, or had gone by in one jump (End, Page Down). An element around the current section (`#root` under the selector `[id]`) and a title that stands still while the page scrolls no longer take over.
- With `scrollRestoration`, a link that changes only the query no longer moves the hash to the next section when sections are short.
- An outdated hash is replaced later than before: in about 0.7 s instead of 0.2 s on a page opened at it, and instead of 0.4 s after a link that scrolls the page. A scroll that begins within half a second of opening a page at a hash is followed once it has stopped.
- The spy is about 1.7 kB larger (minified, brotli).
