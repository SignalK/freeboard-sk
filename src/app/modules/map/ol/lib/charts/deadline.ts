/**
 * How long a chart provider's S-100 runtime module may take to load, in the
 * page and in the workers. A load that never settles would otherwise be
 * shared by every later request for the same runtime.
 */
export const RUNTIME_LOAD_TIMEOUT_MS = 30000;

/** `promise`, or `timedOut()` as its failure once `ms` have passed without it settling. */
export function within<T>(
  promise: Promise<T>,
  ms: number,
  timedOut: () => Error
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timedOut()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** How long a chart's cell or dataset list may take to arrive whole. */
export const LIST_READ_TIMEOUT_MS = 30000;

/**
 * A chart's list, and the URL it was read from in the end, after any
 * redirect; a list that does not arrive in time is given up on, so the
 * chart withdraws what it showed and tries again.
 */
export function readList<T>(
  url: string,
  what: string
): Promise<{ list: T; url: string }> {
  const controller = new AbortController();
  return within(
    (async () => {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`${what}: HTTP ${res.status}`);
      }
      return { list: (await res.json()) as T, url: res.url || url };
    })(),
    LIST_READ_TIMEOUT_MS,
    () => {
      controller.abort();
      return new Error(
        `${what}: no answer in ${LIST_READ_TIMEOUT_MS / 1000} s`
      );
    }
  );
}
