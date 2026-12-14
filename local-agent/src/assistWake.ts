/** Instant wake so Help fill does not wait for the next poll tick. */
import type { DirectJob } from "./packetCache.js";

/** Returns true when a direct job was accepted (Chrome opens without a backend task). */
type WakeFn = (job?: DirectJob) => Promise<boolean>;

let wakeFn: WakeFn | null = null;
let pending = false;

export function registerAssistWake(fn: WakeFn) {
  wakeFn = fn;
  if (pending) {
    pending = false;
    void fn();
  }
}

export async function wakeAssist(job?: DirectJob): Promise<boolean> {
  if (wakeFn) return wakeFn(job);
  pending = true;
  return false;
}
