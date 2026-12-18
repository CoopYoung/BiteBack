/**
 * Run `task` immediately. Calls that arrive while it is in flight collapse
 * into one trailing run after it settles, so a burst does not start one
 * task per call. A single call still starts on its own.
 */
export function coalesceAsync(task: () => Promise<unknown>): () => void {
  let inFlight = false;
  let pending = false;

  const start = (): void => {
    if (inFlight) {
      pending = true;
      return;
    }

    inFlight = true;
    pending = false;

    void Promise.resolve()
      .then(task)
      .then(
        () => undefined,
        () => undefined
      )
      .finally(() => {
        inFlight = false;
        if (pending) {
          pending = false;
          start();
        }
      });
  };

  return start;
}
