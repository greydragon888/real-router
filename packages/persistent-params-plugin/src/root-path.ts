// packages/persistent-params-plugin/src/root-path.ts

/**
 * Where the names of a root path start: core's rule, `findQuerySeparator`, sign
 * for sign. A `?` at the end, or before `/`, `?` or `<`, belongs to the path, and
 * core refuses that path.
 */
const NAMES_START = /\?(?=[^/<?])/u;

/**
 * `rootPath` with `names` declared after its own; core counts a name that stands
 * there twice once. A name its path binds as a slot, `/:lang`, belongs to the
 * path: declared as well, it would refuse every URL of the router.
 */
export function declareNames(
  rootPath: string,
  names: ReadonlySet<string>,
): string {
  const start = rootPath.search(NAMES_START);
  const path = start === -1 ? rootPath : rootPath.slice(0, start);
  const segments = new Set(path.split("/"));
  const added = [...names].filter((name) => !segments.has(`:${name}`));

  if (added.length === 0) {
    return rootPath;
  }

  return `${rootPath}${start === -1 ? "?" : "&"}${added.join("&")}`;
}
