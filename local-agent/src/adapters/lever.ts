import type { AtsAdapter } from "./types.js";
import { fillMapped } from "./generic.js";
import { openApplyFormAndWait } from "./applyForm.js";

export const leverAdapter: AtsAdapter = {
  kind: "lever",
  match: (url) => /jobs\.lever\.co/i.test(url) || /lever\.co\//i.test(url),
  async openApplyForm(page) {
    await openApplyFormAndWait(page);
  },
  async fill(page, packet) {
    return fillMapped(page, packet, "lever");
  },
};
