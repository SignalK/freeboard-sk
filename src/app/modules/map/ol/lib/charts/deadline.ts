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
