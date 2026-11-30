const EXACT_ROOTS = new Set(["/", "/admin", "/staff", "/komting"]);

function normalizePath(value: string): string {
  return value.split(/[?#]/, 1)[0]!.replace(/\/+$/, "") || "/";
}

/** UI highlighting only; never used to authorize a route. Returns at most one winner. */
export function getActiveNavIndex(
  items: readonly { href: string }[],
  pathname: string | null | undefined
): number {
  if (!pathname) return -1;
  const currentPath = normalizePath(pathname);
  let activeIndex = -1;
  let longestMatch = -1;

  items.forEach((item, index) => {
    if (!item.href.startsWith("/") || item.href.startsWith("//")) return;
    const itemPath = normalizePath(item.href);
    const matches =
      currentPath === itemPath ||
      (!EXACT_ROOTS.has(itemPath) && currentPath.startsWith(`${itemPath}/`));
    // A tie retains the first item, including hrefs differing only in query/trailing slash.
    if (matches && itemPath.length > longestMatch) {
      activeIndex = index;
      longestMatch = itemPath.length;
    }
  });

  return activeIndex;
}
