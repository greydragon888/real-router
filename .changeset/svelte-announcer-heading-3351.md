---
"@real-router/svelte": minor
---

`announceNavigation` announces a page by its own `<h1>`, and waits for it (#3351)

It took the first `<h1>` of the document, two frames after the navigation. In a `{#key}` with a `transition:` or an `out:` that was the `<h1>` of the page on its way out: "Navigated to Home" was said on About, and the `<h1>` of About did not get the focus. An `<h1>` in the header of the application was announced in place of that of the page. A page whose code or data was loading was announced by `document.title`, and its `<h1>` did not get the focus either.

- The `<h1>` of a page is one that was not on the screen, with that text, when the user left the last page. The announcer passes over a hidden `<h1>` and that of a page on its way out, which Svelte makes `inert`.
- It waits for that `<h1>` for up to a second. A text of `getAnnouncementText` is announced at once, and the focus alone waits.
- An `<h1>` that comes later than the page, or gets its text later, leaves the focus to a user who has pressed something meanwhile, and to a field that the page has focused. On a page that opens with no `<h1>` on the screen it leaves it to a button or a dialog that the page has focused, too.
- A page that the user comes back to from one that had not been announced yet is announced again.

**Breaking Change:** the announcement may come later than two frames after the navigation, and the focus may move later than the announcement.

- A page without an `<h1>`, in an application that has shown one, is announced by its title after a second, and not at all if the user leaves it before that. An `<h1>` that all the pages share is announced after half a second. Give each page an `<h1>` outside of the part that loads, or its text by `getAnnouncementText`.
- An `<h1>` that comes later than the page did not take the focus before. Now it takes it also from a field that had it when the user left the last page: a filter that is focused before the first record of its list opens, a search box that opens its page as the user tabs to it. Focus the filter after the navigation, and open the page of the search box at the first letter.
- A page that a dialog makes `inert` as it opens is announced by its title, unless the dialog has an `<h1>`.
- A field with `autofocus` that comes after the `<h1>` does not get the focus: Svelte gives it only while nothing else has it. Focus the field yourself.
