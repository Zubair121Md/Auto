import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";
import type { AtsAdapter } from "../adapters/types.js";
import { openApplyFormAndWait, pageLooksLikeApplyForm } from "../adapters/applyForm.js";
import { handleOpenQuestions } from "./formFiller.js";

export type WizardResult = {
  filled: string[];
  notes: string[];
  manualAnswers: { question: string; answer: string }[];
  steps: number;
  paused_at: "submit" | "blocked" | "no_form";
  form_opened: boolean;
  message: string;
};

const MAX_STEPS = 10;

/** Buttons that advance a wizard (never final submit). */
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

/** Final submit — we highlight these but never click. */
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
  // Never treat bare "Apply" as submit — that is the JD CTA and would stop too early.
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
): Promise<ReturnType<Page["locator"]> | null> {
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
  // Fallback: scan all primary-looking buttons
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
  await page.waitForTimeout(1200);
  return true;
}

async function highlightSubmit(page: Page): Promise<void> {
  const submit = await findVisibleButton(page, SUBMIT_SELECTORS, looksLikeSubmitLabel);
  if (!submit) return;
  await submit.scrollIntoViewIfNeeded().catch(() => undefined);
  await submit.evaluate(`(el) => {
    el.style.outline = "3px solid #e11d48";
    el.style.outlineOffset = "4px";
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }`).catch(() => undefined);
  console.log("[wizard] Submit highlighted — your turn to review & click Submit.");
}

async function tryUploadResume(page: Page, packet: ApplyPacket): Promise<string[]> {
  const filled: string[] = [];
  const raw = packet.resume?.storage_path || "";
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

  const inputs = page.locator('input[type="file"]:visible, input[type="file"]');
  const count = await inputs.count().catch(() => 0);
  for (let i = 0; i < Math.min(count, 3); i++) {
    try {
      await inputs.nth(i).setInputFiles(filePath);
      filled.push(`resume:${path.basename(filePath)}`);
      console.log(`[wizard] Uploaded resume → ${path.basename(filePath)}`);
      await page.waitForTimeout(600);
      break;
    } catch {
      /* try next file input */
    }
  }
  return filled;
}

/**
 * Full assist flow:
 * Apply → fill step → Next → … → stop at Submit (never auto-submit).
 */
export async function runApplyWizard(
  page: Page,
  packet: ApplyPacket,
  adapter: AtsAdapter
): Promise<WizardResult> {
  const filled: string[] = [];
  const notes: string[] = [];
  const manualAnswers: { question: string; answer: string }[] = [];

  // Always use shared Apply click (handles Ashby popup + "Apply for this Job/role")
  let active = page;
  let opened = await pageLooksLikeApplyForm(active);
  if (!opened) {
    const first = await openApplyFormAndWait(active);
    active = first.page;
    opened = first.opened;
  }
  if (!opened) {
    // Adapter-specific fallback, then one more shared pass
    if (adapter.openApplyForm) {
      const maybe = await adapter.openApplyForm(active);
      if (maybe && typeof maybe === "object" && "url" in maybe) {
        active = maybe as Page;
      }
    }
    const second = await openApplyFormAndWait(active);
    active = second.page;
    opened = second.opened;
  }

  console.log(`[wizard] Form open=${opened} url=${active.url()}`);

  if (!opened) {
    return {
      filled: [],
      notes: ["Could not open Apply form from job page"],
      manualAnswers: [],
      steps: 0,
      paused_at: "no_form",
      form_opened: false,
      message:
        "Could not reach the application form. Click Apply / Apply for this job in the open browser, then re-queue assist.",
    };
  }

  for (let step = 1; step <= MAX_STEPS; step++) {
    console.log(`[wizard] Step ${step}/${MAX_STEPS}`);

    const fill = await adapter.fill(active, packet);
    filled.push(...fill.filled);
    notes.push(...fill.notes.map((n) => `s${step}:${n}`));

    filled.push(...(await tryUploadResume(active, packet)));

    const report = await handleOpenQuestions(active, packet, { interactive: false });
    filled.push(...report.filled);
    manualAnswers.push(...report.manualAnswers);
    notes.push(...report.skipped.map((s) => `s${step}:skip ${s}`));

    // Prefer Next when both exist; otherwise pause at Submit
    const nextBtn = await findVisibleButton(active, NEXT_SELECTORS, looksLikeNextLabel);
    if (nextBtn) {
      const clicked = await clickNext(active);
      if (!clicked) {
        notes.push(`s${step}:Next click failed`);
        break;
      }
      await active
        .locator('input:visible, textarea:visible, select:visible')
        .first()
        .waitFor({ timeout: 10_000 })
        .catch(() => undefined);
      continue;
    }

    if (await hasSubmitReady(active) || (await visibleCount(active, SUBMIT_SELECTORS)) > 0) {
      await highlightSubmit(active);
      return {
        filled: [...new Set(filled)],
        notes,
        manualAnswers,
        steps: step,
        paused_at: "submit",
        form_opened: true,
        message: `Filled ${step} step(s) — Submit is highlighted. Review and click Submit yourself.`,
      };
    }

    notes.push(`s${step}:no Next/Submit found — pausing for you`);
    break;
  }

  await highlightSubmit(active);
  const anyFilled = filled.length > 0;
  return {
    filled: [...new Set(filled)],
    notes,
    manualAnswers,
    steps: MAX_STEPS,
    paused_at: anyFilled ? "submit" : "blocked",
    form_opened: true,
    message: anyFilled
      ? "Reached end of wizard — review the form and click Submit yourself."
      : "Wizard blocked (login/CAPTCHA/unknown step). Finish in the open browser.",
  };
}
