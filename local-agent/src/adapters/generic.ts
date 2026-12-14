import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";
import { fastFill } from "../form/fastFill.js";
import type { AtsAdapter, FillResult } from "./types.js";

async function fillMapped(page: Page, packet: ApplyPacket, ats: FillResult["ats"]): Promise<FillResult> {
  const { filled, notes } = await fastFill(page, packet);
  return { ats, filled, notes };
}

export const genericAdapter: AtsAdapter = {
  kind: "generic",
  match: () => true,
  async openApplyForm(page) {
    const { openApplyFormAndWait } = await import("./applyForm.js");
    await openApplyFormAndWait(page);
  },
  async fill(page, packet) {
    return fillMapped(page, packet, "generic");
  },
};

export { fillMapped };
