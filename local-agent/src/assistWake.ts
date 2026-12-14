/** Instant wake so Help fill does not wait for the next poll tick. */

type WakeFn = () => void;

let wakeFn: WakeFn | null = null;
let pending = false;

export function registerAssistWake(fn: WakeFn) {
  wakeFn = fn;
  if (pending) {
    pending = false;
    fn();
  }
}

export function wakeAssist() {
  if (wakeFn) wakeFn();
  else pending = true;
}
