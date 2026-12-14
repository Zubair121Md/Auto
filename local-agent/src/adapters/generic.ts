import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";
import { detectFields } from "../form/fieldDetector.js";
import { mapFieldsToValues } from "../form/fieldMapper.js";
import { fillChoiceControl, fillReactInput } from "../form/reactFill.js";
import { heuristicAnswer } from "../form/smartAnswers.js";
import type { AtsAdapter, FillResult } from "./types.js";

function cssEscape(value: string): string {
  return value.replace(/([ !"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, "\\$1");
}

function fieldLocator(page: Page, f: { id: string; name: string; tag: string; index: number }) {
  if (f.id) return page.locator(`#${cssEscape(f.id)}`);
  if (f.name) return page.locator(`[name="${f.name.replace(/"/g, '\\"')}"]`).first();
  return page.locator(`${f.tag}:visible`).nth(f.index);
}

function candidatesFor(value: string): string[] {
  const v = value.trim();
  if (!v) return [];
  const out = [v];
  if (/bangalore|bengaluru/i.test(v)) out.push("Bangalore", "Bengaluru", "Bangalore, India", "Bengaluru, India");
  if (/^india$/i.test(v)) out.push("India", "IN", "Republic of India");
  if (/linkedin/i.test(v)) out.push("LinkedIn", "Linkedin");
  if (/^no$/i.test(v)) out.push("No", "I do not", "Will not require");
  if (/0-1|0 – 1/i.test(v)) out.push("0-1", "0 – 1", "Less than 1", "0-2", "Entry level");
  return [...new Set(out)];
}

async function fillMapped(page: Page, packet: ApplyPacket, ats: FillResult["ats"]): Promise<FillResult> {
  const fields = await detectFields(page, 120);
  const mapped = mapFieldsToValues(fields, packet);
  const filled: string[] = [];
  const notes: string[] = [];

  for (const item of mapped) {
    const f = item.field;
    const locator = fieldLocator(page, f);
    try {
      if (item.value === "__CHECK__" || f.type === "checkbox") {
        const checked = await locator.isChecked().catch(() => false);
        if (!checked) {
          await locator.check({ force: true }).catch(async () => {
            await locator.click({ force: true });
          });
          filled.push(`check:${f.label || f.name || f.id}`);
        }
        continue;
      }

      const wantsChoice =
        f.tag === "select" ||
        (await locator.getAttribute("role").catch(() => "")) === "combobox" ||
        /select|dropdown|how did you hear|right to work|school|degree|discipline|office|region|sponsorship|immigration|years/i.test(
          `${f.label} ${f.name}`
        );

      if (wantsChoice && f.tag !== "textarea") {
        const got = await fillChoiceControl(page, locator, candidatesFor(item.value));
        if (got) {
          filled.push(`${item.key}:${got}`);
        } else {
          notes.push(`no option for ${item.key}≈${item.value}`);
        }
        continue;
      }

      const current = await locator.inputValue().catch(() => "");
      if (current?.trim() && item.key !== "country") {
        notes.push(`skip ${item.key} (already set)`);
        continue;
      }
      const ok = await fillReactInput(locator, item.value);
      if (ok) filled.push(`${item.key}:${f.label || f.name || f.id || f.index}`);
      else notes.push(`fail ${item.key}: empty after fill`);
    } catch (err) {
      notes.push(`fail ${item.key}: ${String(err).slice(0, 80)}`);
    }
  }

  // Second pass — leftover empties via heuristics + open/click
  try {
    const leftover = await detectFields(page, 120);
    for (const f of leftover) {
      if (f.type === "file") continue;
      const blob = `${f.label} ${f.name} ${f.placeholder}`;
      if (/candidate comments|additional (info|comments)|anything else/i.test(blob)) {
        // Never dump KB into comments
        continue;
      }

      if (f.type === "checkbox") {
        if (/privacy|agree|confirm|notice|i confirm/i.test(f.label)) {
          const loc = fieldLocator(page, f);
          if (!(await loc.isChecked().catch(() => false))) {
            await loc.check({ force: true }).catch(() => loc.click({ force: true }));
            filled.push(`check:${f.label.slice(0, 40)}`);
          }
        }
        continue;
      }

      const loc = fieldLocator(page, f);
      const current = await loc.inputValue().catch(() => "");
      if (current?.trim() && f.tag !== "select") continue;

      let options: string[] | undefined;
      if (f.tag === "select") {
        options = await loc.locator("option").allInnerTexts().catch(() => []);
      }
      const answer = heuristicAnswer(blob, packet, options);
      if (!answer || answer === "__CHECK__") {
        if (answer === "__CHECK__") {
          await loc.check({ force: true }).catch(() => loc.click({ force: true }));
          filled.push(`check:${f.label.slice(0, 40)}`);
        }
        continue;
      }

      if (f.tag === "select" || (await loc.getAttribute("role")) === "combobox") {
        const got = await fillChoiceControl(page, loc, candidatesFor(answer));
        if (got) filled.push(`select:${f.label.slice(0, 40)}=${got}`);
        else notes.push(`no option leftover:${f.label.slice(0, 40)}`);
        continue;
      }

      if (await fillReactInput(loc, answer)) {
        filled.push(`text:${f.label.slice(0, 40)}`);
      }
    }
  } catch (err) {
    notes.push(`pass2: ${String(err).slice(0, 80)}`);
  }

  // Legacy catch-alls with React setter
  const c = packet.candidate;
  const first = (c.full_name || "").split(/\s+/)[0] || "";
  const last = (c.full_name || "").trim().split(/\s+/).slice(1).join(" ");
  const legacy: [string, string, string][] = [
    ["first_name", 'input[name="first_name"], #first_name, input[autocomplete="given-name"]', first],
    ["last_name", 'input[name="last_name"], #last_name, input[autocomplete="family-name"]', last],
    ["email", 'input[type="email"], input[name="email"], input[autocomplete="email"]', c.email || ""],
    ["phone", 'input[type="tel"], input[name="phone"], input[autocomplete="tel"]', c.phone || ""],
    ["linkedin", 'input[name*="linkedin" i], input[id*="linkedin" i]', c.linkedin_url || ""],
  ];
  for (const [key, sel, value] of legacy) {
    if (!value?.trim()) continue;
    if (filled.some((x) => x.startsWith(`${key}:`))) continue;
    const loc = page.locator(sel).first();
    if ((await loc.count()) === 0) continue;
    const current = await loc.inputValue().catch(() => "");
    if (current?.trim()) continue;
    if (await fillReactInput(loc, value)) filled.push(`${key}:legacy`);
  }

  // Blur to trigger Greenhouse HTML5 / React validators
  await page.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => undefined);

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
