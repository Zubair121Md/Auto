import type { Page } from "playwright";

const CLOSED = [
  /no longer available/i,
  /job not found/i,
  /position has been filled/i,
  /this job is closed/i,
  /posting has expired/i,
  /page not found/i,
  /no longer accepting applications/i,
  /requisition is closed/i,
  /job is no longer/i,
  /sorry,? this job/i,
  /this position is no longer/i,
];

export type VerifyResult = {
  active: boolean;
  reason: string;
  status_code: number | null;
  title: string | null;
  final_url: string | null;
};

/**
 * Open the listing in Playwright and decide if it still accepts applications.
 */
export async function verifyPostingActive(page: Page, url: string): Promise<VerifyResult> {
  let statusCode: number | null = null;
  page.once("response", (res) => {
    if (res.url() === url || res.request().isNavigationRequest()) {
      statusCode = res.status();
    }
  });

  try {
    const response = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });
    statusCode = response?.status() ?? statusCode;
  } catch (err) {
    return {
      active: false,
      reason: `navigation_error:${String(err).slice(0, 120)}`,
      status_code: statusCode,
      title: null,
      final_url: page.url(),
    };
  }

  const title = await page.title().catch(() => "");
  const bodyText = await page
    .locator("body")
    .innerText({ timeout: 5000 })
    .catch(() => "");
  const sample = `${title}\n${bodyText}`.slice(0, 12000);
  const finalUrl = page.url();

  if (statusCode && statusCode >= 400) {
    return {
      active: false,
      reason: `http_${statusCode}`,
      status_code: statusCode,
      title,
      final_url: finalUrl,
    };
  }

  for (const re of CLOSED) {
    if (re.test(sample)) {
      return {
        active: false,
        reason: `closed_phrase:${re.source}`,
        status_code: statusCode,
        title,
        final_url: finalUrl,
      };
    }
  }

  return {
    active: true,
    reason: "ok",
    status_code: statusCode,
    title,
    final_url: finalUrl,
  };
}
