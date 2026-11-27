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
  method?: string;
};

/** Fast HTTP check — used first so we rarely need a full browser. */
export async function verifyPostingHttp(url: string): Promise<VerifyResult | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: { "User-Agent": "ApplyPilotBot/1.0" },
    });
    clearTimeout(timer);
    const status = res.status;
    const text = (await res.text()).slice(0, 8000).toLowerCase();
    if (status >= 400) {
      return {
        active: false,
        reason: `http_${status}`,
        status_code: status,
        title: null,
        final_url: res.url,
        method: "http",
      };
    }
    for (const re of CLOSED) {
      if (re.test(text)) {
        return {
          active: false,
          reason: `closed_phrase:${re.source}`,
          status_code: status,
          title: null,
          final_url: res.url,
          method: "http",
        };
      }
    }
    // Clear positive signal for known ATS APIs / boards
    if (
      /greenhouse|lever\.co|ashbyhq|myworkdayjobs|smartrecruiters/i.test(url) &&
      !/login|sign[\s-]?in|captcha/i.test(text.slice(0, 1500))
    ) {
      return {
        active: true,
        reason: "ok",
        status_code: status,
        title: null,
        final_url: res.url,
        method: "http",
      };
    }
    return null; // inconclusive → Playwright
  } catch {
    return null;
  }
}

/**
 * Open the listing in Playwright and decide if it still accepts applications.
 */
export async function verifyPostingActive(page: Page, url: string): Promise<VerifyResult> {
  let statusCode: number | null = null;

  try {
    const response = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 12_000,
    });
    statusCode = response?.status() ?? statusCode;
  } catch (err) {
    return {
      active: false,
      reason: `navigation_error:${String(err).slice(0, 120)}`,
      status_code: statusCode,
      title: null,
      final_url: page.url(),
      method: "playwright",
    };
  }

  const title = await page.title().catch(() => "");
  const bodyText = await page
    .locator("body")
    .innerText({ timeout: 2500 })
    .catch(() => "");
  const sample = `${title}\n${bodyText}`.slice(0, 8000);
  const finalUrl = page.url();

  if (statusCode && statusCode >= 400) {
    return {
      active: false,
      reason: `http_${statusCode}`,
      status_code: statusCode,
      title,
      final_url: finalUrl,
      method: "playwright",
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
        method: "playwright",
      };
    }
  }

  return {
    active: true,
    reason: "ok",
    status_code: statusCode,
    title,
    final_url: finalUrl,
    method: "playwright",
  };
}
