import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";
import type { AtsAdapter } from "../adapters/types.js";
import { openApplyFormAndWait, pageLooksLikeApplyForm } from "../adapters/applyForm.js";
import { handleOpenQuestions } from "./formFiller.js";
import { missingRequired } from "./requiredCheck.js";

export type WizardResult = {
  filled: string[];
  notes: string[];
  manualAnswers: { question: string; answer: string }[];
  steps: number;
  paused_at: "submit" | "blocked" | "no_form";
  form_opened: boolean;
  /** Page the wizard ended on (may be a popup). */
  activePage?: Page;
  message: string;
};

const MAX_STEPS = 10;

const NEXT_SELECTORS = [
  'button:has-text("Next")',
  'button:has-text("Continue")',
  'button:has-text("Save and Continue")',
  'button:has-text("Save & Continue")',
  'button:has-text("Save and continue")',
  'a:has-text("Next")',
  'a:has-text("Continue")',
  '[data-testid*="next" i]',
  '[data-automation-id*="next" i]',
  'button[aria-label*="Next" i]',
  'button[aria-label*="Continue" i]',
];

const SUBMIT_SELECTORS = [
  'button:has-text("Submit Application")',
  'button:has-text("Submit application")',
  'button:has-text("Submit")',
  'input[type="submit"][value*="Submit" i]',
  'button:has-text("Send Application")',
  'button:has-text("Finish")',
  'button:has-text("Complete Application")',
  '[data-testid*="submit" i]',
  '[data-automation-id*="submit" i]',
];

function looksLikeSubmitLabel(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim().toLowerCase();
  if (!t) return false;
  if (/^submit(\s+application)?$/.test(t)) return true;
  if (/^send(\s+application)?$/.test(t)) return true;
  if (/^finish$/.test(t)) return true;
  if (/complete application/.test(t)) return true;
  return false;
}

function looksLikeNextLabel(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim().toLowerCase();
  if (!t || looksLikeSubmitLabel(t)) return false;
  return /^(next|continue|save and continue|save & continue|review|proceed|save)$/.test(t);
}

async function visibleCount(page: Page, selectors: string[]): Promise<number> {
  if (page.isClosed()) return 0;
  let n = 0;
  for (const sel of selectors) {
    const loc = page.locator(sel);
    const c = await loc.count().catch(() => 0);
    for (let i = 0; i < c; i++) {
      if (await loc.nth(i).isVisible().catch(() => false)) n += 1;
    }
  }
  return n;
}

async function findVisibleButton(
  page: Page,
  selectors: string[],
  predicate: (text: string) => boolean
) {
  if (page.isClosed()) return null;
  for (const sel of selectors) {
    const loc = page.locator(sel);
    const c = await loc.count().catch(() => 0);
    for (let i = 0; i < Math.min(c, 8); i++) {
      const btn = loc.nth(i);
      if (!(await btn.isVisible().catch(() => false))) continue;
      if (!(await btn.isEnabled().catch(() => false))) continue;
      const text =
        ((await btn.innerText().catch(() => "")) ||
          (await btn.getAttribute("value")) ||
          (await btn.getAttribute("aria-label")) ||
          "").trim();
      if (predicate(text)) return btn;
    }
  }
  const all = page.locator('button:visible, input[type="submit"]:visible, a[role="button"]:visible');
  const total = await all.count().catch(() => 0);
  for (let i = 0; i < Math.min(total, 30); i++) {
    const btn = all.nth(i);
    if (!(await btn.isEnabled().catch(() => false))) continue;
    const text =
      ((await btn.innerText().catch(() => "")) ||
        (await btn.getAttribute("value")) ||
        (await btn.getAttribute("aria-label")) ||
        "").trim();
    if (predicate(text)) return btn;
  }
  return null;
}

async function hasSubmitReady(page: Page): Promise<boolean> {
  const submit = await findVisibleButton(page, SUBMIT_SELECTORS, looksLikeSubmitLabel);
  if (!submit) return false;
  const next = await findVisibleButton(page, NEXT_SELECTORS, looksLikeNextLabel);
  return !next;
}

async function clickNext(page: Page): Promise<boolean> {
  const next = await findVisibleButton(page, NEXT_SELECTORS, looksLikeNextLabel);
  if (!next) return false;
  const label = ((await next.innerText().catch(() => "")) || "Next").trim();
  console.log(`[wizard] Clicking “${label}”…`);
  await Promise.all([
    page.waitForLoadState("domcontentloaded", { timeout: 12_000 }).catch(() => undefined),
    next.click({ timeout: 8_000 }),
  ]);
  if (!page.isClosed()) await page.waitForTimeout(400).catch(() => undefined);
  return true;
}

async function highlightSubmit(page: Page): Promise<void> {
  if (page.isClosed()) return;
  const submit = await findVisibleButton(page, SUBMIT_SELECTORS, looksLikeSubmitLabel);
  if (!submit) return;
  await submit.scrollIntoViewIfNeeded().catch(() => undefined);
  await submit
    .evaluate(`(el) => {
      el.style.outline = "3px solid #e11d48";
      el.style.outlineOffset = "4px";
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }`)
    .catch(() => undefined);
  console.log("[wizard] Submit highlighted — your turn to review & click Submit.");
}

async function tryUploadResume(page: Page, packet: ApplyPacket): Promise<string[]> {
  const filled: string[] = [];
  if (page.isClosed()) return filled;
  // Server storage_path is on Render — Mac needs RESUME_PATH (one local PDF)
  const raw = process.env.RESUME_PATH || packet.resume?.storage_path || "";
  if (!raw) return filled;

  const candidates = [
    raw,
    path.resolve(raw),
    path.resolve(process.cwd(), raw),
    path.resolve(process.env.HOME || "", raw.replace(/^~\//, "")),
  ];
  const filePath = candidates.find((p) => {
    try {
      return fs.existsSync(p) && fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
  if (!filePath) return filled;

  const inputs = page.locator('input[type="file"]');
  const count = await inputs.count().catch(() => 0);
  for (let i = 0; i < Math.min(count, 3); i++) {
    try {
      await inputs.nth(i).setInputFiles(filePath);
      filled.push(`resume:${path.basename(filePath)}`);
      console.log(`[wizard] Uploaded resume → ${path.basename(filePath)}`);
      // Greenhouse validates after async upload UI updates
      await page.waitForTimeout(1200).catch(() => undefined);
      await page
        .locator("text=/Zubair|Resume|CV|pdf/i")
        .first()
        .waitFor({ timeout: 5_000 })
        .catch(() => undefined);
      break;
    } catch {
      /* try next */
    }
  }
  return filled;
}

/**
 * Apply → fill → Next… → pause at Submit (never auto-submit).
 */
async function runSteps(
  page: Page,
  packet: ApplyPacket,
  adapter: AtsAdapter
): Promise<WizardResult> {
  const filled: string[] = [];
  const notes: string[] = [];
  const manualAnswers: { question: string; answer: string }[] = [];

  // ALWAYS run openApplyFormAndWait — never trust JD-page false positives
  console.log(`[wizard] Opening apply form from ${page.url()}`);
  let result = await openApplyFormAndWait(page);
  let active = result.page;
  let opened = result.opened;

  if (!opened && adapter.openApplyForm) {
    const maybe = await adapter.openApplyForm(active);
    if (maybe && typeof maybe === "object" && "url" in maybe) {
      active = maybe as Page;
    }
    result = await openApplyFormAndWait(active);
    active = result.page;
    opened = result.opened;
  }

  console.log(`[wizard] Form open=${opened} url=${active.isClosed() ? "(closed)" : active.url()}`);

  if (!opened || active.isClosed()) {
    return {
      filled: [],
      notes: ["Could not open Apply form from job page"],
      manualAnswers: [],
      steps: 0,
      paused_at: "no_form",
      form_opened: false,
      activePage: active,
      message:
        "Could not open the Apply form. In the Chromium window click Apply / Apply for this Job, then re-queue assist.",
    };
  }

  for (let step = 1; step <= MAX_STEPS; step++) {
    if (active.isClosed()) {
      notes.push(`s${step}:browser closed unexpectedly`);
      break;
    }
    console.log(`[wizard] Step ${step}/${MAX_STEPS} @ ${active.url()}`);

    try {
      const fill = await adapter.fill(active, packet);
      filled.push(...fill.filled);
      notes.push(...fill.notes.map((n) => `s${step}:${n}`));
    } catch (err) {
      notes.push(`s${step}:fill error ${String(err).slice(0, 100)}`);
      console.warn("[wizard] fill error", err);
    }

    if (active.isClosed()) break;

    filled.push(...(await tryUploadResume(active, packet)));

    try {
      const report = await handleOpenQuestions(active, packet, { interactive: false });
      filled.push(...report.filled);
      manualAnswers.push(...report.manualAnswers);
      notes.push(...report.skipped.map((s) => `s${step}:skip ${s}`));
    } catch (err) {
      notes.push(`s${step}:questions error ${String(err).slice(0, 80)}`);
    }

    if (active.isClosed()) break;

    const nextBtn = await findVisibleButton(active, NEXT_SELECTORS, looksLikeNextLabel);
    if (nextBtn) {
      const clicked = await clickNext(active);
      if (!clicked) {
        notes.push(`s${step}:Next click failed`);
        break;
      }
      await active
        .locator("input:visible, textarea:visible, select:visible")
        .first()
        .waitFor({ timeout: 4_000 })
        .catch(() => undefined);
      continue;
    }

    if ((await hasSubmitReady(active)) || (await visibleCount(active, SUBMIT_SELECTORS)) > 0) {
      await highlightSubmit(active);
      return {
        filled: [...new Set(filled)],
        notes,
        manualAnswers,
        steps: step,
        paused_at: filled.length ? "submit" : "blocked",
        form_opened: true,
        activePage: active,
        message: filled.length
          ? `Filled ${step} step(s) — Submit is highlighted. Review and click Submit yourself.`
          : "On the form but no fields could be filled — complete in the open browser, then Submit.",
      };
    }

    // Still look like a form with fields we filled — pause for user
    if (filled.length > 0 || (await pageLooksLikeApplyForm(active))) {
      await highlightSubmit(active);
      return {
        filled: [...new Set(filled)],
        notes,
        manualAnswers,
        steps: step,
        paused_at: filled.length ? "submit" : "blocked",
        form_opened: true,
        activePage: active,
        message: filled.length
          ? "Form filled as far as possible — review and click Submit yourself."
          : "On application page — finish any remaining fields and Submit yourself.",
      };
    }

    notes.push(`s${step}:no Next/Submit found — pausing for you`);
    break;
  }

  if (!active.isClosed()) await highlightSubmit(active);
  const anyFilled = filled.length > 0;
  return {
    filled: [...new Set(filled)],
    notes,
    manualAnswers,
    steps: MAX_STEPS,
    paused_at: anyFilled ? "submit" : "blocked",
    form_opened: anyFilled || opened,
    activePage: active,
    message: anyFilled
      ? "Reached end of wizard — review the form and click Submit yourself."
      : "Could not complete the form automatically. Finish Apply → fields → Submit in the open browser.",
  };
}

/** Runs the wizard, then only reports "submit" when no required field is empty. */
export async function runApplyWizard(
  page: Page,
  packet: ApplyPacket,
  adapter: AtsAdapter
): Promise<WizardResult> {
  const result = await runSteps(page, packet, adapter);
  const active = result.activePage;
  if (!result.form_opened || !active || active.isClosed()) return result;

  const missing = await missingRequired(active);
  if (missing.length) {
    result.paused_at = "blocked";
    result.message = `Needs you: ${missing.join("; ")}`;
    result.notes.unshift(result.message);
  }
  if (!result.filled.some((x) => x.startsWith("resume:"))) {
    result.notes.unshift(
      "Resume was not uploaded: set RESUME_PATH in local-agent/.env to your PDF, or attach it yourself."
    );
  }
  return result;
}
