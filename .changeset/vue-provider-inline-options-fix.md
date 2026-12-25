---
"@real-router/vue": patch
---

Page announcements and scroll restoration work with options that are written inline (#3336)

- An options object that is written inline is new each time the component renders: in a template if it holds a function or a value of the app, as in `:scroll-restoration="{ scrollContainer: () => main }"`, and in a render function always. `RouterProvider` created the announcer or the scroll restoration again for each new object. In a component that renders at a navigation, as one that shows the title or the URL of the page does, the page was then not announced and not scrolled to its top. A link to a section did not scroll to it, and Back could lose the position. A new object with the same values now keeps both, and its functions are used from then on. There is no need to make the options once, in `setup`.
- An app that lost its announcements now sees what the announcer has always done: the focus moves to the first `<h1>` of a page as it is announced. A search box that navigates as the user types loses the focus at its first navigation (#3349). Until that is fixed, give `false` from the `focus` of the box to its `blur` or its unmount. A page that the box opens itself, on Enter for example, is not announced then.
- An app that lost its scroll now sees what the scroll restoration has always done:
  - A push moves the page to its top, also one that only opens a panel beside a list. In the default mode, `replace: true` leaves the page where it is.
  - A page that scrolls itself in `onMounted`, as a chat does to its last message, is moved to its top a frame later. Scroll it in a `requestAnimationFrame`.
  - With `mode: "top"` and a scroll spy, the page moves to the start of a section as the user scrolls into it (#3350). The default mode leaves it where it is.
- A `scrollContainer` written into a `reactive` options object after the mount had no effect. The scroll restoration and the scroll spy now use it.
- The scroll spy is still created again for each new options object.
