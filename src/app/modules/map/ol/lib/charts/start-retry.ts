/** How long a chart list that could not be started waits before it is tried again, doubled up to the most. */
export const START_RETRY_MS = 30_000;
export const START_RETRY_MAX_MS = 300_000;

/**
 * Starts a chart's list again after it failed, so a provider that was down
 * for a moment draws again once it is back.
 */
export class StartRetry {
  private timer?: ReturnType<typeof setTimeout>;
  private failures = 0;

  failed(again: () => void) {
    this.cancel();
    const delay = Math.min(
      START_RETRY_MS * 2 ** this.failures++,
      START_RETRY_MAX_MS
    );
    this.timer = setTimeout(() => {
      this.timer = undefined;
      again();
    }, delay);
  }

  /** As `failed`, but a failure while a retry is due waits for that one. */
  failedInRound(again: () => void) {
    if (!this.timer) {
      this.failed(again);
    }
  }

  started() {
    this.failures = 0;
  }

  cancel() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** For a list at another URL, which starts with the shortest wait. */
  reset() {
    this.cancel();
    this.failures = 0;
  }
}
