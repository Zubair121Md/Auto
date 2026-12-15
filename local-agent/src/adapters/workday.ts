import type { AtsAdapter } from "./types.js";
import { openApplyFormAndWait } from "./applyForm.js";
import { workdayFill, isWorkdayReview } from "../form/workdayFill.js";
import { fastFill } from "../form/fastFill.js";

/**
 * Workday apply assist — walks the 6-step wizard:
 * My Information → My Experience → Application Questions (1/2, 2/2)
 * → Voluntary Disclosures → Review (pause; never auto-submit).
 */
export const workdayAdapter: AtsAdapter = {
  kind: "workday",
  match: (url) =>
    /myworkdayjobs\.com/i.test(url) ||
    /workday\.com\/.*\/job/i.test(url) ||
    /wd\d+\.myworkdayjobs/i.test(url),
  async openApplyForm(page) {
    await openApplyFormAndWait(page);
  },
  async fill(page, packet) {
    if (await isWorkdayReview(page)) {
      return {
        ats: "workday",
        filled: [],
        notes: ["On Review — check answers, then Submit yourself"],
      };
    }
    const wd = await workdayFill(page, packet);
    // Also run generic scan for plain inputs Workday still renders as HTML.
    const generic = await fastFill(page, packet);
    const filled = [...new Set([...wd.filled, ...generic.filled])];
    const notes = [
      ...(wd.step ? [`step:${wd.step}`] : []),
      ...wd.notes,
      ...generic.notes,
      "Workday: pause for login/MFA if prompted; agent never stores Workday passwords.",
    ];
    return { ats: "workday", filled, notes };
  },
};
