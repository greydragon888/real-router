// The snapshot behind the published board. A run's artifact expires after 30 days, while the page
// keeps its data beside it (`deck-data.json`, `matcher-results.json`), so the site is the copy that
// lasts: `sync-run-data.mjs --published` rebuilds the board from it, here and in
// cross-router-board.yml.

export const SITE = "https://greydragon888.github.io/real-router/";

const COHORTS = ["react", "vue", "solid", "svelte", "angular"];

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** What makes a published `deck-data.json` unfit to publish again, or null. */
export function refusal(data) {
  if (!isObject(data)) return "it is not an object";

  const { META, DATA, GRID, SWEEP } = data;

  if (typeof META?.commit !== "string" || !META.date)
    return "META names no commit or no date";
  if (!(META.cells?.expected > 0) || META.cells.written !== META.cells.expected)
    return `its matrix is not whole: ${META.cells?.written} of ${META.cells?.expected} cells`;
  for (const [key, block] of Object.entries({ DATA, GRID, SWEEP })) {
    for (const cohort of COHORTS) {
      if (!isObject(block?.[cohort]) || Object.keys(block[cohort]).length === 0)
        return `${key} holds nothing for ${cohort}`;
    }
  }

  return null;
}

/**
 * The two data files of the published board, as text, checked before either is
 * written: a page of an error served with 200 must not become the snapshot.
 *
 * @param {{ site?: string, get?: typeof fetch }} [options]
 */
export async function readPublished({ site = SITE, get = fetch } = {}) {
  const read = async (file) => {
    const url = new URL(file, site).href;
    const response = await get(url);

    if (!response.ok) throw new Error(`${url} answered ${response.status}`);

    const text = await response.text();

    try {
      return { url, text, data: JSON.parse(text) };
    } catch {
      throw new Error(`${url} is not JSON`);
    }
  };
  const deck = await read("deck-data.json");
  const reason = refusal(deck.data);

  if (reason !== null) throw new Error(`${deck.url} is refused: ${reason}`);

  const matcher = await read("matcher-results.json");

  if (!isObject(matcher.data?.cohorts))
    throw new Error(`${matcher.url} is refused: it holds no cohorts`);

  return { deckData: deck.text, matcher: matcher.text, meta: deck.data.META };
}
