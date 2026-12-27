import { useRouteAnimation } from "../use-route-animation";

import type { JSX } from "@solidjs/web";

export function About(): JSX.Element {
  // eslint-disable-next-line no-unassigned-vars -- assigned by Solid ref={ref} JSX binding
  let ref: HTMLDivElement | undefined;

  useRouteAnimation(() => ref, {
    entryClass: "fade-in",
    exitClass: "fade-out",
  });

  return (
    <div ref={ref}>
      <h1>Three approaches, side by side</h1>
      <p>
        This monorepo ships three first-class examples of router-coordinated
        animations. They cover overlapping ground but emphasise different
        trade-offs.
      </p>

      <h2>view-transitions/</h2>
      <p>
        Browser-driven via the <code>document.startViewTransition</code> API.
        Pixel-level snapshots of old and new DOM, automatic FLIP for named
        regions, automatic crossfade for everything else. Smallest code, biggest
        browser support gap (Firefox 143- has no API). Hero morphs and
        persistent-shell crossfades come free.
      </p>

      <h2>route-animations/</h2>
      <p>
        Centralised via three thin hooks (<code>usePageAnimator</code>,{" "}
        <code>useHeroMorph</code>, <code>useListFlip</code>) called once at the
        top of <code>App</code>. Each hook wraps <code>useRouteExit</code> from{" "}
        <code>@real-router/solid</code> with its own DOM recipe. Cross-route
        coordination (hero rect capture, list FLIP, ghost clones) works because
        state lives in plain <code>let</code> variables (closure-captured)
        inside the hooks. Pages stay declarative — they only mark{" "}
        <code>[data-route-root]</code> / <code>[data-flip-key]</code>{" "}
        attributes; the hooks find them via DOM queries.
      </p>

      <h2>page-animations/ (this example)</h2>
      <p>
        Distributed via <code>{`useRouteAnimation(() => ref, …)`}</code> per
        page. Each page subscribes to the router for its own lifetime; no
        central module. Encapsulated, simpler mental model, less boilerplate per
        new page after the hook is in place. The trade-off: each component
        instance only sees its own lifecycle. Hero morph between routes needs
        shared state because the source rect is captured in page A but the
        destination is in page B. Same for list FLIP with ghost exits —
        survivors live in the new page's DOM, ghosts live nowhere unless
        something orchestrates them centrally.
      </p>

      <h2>motion-animations/</h2>
      <p>
        Router-coordinated via <code>animate()</code> from{" "}
        <code>motion/mini</code>. One hook in <code>App</code> fades every page
        out in <code>useRouteExit</code>, which the router waits for, and the
        next one in from <code>useRouteEnter</code>. Same URL-and-UI lock-step
        semantics as the other three. It animates the page and nothing inside
        it: no hero morph, no list reorder. Trade-off: ~4 KB extra in bundle.
      </p>

      <h2>Decision tree</h2>
      <ul>
        <li>
          Hero morph or persistent-shell static regions, modern browsers? →{" "}
          <code>view-transitions/</code>.
        </li>
        <li>
          Cross-browser, custom timing per route, hero morph, <em>and</em> list
          FLIP with ghosts? → <code>route-animations/</code>.
        </li>
        <li>
          Cross-browser, simple entry / exit per page, no hero morph, no
          coordinated reorder? → <code>page-animations/</code> (this).
        </li>
        <li>
          Cross-browser, one transition for every page, willing to add a small
          library instead of CSS keyframes? → <code>motion-animations/</code>.
        </li>
      </ul>

      <h2>The hook</h2>
      <p>
        See <code>src/use-route-animation.ts</code> (~120 LOC).{" "}
        <code>useRouteExit</code> from <code>@real-router/solid</code> wraps{" "}
        <code>subscribeLeave</code> with abort/skip-same-route guards; the
        handler awaits <code>Element.getAnimations() + .finished</code>{" "}
        (reduced-motion fast-path: <code>allSettled([])</code> resolves
        synchronously). Entry plays on nav-driven mount via{" "}
        <code>useRouteEnter</code> from the same package — skip-initial built
        in.
      </p>
      <p>
        <strong>Solid pattern:</strong> pages declare{" "}
        <code>let ref: HTMLDivElement | undefined</code>, bind via{" "}
        {/* eslint-disable-next-line unicorn/no-incorrect-template-string-interpolation -- sample text showing Solid's `ref={ref}` syntax to the reader, not an interpolation */}
        <code>{`ref={ref}`}</code>, and pass <code>{`() => ref`}</code> to the
        hook. The getter is read inside the handler at exit / enter time — no{" "}
        <code>useRef</code> abstraction needed.
      </p>
    </div>
  );
}
