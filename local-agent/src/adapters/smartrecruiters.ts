import type { AtsAdapter } from "./types.js";
import { fillMapped } from "./generic.js";

/**
 * SmartRecruiters apply assist (best-effort).
 */
export const smartrecruitersAdapter: AtsAdapter = {
  kind: "smartrecruiters",
  match: (url) =>
    /smartrecruiters\.com/i.test(url) ||
    /jobs\.smartrecruiters/i.test(url) ||
    /careers\.smartrecruiters/i.test(url),
  async openApplyForm(page) {
    const apply = page
      .locator(
        'button:has-text("Apply"), a:has-text("Apply"), button:has-text("I\'m interested"), a:has-text("I\'m interested")'
      )
      .first();
    if ((await apply.count()) > 0) {
      await apply.click({ timeout: 8000 }).catch(() => undefined);
      await page.waitForTimeout(1000);
    }
  },
  async fill(page, packet) {
    const result = await fillMapped(page, packet, "smartrecruiters");
    result.notes.push(
      "SmartRecruiters: complete remaining dropdowns/uploads yourself before submit."
    );
    return result;
  },
};
