import type { Page } from "playwright";

/** True when page looks like an application form (not just the JD). */
export async function pageLooksLikeApplyForm(page: Page): Promise<boolean> {
  const count = await page
    .locator(
      [
        'form input[type="email"]',
        'form input[name*="email" i]',
        'input[autocomplete="email"]',
        'input[placeholder*="email" i]',
        "#first_name",
        'input[name="first_name"]',
        'input[name="firstName"]',
        'input[name="_systemfield_name"]',
        'textarea:visible',
        '[data-testid*="email" i]',
        'input[type="tel"]:visible',
      ].join(", ")
    )
    .count()
    .catch(() => 0);
  return count > 0;
}

const APPLY_NAME = /apply(\s+(for\s+(this\s+)?(job|role|position)|now|manually))?/i;

async function clickApplyOnPage(page: Page): Promise<boolean> {
  // Prefer accessible role matches (Ashby / Greenhouse / Lever)
  const roleCandidates = [
    page.getByRole("button", { name: APPLY_NAME }),
    page.getByRole("link", { name: APPLY_NAME }),
  ];
  for (const group of roleCandidates) {
    const n = await group.count().catch(() => 0);
    for (let i = 0; i < Math.min(n, 6); i++) {
      const btn = group.nth(i);
      if (!(await btn.isVisible().catch(() => false))) continue;
      const text = ((await btn.innerText().catch(() => "")) || "").trim();
      // Skip final "Submit application" style
      if (/submit/i.test(text)) continue;
      try {
        await btn.scrollIntoViewIfNeeded().catch(() => undefined);
        await btn.click({ timeout: 6_000 });
        return true;
      } catch {
        try {
          await btn.click({ timeout: 6_000, force: true });
          return true;
        } catch {
          /* next */
        }
      }
    }
  }

  const selectors = [
    'button:has-text("Apply for this Job")',
    'button:has-text("Apply for this job")',
    'a:has-text("Apply for this Job")',
    'a:has-text("Apply for this job")',
    'button:has-text("Apply for this role")',
    'a:has-text("Apply for this role")',
    'button:has-text("Apply for this position")',
    'button:has-text("Apply now")',
    'a:has-text("Apply now")',
    'button:has-text("Apply Manually")',
    'a.postings-btn:has-text("Apply")',
    '[data-testid*="apply" i]',
    '[data-qa="btn-apply"]',
    'a[href*="/application"]',
    'a[href*="apply"]',
    'button:has-text("Apply")',
    'a:has-text("Apply")',
  ];

  for (const sel of selectors) {
    const loc = page.locator(sel).first();
    if ((await loc.count()) === 0) continue;
    if (!(await loc.isVisible().catch(() => false))) continue;
    try {
      await loc.scrollIntoViewIfNeeded().catch(() => undefined);
      await loc.click({ timeout: 5_000 });
      return true;
    } catch {
      try {
        await loc.click({ timeout: 5_000, force: true });
        return true;
      } catch {
        /* next */
      }
    }
  }
  return false;
}

export type OpenApplyResult = {
  opened: boolean;
  page: Page;
};

/**
 * Click Apply / Apply for this job/role and wait until form fields appear.
 * Follows popup/new-tab if the ATS opens one (common on Ashby).
 */
export async function openApplyFormAndWait(page: Page): Promise<OpenApplyResult> {
  if (await pageLooksLikeApplyForm(page)) {
    return { opened: true, page };
  }

  const context = page.context();
  const popupPromise = context.waitForEvent("page", { timeout: 10_000 }).catch(() => null);

  const clicked = await clickApplyOnPage(page);
  if (!clicked) {
    // Greenhouse / Ashby hash or /application path
    const url = page.url();
    if (/greenhouse|grnh\.se/i.test(url) && !/#app/i.test(url)) {
      await page.goto(`${url.split("#")[0]}#app`, { waitUntil: "domcontentloaded" }).catch(() => undefined);
      await page.waitForTimeout(800);
    } else if (/ashbyhq\.com|jobs\.ashby/i.test(url) && !/\/application/i.test(url)) {
      const applyUrl = url.replace(/\/?$/, "") + "/application";
      await page.goto(applyUrl, { waitUntil: "domcontentloaded" }).catch(() => undefined);
      await page.waitForTimeout(1000);
    }
  }

  const popup = await popupPromise;
  let active = page;
  if (popup) {
    await popup.waitForLoadState("domcontentloaded").catch(() => undefined);
    await popup.waitForTimeout(800);
    active = popup;
    console.log(`[apply] Switched to popup/tab: ${popup.url()}`);
  } else {
    await page.waitForLoadState("domcontentloaded").catch(() => undefined);
    await page.waitForTimeout(1200);
  }

  // Wait for form inputs to appear
  await active
    .locator(
      'input[type="email"], input[name*="email" i], #first_name, input[name="first_name"], textarea:visible'
    )
    .first()
    .waitFor({ timeout: 12_000 })
    .catch(() => undefined);

  if (await pageLooksLikeApplyForm(active)) {
    return { opened: true, page: active };
  }

  // Second click pass on the active page (some sites need two steps)
  await clickApplyOnPage(active);
  await active.waitForTimeout(1200);
  const opened = await pageLooksLikeApplyForm(active);
  return { opened, page: active };
}
