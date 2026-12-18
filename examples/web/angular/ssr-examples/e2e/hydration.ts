// The hydration checks the Angular SSR examples' e2e share. A production
// build of Angular checks no node while it hydrates: it claims the server's
// nodes and writes the browser's render into them, and it reports a failure
// it does detect by its code alone (NG0507 for server HTML that changed on
// its way to the browser). So a suite counts every error the page reports,
// and compares the markup after hydration with the markup the parser built.
import type { Page } from "@playwright/test";

/** Every console error and page error the page reports from now on. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];

  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => {
    errors.push(error.message);
  });

  return errors;
}

interface MarkupProbe {
  markupOf?: (root: Element | null) => string[];
  serverMarkup?: string[];
}

/**
 * Records the markup of `app-root` as the parser built it: the document turns
 * `interactive` before any module script of the page runs. Call it before
 * `page.goto`; `readMarkup` reads the record.
 */
export async function recordServerMarkup(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const probe = globalThis as MarkupProbe;

    // Elements with their attributes, and the texts that are not blank, in
    // document order. Left out: the attributes hydration removes, `ngh` (its
    // annotations) and `jsaction` (the event replay contract); comments, the
    // anchors Angular moves; and what `<client-only>` and `<server-only>`
    // hold, which each of them swaps after the first render.
    probe.markupOf = (root) => {
      const lines: string[] = [];
      const visit = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = node.textContent?.trim();

          if (text) lines.push(text);

          return;
        }
        if (!(node instanceof Element)) return;

        const attributes = [...node.attributes]
          .filter(({ name }) => name !== "ngh" && name !== "jsaction")
          .map(({ name, value }) => ` ${name}="${value}"`)
          .sort();

        lines.push(`<${node.localName}${attributes.join("")}>`);

        if (node.localName === "client-only") return;
        if (node.localName === "server-only") return;

        for (const child of node.childNodes) visit(child);
      };

      if (root) visit(root);

      return lines;
    };

    document.addEventListener("readystatechange", () => {
      if (document.readyState === "interactive") {
        probe.serverMarkup = probe.markupOf?.(
          document.querySelector("app-root"),
        );
      }
    });
  });
}

/** The markup `recordServerMarkup` recorded, and the markup on the page now. */
export async function readMarkup(
  page: Page,
): Promise<{ server: string[] | undefined; now: string[] | undefined }> {
  return page.evaluate(() => {
    const probe = globalThis as MarkupProbe;

    return {
      server: probe.serverMarkup,
      now: probe.markupOf?.(document.querySelector("app-root")),
    };
  });
}
