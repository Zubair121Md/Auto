import type { AtsAdapter } from "./types.js";
import { fillMapped } from "./generic.js";
import { openApplyFormAndWait } from "./applyForm.js";

export const ashbyAdapter: AtsAdapter = {
  kind: "ashby",
  match: (url) => /ashbyhq\.com/i.test(url) || /jobs\.ashby/i.test(url),
  async openApplyForm(page) {
    const result = await openApplyFormAndWait(page);
    return result.page;
  },
  async fill(page, packet) {
    return fillMapped(page, packet, "ashby");
  },
};
