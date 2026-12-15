/**
 * Workday multi-step apply fill (My Information → Experience → Questions →
 * Voluntary Disclosures → Review). Uses data-automation-id + listbox options.
 * Never auto-submits — Review pauses for the user.
 */
import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";
import { indiaLocalPhone, ruleAnswer } from "./fieldMapper.js";
import { bestOption } from "./fastFill.js";
import { choiceCandidates, heuristicAnswer } from "./smartAnswers.js";

export type WorkdayFillResult = { filled: string[]; notes: string[]; step: string };

function norm(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/** Current Workday wizard step title, or "". */
export async function workdayStepTitle(page: Page): Promise<string> {
  if (page.isClosed()) return "";
  const title = await page
    .evaluate(`(() => {
      var re = /my information|my experience|application questions|voluntary disclosures|self[- ]identify|review/i;
      var pick = function (els) {
        for (var i = 0; i < els.length; i++) {
          var t = (els[i].innerText || "").replace(/\\s+/g, " ").trim();
          if (re.test(t) && t.length < 80) return t;
        }
        return "";
      };
      return pick(document.querySelectorAll("h1,h2,h3,[data-automation-id='pageHeaderTitleText'],[data-automation-id='wizardHeaderTitle'],[role='heading']"))
        || pick(document.querySelectorAll("[data-automation-id*='progress'], [class*='progress']"));
    })()`)
    .catch(() => "");
  return typeof title === "string" ? title : "";
}

export async function isWorkdayReview(page: Page): Promise<boolean> {
  const t = await workdayStepTitle(page);
  return /\breview\b/i.test(t);
}

export function isWorkdayUrl(url: string): boolean {
  return /myworkdayjobs\.com|workdayjobs|wd\d+\.myworkdayjobs/i.test(url);
}

async function setNativeValue(page: Page, selector: string, value: string): Promise<boolean> {
  const loc = page.locator(selector).first();
  if (!(await loc.count().catch(() => 0))) return false;
  const cur = await loc.inputValue().catch(() => "");
  if (cur && cur.trim()) return false;
  try {
    await loc.click({ timeout: 1_500 });
    await loc.fill(value, { timeout: 2_000 });
    await loc.dispatchEvent("change").catch(() => undefined);
    await loc.dispatchEvent("blur").catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

type WdField = {
  aid: string;
  kind: "text" | "textarea" | "listbox" | "checkbox" | "radio" | "file";
  label: string;
  required: boolean;
  filled: boolean;
};

const SCAN = `(() => {
  var out = [];
  var clean = function (s) { return String(s || "").replace(/\\s+/g, " ").trim(); };
  var labelFor = function (el) {
    var t = clean(el.getAttribute("aria-label") || el.getAttribute("placeholder") || "");
    if (t) return t;
    var id = el.id;
    if (id) {
      var lab = document.querySelector('label[for="' + id.replace(/"/g, '\\\\"') + '"]');
      if (lab) return clean(lab.textContent);
    }
    var wrap = el.closest("[data-automation-id]") || el.parentElement;
    for (var i = 0; i < 4 && wrap; i++) {
      var lbl = wrap.querySelector("label, [data-automation-id$='Label'], legend, h3, h4");
      if (lbl) {
        var lt = clean(lbl.textContent);
        if (lt && lt.length < 120) return lt;
      }
      wrap = wrap.parentElement;
    }
    return clean(el.getAttribute("data-automation-id") || "");
  };
  document.querySelectorAll("input, textarea, select, [role='listbox'], [aria-haspopup='listbox'], button[aria-haspopup='listbox']").forEach(function (el) {
    var type = (el.type || "").toLowerCase();
    if (type === "hidden" || type === "submit" || type === "button" && el.getAttribute("aria-haspopup") !== "listbox") return;
    if (el.tagName === "BUTTON" && el.getAttribute("aria-haspopup") !== "listbox") return;
    var r = el.getBoundingClientRect();
    if (type !== "file" && (r.width < 2 || r.height < 2)) return;
    var aid = el.getAttribute("data-automation-id") || el.id || el.getAttribute("name") || "";
    var role = el.getAttribute("role") || "";
    var kind;
    if (el.tagName === "TEXTAREA") kind = "textarea";
    else if (el.tagName === "SELECT" || role === "listbox" || el.getAttribute("aria-haspopup") === "listbox") kind = "listbox";
    else if (type === "checkbox") kind = "checkbox";
    else if (type === "radio") kind = "radio";
    else if (type === "file") kind = "file";
    else kind = "text";
    var label = labelFor(el);
    var filled = false;
    if (kind === "checkbox" || kind === "radio") filled = !!el.checked;
    else if (kind === "file") filled = !!(el.files && el.files.length);
    else if (kind === "listbox") {
      var shown = clean(el.getAttribute("aria-label") || el.innerText || el.textContent || "");
      filled = !!(shown && !/select|choose|search/i.test(shown) && shown.length < 80);
      var sib = el.closest("[data-automation-id]") || el.parentElement;
      if (sib && sib.querySelector("[data-automation-id='promptLeafNode'], [data-automation-id='selectedItem']")) filled = true;
    } else filled = !!clean(el.value);
    out.push({
      aid: aid,
      kind: kind,
      label: label,
      required: el.required || el.getAttribute("aria-required") === "true" || /\\*/.test(label),
      filled: filled
    });
  });
  return out;
})()`;

function answerFor(label: string, aid: string, packet: ApplyPacket): string | null {
  const blob = `${label} ${aid}`;
  const t = norm(blob);
  const c = packet.candidate;
  const parts = (c.full_name || "").trim().split(/\s+/);

  if (/firstname|first[_-]?name|givenName|legalNameSection_firstName/i.test(aid) || /^first name/.test(t))
    return parts[0] || null;
  if (/lastname|last[_-]?name|familyName|legalNameSection_lastName/i.test(aid) || /^last name|^surname/.test(t))
    return parts.slice(1).join(" ") || null;
  if (/email/i.test(aid) || /\bemail\b/.test(t)) return c.email || null;
  if (/phone|mobile|tel/i.test(aid) || /\bphone\b|\bmobile\b/.test(t))
    return indiaLocalPhone(c.phone || "") || null;
  if (/linkedin/i.test(t) || /linkedin/i.test(aid)) return c.linkedin_url || null;
  if (/github|website|portfolio|url/i.test(t) && !/linkedin/.test(t))
    return c.github_url || c.linkedin_url || null;
  if (/\bcity\b/.test(t) || /city/i.test(aid)) return (c.city || "Bengaluru").split(",")[0];
  if (/address|street|line1/i.test(t) || /addressLine|address1/i.test(aid)) return "";
  if (/postal|zip/i.test(t)) return "";
  if (/state|province|region/i.test(t) && !/country/.test(t))
    return /bengaluru|bangalore/i.test(c.city || "") ? "Karnataka" : "Karnataka";

  const h = heuristicAnswer(blob, packet);
  if (h === "") return null;
  if (h && h !== "__CHECK__") return h;
  const r = ruleAnswer(blob, packet);
  return r?.value || null;
}

function candidates(label: string, value: string): string[] {
  const preset = choiceCandidates(label);
  if (preset) return preset;
  const out = [value];
  if (/india/i.test(value)) out.push("India", "IN");
  if (/bengaluru|bangalore/i.test(value)) out.push("Bengaluru", "Bangalore", "Karnataka");
  if (/vit|vellore/i.test(value))
    out.unshift("Vellore Institute of Technology"), out.push("VIT", "VIT University", "Other");
  if (/master|m\.?tech/i.test(value)) out.push("Master's Degree", "Master of Technology", "Master");
  if (/computer science/i.test(value)) out.push("Computer Science", "Computer Science and Engineering");
  if (/^no$/i.test(value)) out.push("No", "I do not", "Never", "I have not");
  if (/^yes$/i.test(value)) out.push("Yes", "I agree", "I acknowledge");
  if (/man|male/i.test(value)) out.push("Male", "Man");
  if (/asian|indian/i.test(value)) out.push("Asian", "Asian - Indian", "Indian", "South Asian");
  if (/linkedin/i.test(value)) out.push("LinkedIn", "Internet", "Company Website", "Job Board");
  if (/0-1|less than 1/i.test(value)) out.push("Less than 1 year", "0-1", "0 – 1", "0-2", "1");
  if (/not a protected veteran|not a veteran/i.test(value))
    out.push("I am not a protected veteran", "No", "Not a Veteran");
  if (/don't wish|prefer not|decline/i.test(value))
    out.push("I don't wish to answer", "I do not wish to answer", "Prefer not to say", "Decline to Answer");
  return [...new Set(out.filter(Boolean))];
}

async function readListOptions(page: Page): Promise<string[]> {
  const sels = [
    '[data-automation-id="promptOption"]',
    '[data-automation-id="menuItem"]',
    '[role="option"]',
    'li[role="option"]',
    'div[data-automation-id="promptOption"]',
  ];
  for (const s of sels) {
    const opts = await page
      .locator(s)
      .evaluateAll((els) =>
        els
          .map((e) => (e.textContent || "").replace(/\s+/g, " ").trim())
          .filter((t) => t && t.length < 200)
      )
      .catch(() => [] as string[]);
    if (opts.length) return opts;
  }
  return [];
}

async function pickListbox(
  page: Page,
  field: WdField,
  cands: string[]
): Promise<string | null> {
  const openers = [
    field.aid ? `[data-automation-id="${field.aid}"]` : "",
    field.aid ? `button[data-automation-id="${field.aid}"]` : "",
    field.aid ? `[id="${field.aid}"]` : "",
  ].filter(Boolean);

  let opened = false;
  for (const sel of openers) {
    const loc = page.locator(sel).first();
    if (!(await loc.count().catch(() => 0))) continue;
    try {
      await loc.scrollIntoViewIfNeeded().catch(() => undefined);
      await loc.click({ timeout: 2_000 });
      opened = true;
      break;
    } catch {
      /* next */
    }
  }
  if (!opened && field.label) {
    const byLabel = page.getByRole("button", { name: new RegExp(field.label.slice(0, 40), "i") }).first();
    if (await byLabel.count().catch(() => 0)) {
      await byLabel.click({ timeout: 2_000 }).catch(() => undefined);
      opened = true;
    }
  }
  if (!opened) return null;

  await page.waitForTimeout(200);
  let opts = await readListOptions(page);
  let idx = bestOption(opts, cands);

  // Type-ahead for long lists (school / country)
  if (idx < 0 && cands[0] && cands[0].length > 1) {
    const input = page
      .locator(
        'input[data-automation-id*="search"], input[placeholder*="Search" i], [role="listbox"] input, input[type="search"]'
      )
      .first();
    if (await input.count().catch(() => 0)) {
      for (const q of cands.slice(0, 2)) {
        await input.fill(q).catch(() => undefined);
        await page.waitForTimeout(400);
        opts = await readListOptions(page);
        idx = bestOption(opts, cands);
        if (idx >= 0) break;
      }
    }
  }

  if (idx < 0) {
    await page.keyboard.press("Escape").catch(() => undefined);
    return null;
  }

  const sels = [
    '[data-automation-id="promptOption"]',
    '[data-automation-id="menuItem"]',
    '[role="option"]',
  ];
  for (const s of sels) {
    const n = await page.locator(s).count().catch(() => 0);
    if (!n) continue;
    try {
      await page.locator(s).nth(idx).click({ timeout: 2_000 });
      return opts[idx];
    } catch {
      /* try next selector family */
    }
  }
  await page.keyboard.press("Escape").catch(() => undefined);
  return null;
}

async function fillEducation(page: Page, packet: ApplyPacket, filled: string[]): Promise<void> {
  const edu = packet.candidate.education?.[0];
  if (!edu) return;
  // Expand an education block if Workday shows Add
  const add = page
    .getByRole("button", { name: /add (another )?(education|school|degree)/i })
    .first();
  if (await add.isVisible().catch(() => false)) {
    const hasSchool = await page
      .locator("input, [role='listbox'], [aria-haspopup='listbox']")
      .evaluateAll((els) =>
        els.some((e) => /school|university|institution|degree/i.test(e.getAttribute("aria-label") || e.getAttribute("data-automation-id") || ""))
      )
      .catch(() => false);
    if (!hasSchool) await add.click({ timeout: 2_000 }).catch(() => undefined);
  }
  void edu;
  void filled;
}

async function fillExperience(page: Page, packet: ApplyPacket): Promise<string[]> {
  const filled: string[] = [];
  const exps = packet.candidate.experiences || [];
  if (!exps.length) return filled;
  const add = page.getByRole("button", { name: /add (another )?(work |job )?experience/i }).first();
  if (await add.isVisible().catch(() => false)) {
    const hasJob = await page
      .locator("input, textarea")
      .evaluateAll((els) =>
        els.some((e) => /job title|company|employer|organization/i.test(e.getAttribute("aria-label") || ""))
      )
      .catch(() => false);
    if (!hasJob) await add.click({ timeout: 2_000 }).catch(() => undefined);
  }
  const first = exps[0] as Record<string, unknown>;
  const title = String(first.job_title || first.title || "");
  const org = String(first.organization || first.company || "");
  if (title) {
    const ok = await setNativeValue(
      page,
      'input[aria-label*="Job Title" i], input[data-automation-id*="jobTitle" i], input[data-automation-id*="JobTitle" i]',
      title
    );
    if (ok) filled.push(`job_title=${title}`);
  }
  if (org) {
    const ok = await setNativeValue(
      page,
      'input[aria-label*="Company" i], input[aria-label*="Employer" i], input[data-automation-id*="company" i], input[data-automation-id*="Company" i]',
      org
    );
    if (ok) filled.push(`company=${org}`);
  }
  return filled;
}

/** Click Workday "Autofill with Resume" when present (after resume upload). */
async function tryAutofillResume(page: Page): Promise<boolean> {
  const btn = page.getByRole("button", { name: /autofill with resume|use my (last )?resume|parse resume/i }).first();
  if (!(await btn.isVisible().catch(() => false))) return false;
  await btn.click({ timeout: 3_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  return true;
}

export async function workdayFill(page: Page, packet: ApplyPacket): Promise<WorkdayFillResult> {
  const filled: string[] = [];
  const notes: string[] = [];
  if (page.isClosed()) return { filled, notes, step: "" };

  const step = await workdayStepTitle(page);
  if (/\breview\b/i.test(step)) {
    notes.push("review step — no edits, waiting for you to Submit");
    return { filled, notes, step };
  }

  await tryAutofillResume(page);

  if (/my experience/i.test(step)) {
    filled.push(...(await fillExperience(page, packet)));
    await fillEducation(page, packet, filled);
  }

  const fields = (await page.evaluate(SCAN)) as WdField[];
  for (const f of fields) {
    if (f.filled || f.kind === "file") continue;
    const blob = `${f.label} ${f.aid}`;
    const preset = f.kind === "listbox" || f.kind === "checkbox" || f.kind === "radio"
      ? choiceCandidates(blob)
      : null;

    if (f.kind === "checkbox") {
      const h = heuristicAnswer(blob, packet);
      if (h === "__CHECK__" || (preset && /yes|acknowledge|agree/i.test(preset[0]))) {
        const sel = f.aid
          ? `[data-automation-id="${f.aid}"], #${CSS.escape(f.aid)}`
          : `input[type=checkbox][aria-label*="${f.label.slice(0, 30)}" i]`;
        await page
          .locator(sel)
          .first()
          .check({ force: true, timeout: 2_000 })
          .then(() => filled.push(`check:${f.label.slice(0, 40)}`))
          .catch(() => undefined);
      }
      continue;
    }

    if (f.kind === "radio") continue; // handled via group listbox-style below

    const value = preset ? preset[0] : answerFor(f.label, f.aid, packet);
    if (!value) continue;

    const short = (f.label || f.aid).slice(0, 40);
    if (f.kind === "listbox") {
      const got = await pickListbox(page, f, candidates(blob, value));
      if (got) filled.push(`${short}=${got}`);
      else notes.push(`no option for ${short} ≈ ${value}`);
      continue;
    }

    const selectors = [
      f.aid ? `[data-automation-id="${f.aid}"]` : "",
      f.aid ? `#${CSS.escape(f.aid)}` : "",
      f.label ? `input[aria-label="${f.label}"], textarea[aria-label="${f.label}"]` : "",
    ].filter(Boolean);

    let ok = false;
    for (const sel of selectors) {
      ok = await setNativeValue(page, sel, value);
      if (ok) break;
    }
    if (ok) filled.push(`${short}=${value.slice(0, 40)}`);
  }

  // Radio groups: pick by question legend / group label
  const radios = fields.filter((f) => f.kind === "radio" && !f.filled);
  const byGroup = new Map<string, WdField[]>();
  for (const r of radios) {
    const g = r.label || r.aid;
    byGroup.set(g, [...(byGroup.get(g) || []), r]);
  }
  for (const [q, members] of byGroup) {
    const preset = choiceCandidates(q) || (() => {
      const h = heuristicAnswer(q, packet);
      return h && h !== "__CHECK__" ? [h] : null;
    })();
    if (!preset) continue;
    const idx = bestOption(
      members.map((m) => m.label),
      preset
    );
    if (idx < 0) continue;
    const m = members[idx];
    const sel = m.aid ? `[data-automation-id="${m.aid}"]` : `input[type=radio][aria-label="${m.label}"]`;
    await page
      .locator(sel)
      .first()
      .check({ force: true, timeout: 2_000 })
      .then(() => filled.push(`${q.slice(0, 30)}=${m.label.slice(0, 40)}`))
      .catch(() => undefined);
  }

  return { filled, notes, step };
}
