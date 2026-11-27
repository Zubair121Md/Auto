import type { AtsAdapter } from "./types.js";
import { fillMapped } from "./generic.js";

export const greenhouseAdapter: AtsAdapter = {
  kind: "greenhouse",
  match: (url) =>
    /greenhouse\.io/i.test(url) || /boards\.greenhouse/i.test(url) || /grnh\.se/i.test(url),
  async openApplyForm(page) {
    const apply = page
      .locator(
        'a:has-text("Apply"), button:has-text("Apply"), a:has-text("Apply for this job"), button:has-text("Apply for this job")'
      )
      .first();
    if ((await apply.count()) > 0) {
      await apply.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(800);
    }
  },
  async fill(page, packet) {
    // Greenhouse often uses first_name / last_name / email / phone
    return fillMapped(page, packet, "greenhouse");
  },
};
