/** Ensure only one assist browser runs at a time (avoids about:blank + closed pages). */

let chain: Promise<void> = Promise.resolve();

export async function withAssistLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = chain;
  chain = chain.then(() => gate);
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}
