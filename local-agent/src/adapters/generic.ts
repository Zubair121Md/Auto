import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";
import { detectFields } from "../form/fieldDetector.js";
import { mapFieldsToValues } from "../form/fieldMapper.js";
import { indiaLocalPhone } from "../form/fieldMapper.js";
import { clickChoiceByLabel, fillChoiceControl, fillReactInput } from "../form/reactFill.js";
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
  if (/^india$/i.test(v)) out.push("India", "IN", "India (+91)", "+91", "Republic of India");
  if (/linkedin/i.test(v)) out.push("LinkedIn", "Linkedin");
  if (/^no$/i.test(v)) out.push("No", "I do not", "Will not require");
  if (/0-1|0 – 1/i.test(v)) out.push("0-1", "0 – 1", "Less than 1", "0-2", "Entry level");
  if (/not applicable|n\/a/i.test(v)) out.push("Not applicable", "N/A", "NA", "None of the above", "Does not apply");
  if (/asia/i.test(v)) out.push("Asia", "India", "South Asia", "APAC", "Asia Pacific");
  if (/yes/i.test(v)) out.push("Yes", "I understand", "I agree", "Agree");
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

      const role = (await locator.getAttribute("role").catch(() => "")) || "";
      const cls = (await locator.getAttribute("class").catch(() => "")) || "";
      const wantsChoice =
        f.tag === "select" ||
        role === "combobox" ||
        cls.includes("select__input") ||
        /select|dropdown|how did you hear|right to work|school|degree|discipline|office|region|sponsorship|immigration|years|country|month|hear about|recording/i.test(
          `${f.label} ${f.name} ${f.id}`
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

  // Legacy catch-alls — always force core identity (React often clears soft fills)
  const c = packet.candidate;
  const first = (c.full_name || "").split(/\s+/)[0] || "";
  const last = (c.full_name || "").trim().split(/\s+/).slice(1).join(" ");
  const phoneLocal = indiaLocalPhone(c.phone || "");
  const legacy: [string, string, string, boolean][] = [
    ["first_name", 'input[name="first_name"], #first_name, input[autocomplete="given-name"]', first, true],
    ["last_name", 'input[name="last_name"], #last_name, input[autocomplete="family-name"]', last, true],
    ["email", 'input[type="email"], input[name="email"], input[autocomplete="email"]', c.email || "", true],
    ["phone", 'input[type="tel"], input[name="phone"], input[autocomplete="tel"], #phone', phoneLocal, true],
    ["linkedin", 'input[name*="linkedin" i], input[id*="linkedin" i]', c.linkedin_url || "", false],
  ];
  for (const [key, sel, value, force] of legacy) {
    if (!value?.trim()) continue;
    const loc = page.locator(sel).first();
    if ((await loc.count()) === 0) continue;
    const current = await loc.inputValue().catch(() => "");
    if (!force && current?.trim()) continue;
    // Rewrite oversized / wrong phone
    if (key === "phone" && current && (current.replace(/\D/g, "").length > 10 || current.includes("+91"))) {
      await fillReactInput(loc, phoneLocal);
      filled.push(`${key}:normalized`);
      continue;
    }
    if (current?.trim() === value.trim()) continue;
    if (await fillReactInput(loc, value)) filled.push(`${key}:legacy`);
  }

  // Phone country dial → India (+91) when present as select/combobox
  const phoneCountry = page.locator(
    'select[name*="country" i], select[id*="country" i], [aria-label*="Country" i], [aria-label*="country code" i]'
  ).first();
  if ((await phoneCountry.count()) > 0) {
    const got = await fillChoiceControl(page, phoneCountry, ["India", "+91", "IN", "India (+91)"]);
    if (got) filled.push(`phone_country:${got}`);
  }

  // Preferred office / privacy / recording as radio or checkbox by label
  const bangalore = await clickChoiceByLabel(page, ["Bangalore", "Bengaluru"]);
  if (bangalore) filled.push(`office:${bangalore}`);

  const privacy = page.getByLabel(/privacy notice|i confirm that i have read/i).first();
  if ((await privacy.count()) > 0) {
    await privacy.check({ force: true }).catch(() => privacy.click({ force: true }));
    filled.push("privacy:checked");
  }

  // Label-driven required leftovers (Squarepoint custom questions)
  const byLabel: [RegExp, string[]][] = [
    [/immigration status/i, ["Not applicable", "N/A", "None of the above", "Does not apply"]],
    [/work sponsorship/i, ["No", "I do not", "Will not"]],
    [/region you are currently located/i, ["Asia", "India", "South Asia", "APAC"]],
    [/audio or video recording|legal compliance/i, ["Yes", "I understand", "Agree"]],
    [/how did you hear/i, ["LinkedIn", "Company website"]],
    [/school/i, ["VIT Chennai", "VIT", "Vellore Institute"]],
    [/degree/i, ["Integrated M.Tech", "Master", "M.Tech", "MTech"]],
  ];
  for (const [re, opts] of byLabel) {
    const el = page.getByLabel(re).first();
    if ((await el.count().catch(() => 0)) === 0) continue;
    const tag = await el.evaluate(`(e) => (e.tagName || "").toLowerCase()`).catch(() => "");
    if (tag === "select" || (await el.getAttribute("role")) === "combobox") {
      const got = await fillChoiceControl(page, el, opts);
      if (got) filled.push(`label:${got}`);
    } else if (tag === "input" || tag === "textarea") {
      const cur = await el.inputValue().catch(() => "");
      if (!cur?.trim()) {
        const h = heuristicAnswer(re.source, packet) || opts[0];
        if (h && (await fillReactInput(el, h))) filled.push(`label-text:${re.source.slice(0, 24)}`);
      }
    }
  }

  // Research focus / GPA by heuristic text search on empty inputs
  const research = page.getByLabel(/primary focus|research\/work/i).first();
  if ((await research.count()) > 0) {
    const cur = await research.inputValue().catch(() => "");
    if (!cur?.trim()) {
      await fillReactInput(research, "Data Analytics / Python / Applied ML");
      filled.push("research:focus");
    }
  }
  const gpa = page.getByLabel(/grade point|gpa/i).first();
  if ((await gpa.count()) > 0) {
    const cur = await gpa.inputValue().catch(() => "");
    if (!cur?.trim()) {
      await fillReactInput(gpa, "7.78/10");
      filled.push("gpa:7.78/10");
    }
  }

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
