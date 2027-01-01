import type { JSX } from "react";

interface Step {
  id: string;
  title: string;
  body: string;
  excluded?: boolean;
}

const STEPS: Step[] = [
  {
    id: "step-1",
    title: "Step 1: Install dependencies",
    body: "Install @real-router/core, an URL plugin, and your framework adapter.",
  },
  {
    id: "step-2",
    title: "Step 2: Define routes",
    body: "Nest a route in children. Its full name joins the names with dots.",
  },
  {
    id: "step-3",
    title: "Step 3: Mount RouterProvider",
    body: "Pass scrollSpy={{ selector: ... }} to opt in. Empty selector = disabled.",
  },
  {
    id: "ignored",
    title: "Excluded h2 (class no-spy)",
    body: "The selector of the spy, h2[id]:not(.no-spy), leaves this h2 out.",
    excluded: true,
  },
  {
    id: "step-4",
    title: "Step 4: Add a TocSidebar",
    body: "Map sections to <Link hash>. createActiveRouteSource handles highlighting.",
  },
  {
    id: "step-5",
    title: "Step 5: Test in the browser",
    body: "Scroll. URL hash should mirror the topmost visible h2 section.",
  },
  {
    id: "step-6",
    title: "Step 6: Ship",
    body: "Add an e2e test that exercises Scenario 1 (sequential scroll → hash updates).",
  },
];

export function Guide(): JSX.Element {
  return (
    <article className="article" data-testid="guide">
      <h1>Quick-start guide</h1>
      <p className="guide__hint">
        One heading here has the class <code>no-spy</code>, and the selector of
        the spy leaves it out: <code>h2[id]:not(.no-spy)</code>.
      </p>
      {STEPS.map((step) => (
        <section key={step.id} className="article__section">
          <h2 id={step.id} className={step.excluded ? "no-spy" : undefined}>
            {step.title}
          </h2>
          <p>{step.body}</p>
          <p className="article__filler">
            {"Lorem ipsum dolor sit amet, consectetur adipiscing elit. ".repeat(
              25,
            )}
          </p>
        </section>
      ))}
    </article>
  );
}
