import type { Page } from "playwright";

const NAME_INPUT =
  '#first_name, input[name="first_name"], input[name="firstName"], input[name="_systemfield_name"], input[autocomplete="given-name"], input[autocomplete="name"], input[data-automation-id*="firstName" i], input[data-automation-id*="legalName" i], input[aria-label*="First Name" i]';
const EMAIL_INPUT =
  'input[type="email"], input[name="email"], input[name="Email"], input[autocomplete="email"], input[data-automation-id*="email" i], input[aria-label*="Email" i]';
const APPLY_NAME =
  /^(apply(\s+for\s+(this\s+)?(job|role|position))?|apply\s+now|apply\s+manually|start (your )?application)$/i;

function isListingUrl(url: string): boolean {
  const u = url.toLowerCase();
  if (/\/application\b|\/apply\/?#|#app\b|\/embed\/job_app/i.test(u)) return false;
  // Stripe / company career listing pages (not the form yet)
  if (/stripe\.com\/(jobs|careers)/i.test(u)) return true;
  if (/boards\.greenhouse\.io\/[^/]+\/jobs\/\d+/i.test(u) && !/#app/i.test(u)) return true;
  if (/jobs\.ashbyhq\.com\/[^/]+\/[0-9a-f-]{8,}/i.test(u) && !/\/application/i.test(u))
    return true;
  if (/jobs\.lever\.co\/[^/]+\/[^/]+\/?$/i.test(u) && !/\/apply/i.test(u)) return true;
  // Workday JD / job detail (not yet on applyflow)
  if (/myworkdayjobs\.com/i.test(u) && !/\/(apply|applyflow|instancedata)/i.test(u)) return true;
  return /\/jobs?\/|\/careers?\/|\/listing\//i.test(u);
}

/** True only when this looks like a real application form (not JD search / newsletter). */
export async function pageLooksLikeApplyForm(page: Page): Promise<boolean> {
  if (page.isClosed()) return false;
  const url = page.url();
  if (isListingUrl(url)) {
    // On a listing URL, require strong name+email signals inside an apply form
    const names = await page.locator(NAME_INPUT).count().catch(() => 0);
    const emails = await page.locator(EMAIL_INPUT).count().catch(() => 0);
    return names > 0 && emails > 0;
  }
  const names = await page.locator(NAME_INPUT).count().catch(() => 0);
  if (names > 0) return true;
  // Ashby / Greenhouse application routes often have email first
  if (/\/application\b|#app\b|\/apply/i.test(url)) {
    const emails = await page.locator(EMAIL_INPUT).count().catch(() => 0);
    return emails > 0;
  }
  // Workday applyflow / wizard steps
  if (/myworkdayjobs\.com/i.test(url) && /apply|applyflow|instancedata/i.test(url)) {
    const wd = await page
      .locator(
        "[data-automation-id], input:visible, textarea:visible, [aria-haspopup='listbox']"
      )
      .count()
      .catch(() => 0);
    return wd > 2;
  }
  // Name+email together (avoid footer newsletter email-only)
  const emails = await page.locator(EMAIL_INPUT).count().catch(() => 0);
  return names > 0 && emails > 0;
}

async function safeWait(page: Page, ms: number): Promise<void> {
  if (page.isClosed()) return;
  await page.waitForTimeout(ms).catch(() => undefined);
}

async function clickApplyOnPage(page: Page): Promise<boolean> {
  if (page.isClosed()) return false;

  const roleCandidates = [
    page.getByRole("button", { name: APPLY_NAME }),
    page.getByRole("link", { name: APPLY_NAME }),
  ];
  for (const group of roleCandidates) {
    const n = await group.count().catch(() => 0);
    for (let i = 0; i < Math.min(n, 8); i++) {
      const btn = group.nth(i);
      if (!(await btn.isVisible().catch(() => false))) continue;
      const text = ((await btn.innerText().catch(() => "")) || "").trim();
      if (/submit/i.test(text)) continue;
      console.log(`[apply] Clicking role button: “${text.slice(0, 60)}”`);
      try {
        await btn.scrollIntoViewIfNeeded().catch(() => undefined);
        await btn.click({ timeout: 8_000 });
        return true;
      } catch {
        try {
          await btn.click({ timeout: 8_000, force: true });
          return true;
        } catch {
          /* next */
        }
      }
    }
  }

  // Broader text match (Ashby uses "Apply for this Job")
  const loose = page.locator(
    'button:visible, a:visible, [role="button"]:visible'
  );
  const total = await loose.count().catch(() => 0);
  for (let i = 0; i < Math.min(total, 40); i++) {
    const el = loose.nth(i);
    const text = ((await el.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
    if (!text || text.length > 40) continue;
    if (!/^apply\b/i.test(text)) continue;
    if (/submit/i.test(text)) continue;
    console.log(`[apply] Clicking text match: “${text}”`);
    try {
      await el.scrollIntoViewIfNeeded().catch(() => undefined);
      await el.click({ timeout: 8_000 });
      return true;
    } catch {
      try {
        await el.click({ timeout: 8_000, force: true });
        return true;
      } catch {
        /* next */
      }
    }
  }
  return false;
}

/** Stripe careers often wrap Greenhouse — jump to boards URL when possible. */
async function tryStripeGreenhouse(page: Page): Promise<boolean> {
  const url = page.url();
  const m = url.match(/[?&]gh_jid=(\d+)/i) || url.match(/\/(\d{6,})(?:\?|$)/);
  if (!m) return false;
  const jid = m[1];
  // Prefer on-page greenhouse links
  const ghLink = page.locator(`a[href*="greenhouse.io"][href*="${jid}"], a[href*="grnh.se"]`).first();
  if ((await ghLink.count().catch(() => 0)) > 0) {
    const href = await ghLink.getAttribute("href");
    if (href) {
      console.log(`[apply] Stripe → Greenhouse link ${href}`);
      await page.goto(href, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => undefined);
      return true;
    }
  }
  // Embed form — more reliable than boards → company careers redirect
  const guess = `https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=${jid}`;
  console.log(`[apply] Stripe → trying ${guess}`);
  const resp = await page.goto(guess, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => null);
  return Boolean(resp && !page.url().includes("error=true"));
}

async function tryDirectApplicationUrl(page: Page): Promise<boolean> {
  const url = page.url();
  if (/ashbyhq\.com|jobs\.ashby/i.test(url) && !/\/application/i.test(url)) {
    const applyUrl = url.split("?")[0].replace(/\/?$/, "") + "/application";
    console.log(`[apply] Ashby direct → ${applyUrl}`);
    await page.goto(applyUrl, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => undefined);
    return true;
  }
  if (/greenhouse\.io|grnh\.se/i.test(url) && !/#app/i.test(url)) {
    const next = `${url.split("#")[0]}#app`;
    console.log(`[apply] Greenhouse #app → ${next}`);
    await page.goto(next, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => undefined);
    return true;
  }
  if (/jobs\.lever\.co/i.test(url) && !/\/apply/i.test(url)) {
    const applyUrl = url.split("?")[0].replace(/\/?$/, "") + "/apply";
    console.log(`[apply] Lever direct → ${applyUrl}`);
    await page.goto(applyUrl, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => undefined);
    return true;
  }
  // Workday: stay on JD and click Apply (SPA); no reliable /apply URL append.
  return false;
}

export type OpenApplyResult = {
  opened: boolean;
  page: Page;
};

/**
 * Always try to reach the application form from a JD/listing page.
 * Handles Ashby /application, Greenhouse #app, Lever /apply, Stripe→Greenhouse, and popups.
 */
export async function openApplyFormAndWait(page: Page): Promise<OpenApplyResult> {
  let active = page;
  if (active.isClosed()) return { opened: false, page: active };

  // Already on a real form?
  if (!isListingUrl(active.url()) && (await pageLooksLikeApplyForm(active))) {
    console.log(`[apply] Already on form: ${active.url()}`);
    return { opened: true, page: active };
  }

  // Stripe listing → greenhouse board
  if (/stripe\.com\/(jobs|careers)/i.test(active.url())) {
    await tryStripeGreenhouse(active);
    await safeWait(active, 800);
  }

  const context = active.context();
  const popupPromise: Promise<Page | null> = context
    .waitForEvent("page", { timeout: 8_000 })
    .catch(() => null);

  const clicked = await clickApplyOnPage(active);
  console.log(`[apply] Apply click=${clicked} url=${active.url()}`);

  if (!clicked) {
    await tryDirectApplicationUrl(active);
  }

  const popupPage = await popupPromise;
  if (popupPage && !popupPage.isClosed()) {
    await popupPage.waitForLoadState("domcontentloaded").catch(() => undefined);
    await safeWait(popupPage, 600);
    active = popupPage;
    console.log(`[apply] Using popup: ${active.url()}`);
  } else {
    await active.waitForLoadState("domcontentloaded").catch(() => undefined);
    await safeWait(active, 1000);
  }

  if (await pageLooksLikeApplyForm(active)) {
    return { opened: true, page: active };
  }

  // Second pass: direct URL + click again
  await tryDirectApplicationUrl(active);
  await safeWait(active, 800);
  if (!(await pageLooksLikeApplyForm(active))) {
    await clickApplyOnPage(active);
    await safeWait(active, 1200);
  }

  // Wait for name/email fields
  if (!active.isClosed()) {
    await active
      .locator(`${NAME_INPUT}, ${EMAIL_INPUT}`)
      .first()
      .waitFor({ state: "visible", timeout: 15_000 })
      .catch(() => undefined);
  }

  const opened = await pageLooksLikeApplyForm(active);
  console.log(`[apply] Form opened=${opened} final=${active.url()}`);
  return { opened, page: active };
}
