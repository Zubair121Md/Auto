import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";
import { detectFields } from "../form/fieldDetector.js";
import { mapFieldsToValues } from "../form/fieldMapper.js";
import type { AtsAdapter, FillResult } from "./types.js";

function cssEscape(value: string): string {
  return value.replace(/([ !"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, "\\$1");
}

async function fillMapped(page: Page, packet: ApplyPacket, ats: FillResult["ats"]): Promise<FillResult> {
  const fields = await detectFields(page);
  const mapped = mapFieldsToValues(fields, packet);
  const filled: string[] = [];
  const notes: string[] = [];

  for (const item of mapped) {
    const f = item.field;
    try {
      let locator;
      if (f.id) locator = page.locator(`#${cssEscape(f.id)}`);
      else if (f.name) locator = page.locator(`[name="${f.name.replace(/"/g, '\\"')}"]`).first();
      else locator = page.locator(`${f.tag}:visible`).nth(f.index);

      const current = await locator.inputValue().catch(() => "");
      if (current?.trim()) {
        notes.push(`skip ${item.key} (already set)`);
        continue;
      }
      await locator.fill(item.value);
      filled.push(`${item.key}:${f.label || f.name || f.id || f.index}`);
    } catch (err) {
      notes.push(`fail ${item.key}: ${String(err).slice(0, 80)}`);
    }
  }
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
