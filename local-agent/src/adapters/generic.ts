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

      const wanted =
        item.key === "city" && /bangalore|bengaluru/i.test(item.value)
          ? /(bangalore|bengaluru).*india/i
          : new RegExp(`^\\s*${item.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");

      if (f.tag === "select") {
        const current = await locator.inputValue().catch(() => "");
        if (current?.trim() && item.key !== "country") {
          notes.push(`skip ${item.key} (already set)`);
          continue;
        }
        const options = await locator.locator("option").allInnerTexts();
        const index = options.findIndex((o) => wanted.test(o));
        if (index < 0) {
          notes.push(`no option for ${item.key}`);
          continue;
        }
        await locator.selectOption({ index });
        filled.push(`${item.key}:${f.label || f.name || f.id || f.index}`);
        continue;
      }

      // Searchable dropdowns need an option clicked, not only typed text
      if ((await locator.getAttribute("role")) === "combobox") {
        await locator.fill(item.key === "city" ? item.value.split(",")[0] : item.value);
        const option = page.getByRole("option", { name: wanted }).first();
        try {
          await option.click({ timeout: 4000 });
          filled.push(`${item.key}:${f.label || f.name || f.id || f.index}`);
        } catch {
          await locator.fill("");
          notes.push(`no option for ${item.key}`);
        }
        continue;
      }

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

  // Legacy catch-alls for common ATS name attributes
  const c = packet.candidate;
  const legacy: [string, string, string][] = [
    ["first_name", 'input[name="first_name"], #first_name, input[autocomplete="given-name"]', (c.full_name || "").split(/\s+/)[0] || ""],
    ["last_name", 'input[name="last_name"], #last_name, input[autocomplete="family-name"]', (c.full_name || "").trim().split(/\s+/).slice(1).join(" ")],
    ["email", 'input[type="email"], input[name="email"], input[autocomplete="email"]', c.email || ""],
    ["phone", 'input[type="tel"], input[name="phone"], input[autocomplete="tel"]', c.phone || ""],
    ["linkedin", 'input[name*="linkedin" i], input[id*="linkedin" i]', c.linkedin_url || ""],
  ];
  for (const [key, sel, value] of legacy) {
    if (!value?.trim()) continue;
    if (filled.some((f) => f.startsWith(`${key}:`))) continue;
    const loc = page.locator(sel).first();
    if ((await loc.count()) === 0) continue;
    try {
      const current = await loc.inputValue().catch(() => "");
      if (current?.trim()) continue;
      await loc.fill(value);
      filled.push(`${key}:legacy`);
    } catch {
      /* ignore */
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
