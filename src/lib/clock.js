export function createClock(now = () => Date.now()) {
  if (typeof now !== 'function') {
    throw new TypeError('now must be a function');
  }

  return Object.freeze({
    now() {
      const current = now();
      const timestamp = current instanceof Date ? current.getTime() : current;
      if (!Number.isFinite(timestamp)) {
        throw new TypeError('clock must return a valid time');
      }
      return timestamp;
    },
  });
}

export const systemClock = createClock();
