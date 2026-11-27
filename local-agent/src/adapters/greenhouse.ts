import type { AtsAdapter } from "./types.js";
import { fillMapped } from "./generic.js";
import { openApplyFormAndWait, pageLooksLikeApplyForm } from "./applyForm.js";

export const greenhouseAdapter: AtsAdapter = {
  kind: "greenhouse",
  match: (url) =>
    /greenhouse\.io/i.test(url) || /boards\.greenhouse/i.test(url) || /grnh\.se/i.test(url),
  async openApplyForm(page) {
    let ok = await openApplyFormAndWait(page);
    if (!ok) {
      const base = page.url().split("#")[0];
      if (/greenhouse|grnh\.se/i.test(base)) {
        await page.goto(`${base}#app`, { waitUntil: "domcontentloaded" }).catch(() => undefined);
        await page.waitForTimeout(1000);
        ok = await pageLooksLikeApplyForm(page);
        if (!ok) await openApplyFormAndWait(page);
      }
    }
  },
  async fill(page, packet) {
    return fillMapped(page, packet, "greenhouse");
  },
};
