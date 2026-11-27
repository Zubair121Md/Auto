import type { AtsAdapter } from "./types.js";
import { fillMapped } from "./generic.js";

export const ashbyAdapter: AtsAdapter = {
  kind: "ashby",
  match: (url) => /ashbyhq\.com/i.test(url) || /jobs\.ashby/i.test(url),
  async openApplyForm(page) {
    const apply = page
      .locator('button:has-text("Apply"), a:has-text("Apply"), button:has-text("Apply for this Job")')
      .first();
    if ((await apply.count()) > 0) {
      await apply.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(1000);
    }
  },
  async fill(page, packet) {
    return fillMapped(page, packet, "ashby");
  },
};
