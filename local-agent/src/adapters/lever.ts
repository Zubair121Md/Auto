import type { AtsAdapter } from "./types.js";
import { fillMapped } from "./generic.js";

export const leverAdapter: AtsAdapter = {
  kind: "lever",
  match: (url) => /jobs\.lever\.co/i.test(url) || /lever\.co\//i.test(url),
  async openApplyForm(page) {
    const apply = page
      .locator(
        'a.postings-btn:has-text("Apply"), a:has-text("Apply for this job"), button:has-text("Apply")'
      )
      .first();
    if ((await apply.count()) > 0) {
      await apply.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(800);
    }
  },
  async fill(page, packet) {
    return fillMapped(page, packet, "lever");
  },
};
