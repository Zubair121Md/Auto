import type { Page } from "playwright";

/** True when page looks like an application form (not just the JD). */
export async function pageLooksLikeApplyForm(page: Page): Promise<boolean> {
  const count = await page
    .locator(
      'form input[type="email"], form input[name*="email" i], #first_name, input[name="first_name"], input[autocomplete="email"], textarea:visible'
    )
    .count()
    .catch(() => 0);
  return count > 0;
}

/**
 * Click Apply / Apply for this job and wait until form fields appear.
 * Returns true if a form is visible afterward.
 */
export async function openApplyFormAndWait(page: Page): Promise<boolean> {
  if (await pageLooksLikeApplyForm(page)) return true;

  const selectors = [
    'a:has-text("Apply for this job")',
    'button:has-text("Apply for this job")',
    'a:has-text("Apply now")',
    'button:has-text("Apply now")',
    'a:has-text("Apply Manually")',
    'button:has-text("Apply Manually")',
    'a.postings-btn:has-text("Apply")',
    'a:has-text("Apply")',
    'button:has-text("Apply")',
    '[data-qa="btn-apply"]',
    'a[href*="application"]',
    'a[href*="apply"]',
  ];

  for (const sel of selectors) {
    const loc = page.locator(sel).first();
    if ((await loc.count()) === 0) continue;
    try {
      await Promise.all([
        page.waitForLoadState("domcontentloaded", { timeout: 12_000 }).catch(() => undefined),
        loc.click({ timeout: 5_000 }),
      ]);
      await page.waitForTimeout(1000);
      if (await pageLooksLikeApplyForm(page)) return true;
    } catch {
      /* try next */
    }
  }

  // Greenhouse often has #app / application embed
  const appSection = page.locator("#application, #app, [id*='application' i]").first();
  if ((await appSection.count()) > 0) {
    await appSection.scrollIntoViewIfNeeded().catch(() => undefined);
    await page.waitForTimeout(500);
  }

  return pageLooksLikeApplyForm(page);
}
