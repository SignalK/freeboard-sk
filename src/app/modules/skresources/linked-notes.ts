/** The resource an href points at, e.g. `waypoints/<id>`. Read the way the
 * server's own notes provider does: by the last two parts of the path, with a
 * bare id meaning a region. */
function linkTarget(href: unknown): string | undefined {
  if (typeof href !== 'string') {
    return undefined;
  }
  const parts = href.split('/');
  const id = parts.pop();
  const collection = parts.length ? parts.pop() : 'regions';
  return id && collection ? `${collection}/${id}` : undefined;
}

/**
 * Whether a note's `href` links it to the resource at `resourceHref`. Asking
 * the server for a resource's notes isn't enough to know: each notes provider
 * does its own filtering, and a plugin can ignore the query.
 */
export function isNoteLinkedTo(href: unknown, resourceHref: string): boolean {
  const target = linkTarget(href);
  return target !== undefined && target === linkTarget(resourceHref);
}
