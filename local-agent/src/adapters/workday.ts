import type { AtsAdapter } from "./types.js";
import { fillMapped } from "./generic.js";
import { openApplyFormAndWait } from "./applyForm.js";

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
    await openApplyFormAndWait(page);
  },
  async fill(page, packet) {
    const result = await fillMapped(page, packet, "workday");
    result.notes.push(
      "Workday: pause for login/MFA if prompted; agent never stores Workday passwords."
    );
    return result;
  },
};
