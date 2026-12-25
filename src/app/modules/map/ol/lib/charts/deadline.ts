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
/** How long a cell or dataset file may take to arrive whole, on a slow link too. */
export const FILE_READ_TIMEOUT_MS = 300000;

/**
 * `read(response)` of `url`, given up on and its request aborted once `ms`
 * have passed, so a download that never ends does not hold its chart up
 * for good.
 */
export function fetchWithin<T>(
  url: string,
  ms: number,
  what: string,
  read: (res: Response) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  return within(
    (async () => read(await fetch(url, { signal: controller.signal })))(),
    ms,
    () => {
      controller.abort();
      return new Error(`${what}: no answer in ${ms / 1000} s`);
    }
  );
}

/** The body of `res`, or its status as the failure. */
export async function bytesOf(
  res: Response,
  what: string
): Promise<Uint8Array<ArrayBuffer>> {
  if (!res.ok) {
    throw new Error(`${what}: HTTP ${res.status}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * A chart's list, and the URL it was read from in the end, after any
 * redirect; a list that does not arrive in time is given up on, so the
 * chart withdraws what it showed and tries again.
 */
export function readList<T>(
  url: string,
  what: string
): Promise<{ list: T; url: string }> {
  return fetchWithin(url, LIST_READ_TIMEOUT_MS, what, async (res) => {
    if (!res.ok) {
      throw new Error(`${what}: HTTP ${res.status}`);
    }
    return { list: (await res.json()) as T, url: res.url || url };
  });
}
