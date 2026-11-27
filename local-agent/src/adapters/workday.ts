import type { AtsAdapter } from "./types.js";
import { fillMapped } from "./generic.js";

/**
 * Workday apply assist (best-effort).
 * Many tenants use custom domains; login / CAPTCHA still require you.
 */
export const workdayAdapter: AtsAdapter = {
  kind: "workday",
  match: (url) =>
    /myworkdayjobs\.com/i.test(url) ||
    /workday\.com/i.test(url) ||
    /wd\d+\.myworkdayjobs/i.test(url),
  async openApplyForm(page) {
    const apply = page
      .locator(
        'a:has-text("Apply"), button:has-text("Apply"), button:has-text("Apply Manually"), a:has-text("Apply Manually")'
      )
      .first();
    if ((await apply.count()) > 0) {
      await apply.click({ timeout: 8000 }).catch(() => undefined);
      await page.waitForTimeout(1200);
    }
  },
  async fill(page, packet) {
    const result = await fillMapped(page, packet, "workday");
    result.notes.push(
      "Workday: pause for login/MFA if prompted; agent never stores Workday passwords."
    );
    return result;
  },
};
