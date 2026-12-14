import type { AtsAdapter } from "./types.js";
import { fillMapped } from "./generic.js";
import { openApplyFormAndWait, pageLooksLikeApplyForm } from "./applyForm.js";

export const greenhouseAdapter: AtsAdapter = {
  kind: "greenhouse",
  match: (url) =>
    /greenhouse\.io/i.test(url) ||
    /job-boards\.greenhouse/i.test(url) ||
    /grnh\.se/i.test(url) ||
    /[?&]gh_jid=\d+/i.test(url),
  async openApplyForm(page) {
    let result = await openApplyFormAndWait(page);
    if (!result.opened) {
      const base = page.url().split("#")[0];
      if (/greenhouse|grnh\.se/i.test(base)) {
        await page.goto(`${base}#app`, { waitUntil: "domcontentloaded" }).catch(() => undefined);
        await page.waitForTimeout(1000);
        if (!(await pageLooksLikeApplyForm(page))) {
          result = await openApplyFormAndWait(page);
        }
      }
    }
    return result.page;
  },
  async fill(page, packet) {
    return fillMapped(page, packet, "greenhouse");
  },
};
