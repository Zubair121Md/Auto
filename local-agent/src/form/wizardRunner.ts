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

const MAX_STEPS = 12;

const phaseStart = Date.now();
const phase = (label: string) => {
  if (process.env.FILL_TIMING) console.log(`[wizard] +${Date.now() - phaseStart}ms ${label}`);
};

/** One in-page pass that tags the first visible Next and Submit buttons with data-ap-btn. */
const BUTTON_SCAN = `(() => {
  var norm = function (s) { return String(s || "").replace(/\\s+/g, " ").trim().toLowerCase(); };
  var isSubmit = function (t) { return /^(submit|send)( application)?$|^finish$|complete application|submit application$/.test(t); };
  // Workday uses "Save and Continue"; never treat "Review" alone as Next on the Review page.
  var isNext = function (t) { return !isSubmit(t) && /^(next|continue|save and continue|save & continue|proceed|save)$/.test(t); };
  document.querySelectorAll("[data-ap-btn]").forEach(function (e) { e.removeAttribute("data-ap-btn"); });
  var res = { next: false, submit: false };
  document.querySelectorAll("button, input[type=submit], a[role=button], a").forEach(function (el) {
    if (el.disabled) return;
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    var t = norm(el.innerText || el.value || el.getAttribute("aria-label"));
    if (!res.next && isNext(t)) { el.setAttribute("data-ap-btn", "next"); res.next = true; }
    else if (!res.submit && isSubmit(t)) { el.setAttribute("data-ap-btn", "submit"); res.submit = true; }
  });
  return res;
})()`;

async function scanButtons(page: Page): Promise<{ next: boolean; submit: boolean }> {
  if (page.isClosed()) return { next: false, submit: false };
  return (await page.evaluate(BUTTON_SCAN).catch(() => ({ next: false, submit: false }))) as {
    next: boolean;
    submit: boolean;
  };
}

async function clickNext(page: Page): Promise<boolean> {
  const next = page.locator('[data-ap-btn="next"]').first();
  if (!(await next.count().catch(() => 0))) return false;
  const label = ((await next.innerText().catch(() => "")) || "Next").trim();
  console.log(`[wizard] Clicking “${label}”…`);
  await Promise.all([
    page.waitForLoadState("domcontentloaded", { timeout: 12_000 }).catch(() => undefined),
    next.click({ timeout: 8_000 }),
  ]);
  return true;
}

async function highlightSubmit(page: Page): Promise<void> {
  if (page.isClosed() || !(await scanButtons(page)).submit) return;
  await page
    .locator('[data-ap-btn="submit"]')
    .first()
    .evaluate(`(el) => {
      el.style.outline = "3px solid #e11d48";
      el.style.outlineOffset = "4px";
      el.scrollIntoView({ block: "center" });
    }`)
    .catch(() => undefined);
  console.log("[wizard] Submit highlighted — your turn to review & click Submit.");
}

/** SSR React pages (Greenhouse/Remix, Next) wipe inputs typed before hydration. */
async function waitForHydration(page: Page): Promise<void> {
  const ssr = await page
    .evaluate(`!!(window.__remixContext || window.__NEXT_DATA__ || window.__reactRouterContext)`)
    .catch(() => false);
  if (!ssr) return;
  await page
    .waitForFunction(
      `(() => { var e = document.querySelector("input:not([type=hidden]), textarea");
        return !!e && Object.keys(e).some(function (k) { return k.indexOf("__react") === 0; }); })()`,
      null,
      { timeout: 5_000 }
    )
    .catch(() => undefined);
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

  const preferred = page.locator('input[type="file"]#resume, input[type="file"][name*="resume" i]').first();
  const target = (await preferred.count().catch(() => 0))
    ? preferred
    : page.locator('input[type="file"]:not([id*="cover" i]):not([name*="cover" i])').first();
  if (!(await target.count().catch(() => 0))) return filled;
  const already = await target.evaluate(`(el) => !!(el.files && el.files.length)`).catch(() => false);
  if (already) return filled;
  try {
    await target.setInputFiles(filePath);
    filled.push(`resume:${path.basename(filePath)}`);
    console.log(`[wizard] Uploaded resume → ${path.basename(filePath)}`);
  } catch (err) {
    console.warn("[wizard] resume upload failed", String(err).slice(0, 80));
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
    const { workdayStepTitle, isWorkdayReview, isWorkdayUrl } = await import("./workdayFill.js");
    const wdStep = isWorkdayUrl(active.url()) ? await workdayStepTitle(active) : "";
    console.log(
      `[wizard] Step ${step}/${MAX_STEPS}${wdStep ? ` (${wdStep})` : ""} @ ${active.url()}`
    );

    phase("step start");
    await waitForHydration(active);
    phase("hydrated");

    // Workday Review: never fill/click Next — highlight Submit and stop.
    if (isWorkdayUrl(active.url()) && (await isWorkdayReview(active))) {
      await highlightSubmit(active);
      return {
        filled: [...new Set(filled)],
        notes: [...notes, "Workday Review — Submit highlighted for you"],
        manualAnswers,
        steps: step,
        paused_at: filled.length ? "submit" : "blocked",
        form_opened: true,
        activePage: active,
        message:
          "Workday Review ready — check all 6 steps, then click Submit yourself.",
      };
    }

    // Resume first on My Information (Workday "Autofill with Resume" benefits).
    if (!filled.some((x) => x.startsWith("resume:"))) {
      filled.push(...(await tryUploadResume(active, packet)));
    }

    try {
      for (let pass = 0; pass < 2; pass++) {
        const fill = await adapter.fill(active, packet);
        filled.push(...fill.filled);
        if (pass === 1 || !fill.filled.length) notes.push(...fill.notes.map((n) => `s${step}:${n}`));
        if (!fill.filled.length) break;
      }
    } catch (err) {
      notes.push(`s${step}:fill error ${String(err).slice(0, 100)}`);
      console.warn("[wizard] fill error", err);
    }

    if (active.isClosed()) break;

    phase("fill done");
    if (!filled.some((x) => x.startsWith("resume:"))) {
      filled.push(...(await tryUploadResume(active, packet)));
    }
    phase("resume done");
    try {
      // Application Questions steps: draft every open text via local heuristics → Mac FM → cloud LLM.
      const report = await handleOpenQuestions(active, packet, { interactive: false });
      filled.push(...report.filled);
      manualAnswers.push(...report.manualAnswers);
      notes.push(...report.skipped.map((s) => `s${step}:skip ${s}`));
    } catch (err) {
      notes.push(`s${step}:questions error ${String(err).slice(0, 80)}`);
    }

    if (active.isClosed()) break;

    phase("questions done");
    const buttons = await scanButtons(active);
    if (buttons.next) {
      const beforeUrl = active.url();
      const beforeTitle = wdStep;
      const clicked = await clickNext(active);
      if (!clicked) {
        notes.push(`s${step}:Next click failed`);
        break;
      }
      // Workday SPA: wait for step change or new fields after Save and Continue.
      await active
        .waitForFunction(
          ({ url, title }) => {
            const u = location.href;
            const h =
              (
                document.querySelector(
                  "h1,h2,[data-automation-id='pageHeaderTitleText'],[role='heading']"
                ) as HTMLElement | null
              )?.innerText || "";
            return u !== url || (title !== "__none__" && h && !h.includes(title));
          },
          { url: beforeUrl, title: beforeTitle || "__none__" },
          { timeout: 8_000 }
        )
        .catch(() => undefined);
      await active
        .locator(
          "input:visible, textarea:visible, select:visible, [aria-haspopup='listbox']:visible, [data-automation-id]:visible"
        )
        .first()
        .waitFor({ timeout: 6_000 })
        .catch(() => undefined);
      continue;
    }

    if (buttons.submit) {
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
